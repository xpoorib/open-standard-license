/**
 * The OSL rule catalogue: static descriptors plus the evaluation function for
 * every rule.
 *
 * Rules are pure with respect to the project: they read files through
 * `ProjectContext`, never write, never execute project code, and never make
 * network requests. Each rule returns exactly one `RuleResult`.
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';

import { REQUIRED_SPDX_LICENSE } from './constants.js';
import { ProjectContext } from './context.js';
import { resolveInsideRoot } from './fsutil.js';
import {
  detectPlaceholders,
  isDocumentationPath,
  isExamplePath,
  isTestPath,
  meaningfulCodeLength,
  sourceLanguageOf,
} from './source-scan.js';
import { analyzeLicenseText } from './unlicense.js';
import type {
  Finding,
  RuleDescriptor,
  RuleEvaluation,
  RuleStatus,
} from './types.js';

export interface Rule extends RuleDescriptor {
  evaluate(context: ProjectContext): Promise<RuleEvaluation>;
}

const MAX_FINDINGS_PER_RULE = 50;

function finding(
  file: string,
  code: string,
  message: string,
  extra: { line?: number; excerpt?: string } = {},
): Finding {
  return {
    file,
    code,
    message,
    ...(extra.line === undefined ? {} : { line: extra.line }),
    ...(extra.excerpt === undefined ? {} : { excerpt: extra.excerpt }),
  };
}

function cap(findings: Finding[], status: RuleStatus, message: string): RuleEvaluation {
  if (findings.length <= MAX_FINDINGS_PER_RULE) {
    return { status, message, findings };
  }
  const hidden = findings.length - MAX_FINDINGS_PER_RULE;
  return {
    status,
    message: `${message} (${hidden} additional finding${hidden === 1 ? '' : 's'} not shown)`,
    findings: findings.slice(0, MAX_FINDINGS_PER_RULE),
  };
}

function statusFor(findings: Finding[], severity: 'error' | 'warning'): RuleStatus {
  if (findings.length === 0) {
    return 'PASS';
  }
  return severity === 'error' ? 'FAIL' : 'WARNING';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const strings = value.filter((entry): entry is string => typeof entry === 'string');
  return strings.length === value.length ? strings : undefined;
}

/**
 * Classification of a dependency version specifier.
 *
 * OSL only rejects two classes of specifier: URLs that are not HTTPS, and local
 * paths that cannot resolve for a consumer of the published package. Git
 * dependencies, tarball URLs over HTTPS and registry ranges are all allowed.
 */
type SpecifierKind = 'registry' | 'local' | 'insecure-url' | 'remote';

const LOCAL_PREFIXES = ['file:', 'link:', 'portal:', 'workspace:', '..', './', '.\\', '..\\', '~/'] as const;

/** Windows drive-absolute paths (`C:\x`), UNC paths (`\\\\server`), POSIX absolute paths. */
const ABSOLUTE_PATH = /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/;

/** A URL with an explicit, non-HTTP scheme. */
const URL_WITH_SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;

export function classifySpecifier(rawSpec: string): SpecifierKind {
  const spec = rawSpec.trim();
  if (spec.length === 0) {
    return 'registry';
  }

  for (const prefix of LOCAL_PREFIXES) {
    if (spec === prefix || spec.startsWith(prefix)) {
      // `workspace:^1.2.3` refers to another workspace package and is fine when
      // publishing (the tooling rewrites it); it is local *resolution* but not
      // a filesystem escape, so it is remote from the engine's perspective.
      return prefix === 'workspace:' ? 'remote' : 'local';
    }
  }
  if (ABSOLUTE_PATH.test(spec)) {
    return 'local';
  }

  const urlMatch = URL_WITH_SCHEME.exec(spec);
  if (urlMatch !== null) {
    const scheme = (urlMatch[1] ?? '').toLowerCase();
    // HTTPS tarballs and git transports (ssh, git, git+https) are fine. Plain
    // `http:` is not: npm would fetch it without transport integrity beyond
    // the package lock, and OSR-004 requires secure supply-chain defaults.
    return ['https', 'ssh', 'git', 'git+ssh', 'git+https'].includes(scheme) ? 'remote' : 'insecure-url';
  }
  if (/^www\./i.test(spec)) {
    return 'insecure-url';
  }

  // Bare `github:owner/repo` and `owner/repo` style shorthands resolve to git
  // over HTTPS; they are remote, not local.
  if (/^(?:git|git\+ssh|git\+https|github|gitlab|bitbucket):/i.test(spec)) {
    return 'remote';
  }

  return 'registry';
}

// ---------------------------------------------------------------------------
// OBS-001 — JavaScript / TypeScript support
// ---------------------------------------------------------------------------

const packageManifestRule: Rule = {
  id: 'package/manifest-valid',
  title: 'package.json is valid and identifies the project',
  summary:
    'The repository has a parseable package.json with a valid npm name and semver version; a publishable package also declares a description and the Unlicense.',
  obs: 'OBS-001',
  category: 'package',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'package-manifest-valid',
  async evaluate(context) {
    const state = await context.packageJson();
    if (state.status === 'missing') {
      return {
        status: 'FAIL',
        message: 'No package.json found in the project root. OBS-001 requires an npm package manifest.',
        findings: [finding('package.json', 'PACKAGE_MISSING', 'Create a package.json manifest.')],
      };
    }
    if (state.status === 'invalid') {
      const location =
        state.line === undefined ? '' : ` (line ${state.line}, column ${state.column ?? 0})`;
      return {
        status: 'FAIL',
        message: `package.json cannot be parsed: ${state.message}`,
        findings: [
          finding('package.json', 'PACKAGE_INVALID_JSON', `Invalid JSON: ${state.message}${location}`, {
            ...(state.line === undefined ? {} : { line: state.line }),
          }),
        ],
      };
    }

    const findings: Finding[] = [];
    const manifest = state.value;
    const name = manifest.name;
    const version = manifest.version;

    if (typeof name !== 'string' || name.trim().length === 0) {
      findings.push(
        finding(
          'package.json',
          'PACKAGE_NAME_INVALID',
          name === undefined ? 'Missing "name" field.' : '"name" must be a non-empty string.',
        ),
      );
    } else if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) || name.length > 214) {
      findings.push(
        finding('package.json', 'PACKAGE_NAME_INVALID', `"name" is not a valid npm package name: "${name}".`),
      );
    }

    if (typeof version !== 'string' || version.trim().length === 0) {
      findings.push(finding('package.json', 'PACKAGE_VERSION_MISSING', 'Missing "version" field.'));
    } else if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
      findings.push(
        finding('package.json', 'PACKAGE_VERSION_INVALID', `"version" must be valid semver, got "${version}".`),
      );
    }

    const publishable = await context.isPublishablePackage();
    if (publishable) {
      if (typeof manifest.description !== 'string' || manifest.description.trim().length === 0) {
        findings.push(
          finding(
            'package.json',
            'PACKAGE_DESCRIPTION_MISSING',
            'Missing "description": required for a discoverable, publishable npm package.',
          ),
        );
      }
      if (manifest.license !== REQUIRED_SPDX_LICENSE) {
        findings.push(
          finding(
            'package.json',
            'PACKAGE_LICENSE_FIELD',
            `"license" must be "${REQUIRED_SPDX_LICENSE}" for a publishable OSL package, got ${JSON.stringify(manifest.license ?? null)}.`,
          ),
        );
      }
    }

    return cap(
      findings,
      statusFor(findings, 'error'),
      findings.length === 0
        ? `package.json is valid (${String(name)}@${String(version)}).`
        : `${findings.length} manifest requirement(s) not met.`,
    );
  },
};

/** Extract every string target from an `exports`/`imports`-style value. */
function collectExportTargets(value: unknown, prefix: string, into: Map<string, string>): void {
  if (typeof value === 'string') {
    if (value.startsWith('./')) {
      into.set(prefix, value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      collectExportTargets(entry, `${prefix}[${index}]`, into);
    }
    return;
  }
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      // Condition keys such as "types", "import", "require" are all valid
      // nested targets; subpath keys start with "." and are equally valid.
      collectExportTargets(entry, `${prefix}.${key}`, into);
    }
  }
}

/** Find a `types` declaration inside an exports map, if any. */
function findDeclaredTypes(manifest: Record<string, unknown>): string | undefined {
  if (typeof manifest['types'] === 'string') {
    return manifest['types'];
  }
  if (typeof manifest['typings'] === 'string') {
    return manifest['typings'];
  }
  const targets = new Map<string, string>();
  if (manifest['exports'] !== undefined) {
    collectExportTargets(manifest['exports'], 'exports', targets);
  }
  for (const [key, target] of targets) {
    if (/\.d\.[cm]?ts$/.test(target) || /(?:^|\.)types(?:\.|$)/.test(key)) {
      return target;
    }
  }
  return undefined;
}

const packageExportsRule: Rule = {
  id: 'package/exports-and-types',
  title: 'Package exports resolve to real files and declare types',
  summary:
    'A publishable package declares "exports" (or main/module) whose targets exist, and ships TypeScript declarations that exist.',
  obs: 'OBS-001',
  category: 'package',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'package-exports-and-types',
  async evaluate(context) {
    if (!(await context.isPublishablePackage())) {
      return {
        status: 'NOT_APPLICABLE',
        message:
          'Not a publishable npm package (no valid package.json or "private": true); packaging rules do not apply.',
      };
    }
    const manifest = await context.manifest();
    if (manifest === undefined) {
      return { status: 'NOT_APPLICABLE', message: 'package.json is missing or invalid.' };
    }

    const findings: Finding[] = [];
    const targets = new Map<string, string>();
    if (manifest.exports !== undefined) {
      collectExportTargets(manifest.exports, 'exports', targets);
      if (targets.size === 0) {
        findings.push(
          finding(
            'package.json',
            'PACKAGE_EXPORTS_UNRESOLVED',
            '"exports" does not contain any relative ("./…") file target.',
          ),
        );
      }
    }
    for (const field of ['main', 'module'] as const) {
      const value = manifest[field];
      if (typeof value === 'string') {
        targets.set(field, value);
      }
    }
    if (targets.size === 0) {
      findings.push(
        finding(
          'package.json',
          'PACKAGE_ENTRYPOINT_MISSING',
          'No entry point: declare "exports", "main" or "module".',
        ),
      );
    }

    for (const [field, target] of targets) {
      let relative: string;
      try {
        relative = relativeInside(context.root, target);
      } catch {
        findings.push(
          finding(
            'package.json',
            'PACKAGE_EXPORT_TARGET_ESCAPES',
            `"${field}" target "${target}" escapes the package root.`,
          ),
        );
        continue;
      }
      if (!(await fileExistsInside(context.root, relative))) {
        findings.push(
          finding(
            'package.json',
            'PACKAGE_EXPORT_TARGET_MISSING',
            `"${field}" points to "${target}", which does not exist. Build the package (npm run build) before checking or publishing.`,
          ),
        );
      }
    }

    const types = findDeclaredTypes(manifest as Record<string, unknown>);
    if (types === undefined) {
      findings.push(
        finding(
          'package.json',
          'PACKAGE_TYPES_MISSING',
          'No TypeScript declarations declared: set "types" (or a "types" condition in "exports").',
        ),
      );
    } else if (types.startsWith('./')) {
      let relative: string;
      try {
        relative = relativeInside(context.root, types);
      } catch {
        relative = '';
      }
      if (relative === '' || !(await fileExistsInside(context.root, relative))) {
        findings.push(
          finding(
            'package.json',
            'PACKAGE_TYPES_MISSING',
            `Type declarations "${types}" were declared but the file does not exist. Build the package before checking or publishing.`,
          ),
        );
      }
    }

    return cap(
      findings,
      statusFor(findings, 'error'),
      findings.length === 0
        ? `Exports (${targets.size}) and type declarations resolve to existing files.`
        : `${findings.length} packaging problem(s) found.`,
    );
  },
};

const sourceRule: Rule = {
  id: 'source/javascript-or-typescript',
  title: 'Source is JavaScript or TypeScript',
  summary:
    'The project contains JavaScript/TypeScript implementation files, and its TypeScript configuration is usable when present.',
  obs: 'OBS-001',
  category: 'source',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'source-javascript-or-typescript',
  async evaluate(context) {
    const scan = await context.scan(
      ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'],
      ['**/*.d.ts', '**/*.d.mts', '**/*.d.cts'],
    );
    const implementations = scan.files.filter((file) => {
      const language = sourceLanguageOf(file.path);
      return language !== undefined && language !== 'declaration';
    });

    if (implementations.length === 0) {
      const declarations = scan.files.length;
      return {
        status: 'FAIL',
        message:
          declarations > 0
            ? 'Only TypeScript declaration files were found; OBS-001 requires real JavaScript/TypeScript implementations.'
            : 'No JavaScript or TypeScript source files found. OBS-001 requires the project to be implemented in JavaScript or TypeScript.',
        findings: [
          finding(
            '.',
            'SOURCE_MISSING',
            'Add JavaScript (.js/.mjs/.cjs/.jsx) or TypeScript (.ts/.mts/.cts/.tsx) implementation sources.',
          ),
        ],
      };
    }

    const tsconfig = await context.tsconfig();
    const hasTypeScript = implementations.some((file) => {
      const language = sourceLanguageOf(file.path);
      return language === 'typescript' || language === 'tsx';
    });

    if (tsconfig.status === 'invalid') {
      return {
        status: 'WARNING',
        message: `Sources found, but tsconfig.json is invalid: ${tsconfig.message}`,
        findings: [finding('tsconfig.json', 'TSCONFIG_INVALID', tsconfig.message)],
      };
    }

    if (tsconfig.status === 'missing') {
      if (hasTypeScript) {
        return {
          status: 'WARNING',
          message:
            'TypeScript sources are present but no tsconfig.json was found; type checking and declaration output are unverifiable.',
          findings: [
            finding('tsconfig.json', 'TSCONFIG_MISSING', 'Add a tsconfig.json for TypeScript sources.'),
          ],
        };
      }
      return {
        status: 'PASS',
        message: `Found ${implementations.length} JavaScript source file(s); no TypeScript configuration required.`,
      };
    }

    const findings: Finding[] = [];
    const includes = asStringArray(tsconfig.value['include']);
    const files = asStringArray(tsconfig.value['files']);
    const hasInputs = (includes?.length ?? 0) > 0 || (files?.length ?? 0) > 0;
    const compilerOptions = isRecord(tsconfig.value['compilerOptions'])
      ? tsconfig.value['compilerOptions']
      : {};

    if (!hasInputs && hasTypeScript) {
      findings.push(
        finding(
          'tsconfig.json',
          'TSCONFIG_NO_INPUTS',
          'tsconfig.json declares neither "include" nor "files", so TypeScript sources would not be compiled.',
        ),
      );
    }
    const moduleSetting = compilerOptions['module'];
    const resolutionSetting = compilerOptions['moduleResolution'];
    const moduleOk =
      (typeof moduleSetting === 'string' && moduleSetting.toLowerCase() !== 'none') ||
      (typeof resolutionSetting === 'string' && resolutionSetting.toLowerCase() !== 'classic');

    if (!moduleOk) {
      findings.push(
        finding(
          'tsconfig.json',
          'TSCONFIG_MODULE_UNSET',
          'No "module" or "moduleResolution" setting: Node.js ESM/CommonJS output is ambiguous.',
        ),
      );
    }

    if (findings.length > 0) {
      return cap(findings, 'WARNING', `${findings.length} TypeScript configuration warning(s).`);
    }
    return {
      status: 'PASS',
      message: `Found ${implementations.length} JavaScript/TypeScript source file(s) and a valid tsconfig.json.`,
    };
  },
};

const dependencyHygieneRule: Rule = {
  id: 'package/dependency-hygiene',
  title: 'Dependencies use secure, portable specifiers',
  summary:
    'Runtime dependency specifiers are not local filesystem paths or unencrypted HTTP URLs, so the published package installs reproducibly.',
  obs: 'OBS-001',
  category: 'package',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'package-dependency-hygiene',
  async evaluate(context) {
    const manifest = await context.manifest();
    if (manifest === undefined) {
      return { status: 'NOT_APPLICABLE', message: 'No valid package.json.' };
    }
    const publishable = await context.isPublishablePackage();
    if (!publishable) {
      return {
        status: 'NOT_APPLICABLE',
        message: 'Private project: dependency specifiers are not published, so portability checks do not apply.',
      };
    }

    const findings: Finding[] = [];
    for (const section of ['dependencies', 'optionalDependencies'] as const) {
      const dependencies = manifest[section];
      if (!isRecord(dependencies)) {
        continue;
      }
      for (const [name, rawSpec] of Object.entries(dependencies)) {
        if (typeof rawSpec !== 'string') {
          findings.push(
            finding('package.json', 'DEPENDENCY_SPEC_INVALID', `"${name}" in "${section}" must be a string.`),
          );
          continue;
        }
        const kind = classifySpecifier(rawSpec);
        if (kind === 'local') {
          findings.push(
            finding(
              'package.json',
              'DEPENDENCY_LOCAL_PATH',
              `"${name}" uses a local path (${rawSpec}); consumers of the published package cannot resolve it. Use a registry version or workspace protocol.`,
            ),
          );
        } else if (kind === 'insecure-url') {
          findings.push(
            finding(
              'package.json',
              'DEPENDENCY_INSECURE',
              `"${name}" uses a non-HTTPS or unsupported URL (${rawSpec}); use a registry version or an HTTPS URL.`,
            ),
          );
        }
      }
    }

    const peerDependencies = manifest['peerDependencies'];
    if (isRecord(peerDependencies)) {
      for (const [name, rawSpec] of Object.entries(peerDependencies)) {
        if (typeof rawSpec === 'string' && classifySpecifier(rawSpec) === 'insecure-url') {
          findings.push(
            finding(
              'package.json',
              'DEPENDENCY_INSECURE',
              `Peer dependency "${name}" uses a non-HTTPS URL (${rawSpec}).`,
            ),
          );
        }
      }
    }

    const scripts = manifest.scripts;
    if (isRecord(scripts)) {
      for (const hook of ['preinstall', 'install', 'postinstall'] as const) {
        const value = scripts[hook];
        if (typeof value !== 'string') {
          continue;
        }
        if (/husky|simple-git-hooks|lefthook|patch-package|is-ci/.test(value) || /node-gyp rebuild|prebuild-install|node-pre-gyp/.test(value)) {
          continue;
        }
        findings.push(
          finding(
            'package.json',
            'PACKAGE_INSTALL_SCRIPT',
            `A "${hook}" script runs automatically for every consumer: "${value}". Remove it, or allow-list it explicitly when it is genuinely required.`,
          ),
        );
      }
    }

    return cap(
      findings,
      statusFor(findings, 'error'),
      findings.length === 0 ? 'Dependency specifiers are secure and portable.' : `${findings.length} dependency problem(s).`,
    );
  },
};

/** Resolve `relativePath` under `root`, throwing when it escapes. */
function relativeInside(root: string, relativePath: string): string {
  const absolute = resolveInsideRoot(root, relativePath);
  return path.relative(root, absolute).split(path.sep).join('/');
}

async function fileExistsInside(root: string, relativePath: string): Promise<boolean> {
  if (relativePath.length === 0) {
    return false;
  }
  try {
    const absolute = resolveInsideRoot(root, relativePath);
    const stats = await stat(absolute);
    return stats.isFile();
  } catch {
    return false;
  }
}
const licenseMetadataRule: Rule = {
  id: 'license/package-metadata',
  title: 'Package metadata declares the Unlicense',
  summary: 'A package manifest declares "license": "Unlicense" so npm and SCA tools see the public-domain dedication.',
  obs: 'OBS-003',
  category: 'license',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'license-package-metadata',
  async evaluate(context) {
    const manifest = await context.manifest();
    if (manifest === undefined) {
      return {
        status: 'NOT_APPLICABLE',
        message: 'No parseable package.json in the project root; license metadata is checked when a manifest exists.',
      };
    }
    const license = manifest.license;
    if (license === REQUIRED_SPDX_LICENSE) {
      return { status: 'PASS', message: 'package.json declares "license": "Unlicense".' };
    }
    if (isRecord(license) || typeof license === 'string') {
      return {
        status: 'FAIL',
        message: `package.json declares ${JSON.stringify(license)} instead of "Unlicense". OSL projects must not add a more restrictive license.`,
        findings: [
          finding(
            'package.json',
            'LICENSE_METADATA_MISMATCH',
            `Set "license" to "Unlicense" (SPDX). Legacy object form and other identifiers are rejected.`,
          ),
        ],
      };
    }
    return {
      status: 'FAIL',
      message: 'package.json has no "license" field.',
      findings: [finding('package.json', 'LICENSE_METADATA_MISSING', 'Add "license": "Unlicense".')],
    };
  },
};

// ---------------------------------------------------------------------------
// OBS-002 — No placeholders
// ---------------------------------------------------------------------------

const placeholderCoreRule: Rule = {
  id: 'placeholder/production-code',
  title: 'No placeholder implementations in production code',
  summary:
    'Shipped source files contain no not-implemented throws, empty exported functions, TODO-gated returns or mock-only modules.',
  obs: 'OBS-002',
  category: 'placeholder',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'placeholder-production-code',
  async evaluate(context) {
    const scan = await context.scan(['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'], ['**/*.d.ts', '**/*.d.mts', '**/*.d.cts']);
    const production = scan.files.filter(
      (file) =>
        sourceLanguageOf(file.path) !== 'declaration' &&
        !isTestPath(file.path) &&
        !isExamplePath(file.path) &&
        !isDocumentationPath(file.path),
    );
    if (production.length === 0) {
      return {
        status: 'NOT_APPLICABLE',
        message: 'No production JavaScript/TypeScript files were found to inspect.',
      };
    }

    const findings: Finding[] = [];
    for (const file of production) {
      const read = await context.readText(file.path);
      if (!read.ok) {
        if (read.reason === 'too_large') {
          findings.push(
            finding(file.path, 'SOURCE_TOO_LARGE', `File is larger than the analysis limit: ${read.message}`, {}),
          );
        }
        continue;
      }
      if (read.content.includes('\0')) {
        continue;
      }
      if (meaningfulCodeLength(read.content) === 0) {
        findings.push(
          finding(file.path, 'SOURCE_EMPTY', 'Source file contains no code (only comments or whitespace).'),
        );
        continue;
      }
      for (const match of detectPlaceholders(read.content)) {
        findings.push(
          finding(file.path, `PLACEHOLDER_${match.kind.toUpperCase().replace(/-/g, '_')}`, describePlaceholder(match.kind), {
            line: match.line,
            excerpt: match.snippet,
          }),
        );
      }
    }

    if (findings.length > 0) {
      return cap(
        findings,
        'FAIL',
        `${findings.length} placeholder signal(s) in ${new Set(findings.map((entry) => entry.file)).size} production file(s).`,
      );
    }
    return {
      status: 'PASS',
      message: `No placeholder implementations detected across ${production.length} production source file(s).`,
    };
  },
};

function describePlaceholder(kind: string): string {
  switch (kind) {
    case 'not-implemented-error':
      return 'Throws a "not implemented" error instead of implementing the feature.';
    case 'empty-function':
      return 'Exported function or method has an empty body.';
    case 'todo-directive':
      return 'Comment marks incomplete work (TODO/FIXME) on shipped code.';
    case 'todo-return':
      return 'Placeholder return (`return undefined`) gated by a TODO/FIXME comment.';
    case 'mock-only-export':
      return 'Module exports only hardcoded mock values.';
    default:
      return kind;
  }
}

const todoCommentsRule: Rule = {
  id: 'placeholder/advisory-comments',
  title: 'Incomplete-work markers are tracked (advisory)',
  summary:
    'Tests, examples, scripts and documentation may contain TODO/FIXME markers, but they are surfaced so they cannot hide silently.',
  obs: 'OBS-002',
  category: 'placeholder',
  severity: 'advisory',
  overridable: false,
  docsAnchor: 'placeholder-advisory-comments',
  async evaluate(context) {
    const scan = await context.scan(
      ['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,md,markdown,rst,txt}'],
      [],
      { scope: 'repository' },
    );
    const candidates = scan.files.filter(
      (file) =>
        isTestPath(file.path) ||
        isExamplePath(file.path) ||
        isDocumentationPath(file.path) ||
        /\.(?:md|markdown|rst|txt)$/i.test(file.path),
    );
    const findings: Finding[] = [];
    const marker = /\b(TODO|FIXME|XXX|HACK)\b/g;
    const markdownLike = new Set<string>();
    for (const file of candidates) {
      if (/\.(?:md|markdown|rst|txt)$/i.test(file.path)) {
        markdownLike.add(file.path);
      }
    }
    for (const file of candidates) {
      if (file.size > 512 * 1024) {
        continue;
      }
      const read = await context.readText(file.path);
      if (!read.ok) {
        continue;
      }
      const lines = read.content.split('\n');
      // Track fenced code blocks in Markdown: a marker inside a fence is an
      // example, never a note the maintainer left for themselves.
      let insideFence = false;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? '';
        marker.lastIndex = 0;
        const match = marker.exec(line);
        const isFence = /^\s*(?:```|~~~)/.test(line);
        if (isFence) {
          insideFence = !insideFence;
        }
        if (match === null) {
          continue;
        }
        if (insideFence || isFence) {
          findings.push(
            finding(file.path, 'ADVISORY_MARKER_MENTION', `"${match[1] ?? 'TODO'}" appears inside a documented code example.`, {
              line: index + 1,
              excerpt: line.trim().slice(0, 160),
            }),
          );
          continue;
        }
        // Prose paragraphs wrap: judge a prose line together with its
        // neighbours so continuation lines are not mistaken for directives.
        if (markdownLike.has(file.path)) {
          const context = [lines[index - 1] ?? '', line, lines[index + 1] ?? ''].join(' ');
          if (/`[^`]*\b(?:TODO|FIXME|XXX|HACK)\b/.test(context) || /the word\s+(?:TODO|FIXME)/i.test(context)) {
            findings.push(
              finding(file.path, 'ADVISORY_MARKER_MENTION', `"${match[1] ?? 'TODO'}" is part of a documented explanation.`, {
                line: index + 1,
                excerpt: line.trim().slice(0, 160),
              }),
            );
            continue;
          }
        }
        const markerName = match[1] ?? 'TODO';
        const trimmedLine = line.trim();
        // Distinguish prose that *documents* a marker from prose that *is* a
        // tracked note. Mentions appear inside backticks or quotes, inside a
        // Markdown table row, or as a checklist item; a standalone sentence
        // such as "TODO: replace the mock data" is a tracked note.
        const markerWord = '(?:TODO|FIXME|XXX|HACK)';
        const identifierMention = new RegExp(String.raw`[A-Za-z0-9_]${markerWord}|${markerWord}[A-Za-z0-9_]`, 'i');
        const illustrative =
          // Markdown: inline code, tables, checklists.
          /`[^`]*\b(?:TODO|FIXME|XXX|HACK)\b[^`]*`/.test(trimmedLine) ||
          /"[^"]*\b(?:TODO|FIXME|XXX|HACK)\b[^"]*"/.test(trimmedLine) ||
          /^\|/.test(trimmedLine) ||
          /^[-*+]\s+\[[ xX]\]/.test(trimmedLine) ||
          // Code: the marker is part of an identifier (e.g. a function called
          // `reportTheDocumentationTodo`), or the line is a test assertion or
          // string literal describing the marker rather than a note to self.
          identifierMention.test(trimmedLine) ||
          /\b(?:expect|assert|describe|it|test)\s*\(/.test(trimmedLine) ||
          // Test fixtures feed marker text to the scanner through a helper
          // (`detectPlaceholders('// TODO …')`), which is a demonstration of
          // the behaviour under test, not a note in shipped code.
          /\b(?:detectPlaceholders|checkProject|extractComments)\s*\(/.test(trimmedLine) ||
          /^[`'"]/.test(trimmedLine) ||
          /\b(?:marker|markers|word|occurrences?)\b/i.test(trimmedLine);
        findings.push(
          finding(
            file.path,
            illustrative ? 'ADVISORY_MARKER_MENTION' : 'ADVISORY_MARKER',
            illustrative
              ? `"${markerName}" appears quoted as an example, not as a tracked note.`
              : `"${markerName}" marker in a non-production file; keep it visible but it does not block compliance.`,
            {
              line: index + 1,
              excerpt: trimmedLine.slice(0, 160),
            },
          ),
        );
        if (findings.length >= MAX_FINDINGS_PER_RULE) {
          return {
            status: 'WARNING',
            message: `At least ${MAX_FINDINGS_PER_RULE} incomplete-work markers in tests, examples or docs (showing the first ${MAX_FINDINGS_PER_RULE}).`,
            findings,
          };
        }
      }
    }
    if (findings.length === 0) {
      return { status: 'PASS', message: 'No incomplete-work markers in tests, examples or documentation.' };
    }
    const tracked = findings.filter((entry) => entry.code === 'ADVISORY_MARKER').length;
    const mentions = findings.length - tracked;
    return {
      status: 'WARNING',
      message: `${tracked} tracked marker(s) and ${mentions} documented mention(s) in non-production files (advisory, does not block compliance).`,
      findings,
    };
  },
};

// ---------------------------------------------------------------------------
// OBS-003 — Unlicense
// ---------------------------------------------------------------------------

const licenseFileRule: Rule = {
  id: 'license/file-present',
  title: 'A license file is present',
  summary: 'The repository root contains LICENSE, UNLICENSE or COPYING.',
  obs: 'OBS-003',
  category: 'license',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'license-file-present',
  async evaluate(context) {
    const licensePath = await context.licenseFile();
    if (licensePath === undefined) {
      return {
        status: 'FAIL',
        message: 'No license file found (looked for LICENSE, LICENSE.md, LICENSE.txt, UNLICENSE, UNLICENSE.txt, COPYING).',
        findings: [
          finding('LICENSE', 'LICENSE_MISSING', 'Add the full Unlicense text as LICENSE (or UNLICENSE) in the repository root.'),
        ],
      };
    }
    return { status: 'PASS', message: `License file found: ${licensePath}.` };
  },
};

const unlicenseTextRule: Rule = {
  id: 'license/unlicense-text',
  title: 'The license file contains the complete Unlicense',
  summary:
    'The license file contains the canonical Unlicense text and adds no restrictive conditions around it.',
  obs: 'OBS-003',
  category: 'license',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'license-unlicense-text',
  async evaluate(context) {
    const licensePath = await context.licenseFile();
    if (licensePath === undefined) {
      return { status: 'NOT_APPLICABLE', message: 'No license file; see license/file-present.' };
    }
    const read = await context.readText(licensePath);
    if (!read.ok) {
      return {
        status: 'FAIL',
        message: `Could not read ${licensePath}: ${read.message}`,
        findings: [finding(licensePath, 'LICENSE_UNREADABLE', read.message)],
      };
    }
    const analysis = analyzeLicenseText(read.content);
    if (!analysis.containsCanonical) {
      const hint =
        analysis.similarity > 0.9 && analysis.firstDifference !== undefined
          ? ` The text is ${(analysis.similarity * 100).toFixed(1)}% identical; first difference near word ${analysis.firstDifference.wordIndex + 1}: expected "${analysis.firstDifference.expected}", found "${analysis.firstDifference.actual}".`
          : '';
      return {
        status: 'FAIL',
        message: `The license file does not contain the complete Unlicense text.${hint}`,
        findings: [
          finding(
            licensePath,
            'LICENSE_NOT_UNLICENSE',
            `Replace the license file with the verbatim Unlicense text (${analysis.missingPhrases.length} required phrase(s) missing).`,
            { excerpt: read.content.trim().slice(0, 160) },
          ),
        ],
      };
    }
    if (!analysis.compliant) {
      return {
        status: 'FAIL',
        message:
          'The license file contains the Unlicense but adds restrictive or substantial extra terms. OSL must not impose conditions beyond the Unlicense.',
        findings: [
          finding(
            licensePath,
            'LICENSE_EXTRA_TERMS',
            'Remove additional conditions around the Unlicense text; document optional expectations in README/docs instead.',
            { excerpt: analysis.extraText.slice(0, 160) },
          ),
        ],
      };
    }
    return {
      status: 'PASS',
      message: 'The license file contains the complete, unmodified Unlicense text.',
    };
  },
};

const sourceHeadersRule: Rule = {
  id: 'license/source-headers',
  title: 'Source files do not claim a conflicting license (advisory)',
  summary:
    'Source files do not carry "All rights reserved", SPDX headers for a different license, or EULA-style terms.',
  obs: 'OBS-003',
  category: 'license',
  severity: 'advisory',
  overridable: false,
  docsAnchor: 'license-source-headers',
  async evaluate(context) {
    const scan = await context.scan(['**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}'], ['**/*.d.ts']);
    const findings: Finding[] = [];
    for (const file of scan.files) {
      if (isTestPath(file.path) || isExamplePath(file.path) || file.size > 256 * 1024) {
        continue;
      }
      const read = await context.readText(file.path);
      if (!read.ok) {
        continue;
      }
      const head = read.content.slice(0, 2048);
      const conflicting = /spdx-license-identifier:\s*([a-z0-9.+-]+)/i.exec(head);
      if (conflicting !== null) {
        const identifier = conflicting[1] ?? '';
        if (identifier.toLowerCase() !== 'unlicense') {
          findings.push(
            finding(file.path, 'LICENSE_HEADER_CONFLICT', `SPDX header declares "${identifier}" instead of "Unlicense".`, {
              line: 1,
            }),
          );
        }
        continue;
      }
      if (/\ball rights reserved\b/i.test(head)) {
        findings.push(
          finding(file.path, 'LICENSE_HEADER_ALL_RIGHTS_RESERVED', '"All rights reserved" contradicts the public-domain dedication.', {
            line: 1,
          }),
        );
      }
    }
    return cap(
      findings,
      statusFor(findings, 'warning'),
      findings.length === 0 ? 'No conflicting license headers in source files.' : `${findings.length} conflicting header(s).`,
    );
  },
};

// ---------------------------------------------------------------------------
// Documentation, CI and repository hygiene
// ---------------------------------------------------------------------------

const readmeRule: Rule = {
  id: 'repository/readme',
  title: 'The repository documents itself',
  summary:
    'A README exists and covers what the project is, how it licenses itself, and how to install or use it.',
  obs: 'OBS-001',
  category: 'documentation',
  severity: 'advisory',
  overridable: true,
  docsAnchor: 'repository-readme',
  async evaluate(context) {
    const readmePath = await context.readmeFile();
    if (readmePath === undefined) {
      return {
        status: 'WARNING',
        message: 'No README found. Documentation is required for a publicly usable standard.',
        findings: [finding('README.md', 'README_MISSING', 'Add a README explaining purpose, license and usage.')],
      };
    }
    const read = await context.readText(readmePath);
    if (!read.ok) {
      return {
        status: 'WARNING',
        message: `README exists but cannot be read: ${read.message}`,
        findings: [finding(readmePath, 'README_UNREADABLE', read.message)],
      };
    }
    const findings: Finding[] = [];
    const content = read.content;
    if (/\b(?:install|installation|getting started|usage|quick start)\b/i.test(content) === false) {
      findings.push(
        finding(readmePath, 'README_NO_USAGE', 'README does not describe installation or usage.', { line: 1 }),
      );
    }
    const mentionsLicense = /\bunlicense\b|\bpublic domain\b|\blicen[cs]e\b/i.test(content);
    if (!mentionsLicense) {
      findings.push(
        finding(readmePath, 'README_NO_LICENSE', 'README does not mention the license.', { line: 1 }),
      );
    }
    return cap(
      findings,
      statusFor(findings, 'warning'),
      findings.length === 0 ? `README (${readmePath}) covers purpose, usage and license.` : `${findings.length} README gap(s).`,
    );
  },
};

const hygieneRule: Rule = {
  id: 'repository/ignore-and-secrets',
  title: 'Ignore rules and committed-secret hygiene',
  summary:
    '.gitignore excludes node_modules and build output, and no .env file containing credentials is committed.',
  obs: 'OBS-004',
  category: 'repository',
  severity: 'advisory',
  overridable: true,
  docsAnchor: 'repository-ignore-and-secrets',
  async evaluate(context) {
    const findings: Finding[] = [];
    const gitignore = await context.readText('.gitignore');
    if (!gitignore.ok) {
      if (gitignore.reason === 'missing') {
        findings.push(
          finding('.gitignore', 'GITIGNORE_MISSING', 'Add a .gitignore that excludes node_modules, build output and .env files.'),
        );
      }
    } else {
      const lines = new Set(
        gitignore.content
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0 && !line.startsWith('#')),
      );
      if (![...lines].some((line) => /^\/?node_modules\/?$/.test(line))) {
        findings.push(finding('.gitignore', 'GITIGNORE_NODE_MODULES', 'Exclude node_modules/ from version control.'));
      }
      // Build output should normally be ignored. Two legitimate exceptions are
      // recognised: the package explicitly *publishes* a committed dist/ (the
      // `files` field lists it), which is how build-free consumers and this
      // repository's example fixture work; and there is no build step at all.
      const excludesDist = [...lines].some((line) => /^\/?(dist|build|out|lib)\/?$/.test(line));
      const manifest = await context.manifest();
      const filesField = asStringArray(manifest?.['files']);
      const publishesDist =
        filesField !== undefined &&
        filesField.some((entry) => /^\/?(?:dist|build|out|lib)\/?$/.test(entry));
      const scripts = manifest?.['scripts'];
      const hasBuildScript = isRecord(scripts) && typeof scripts['build'] === 'string';
      const committedDist = await context
        .scan([], [], { includeBuildOutput: true, scope: 'repository' })
        .then((scan) => scan.files.some((file) => /^(?:dist|build|out)\/[^/]+\.[cm]?js$/.test(file.path)));
      const intentional = publishesDist && committedDist;
      if (!excludesDist && !intentional && hasBuildScript) {
        findings.push(
          finding(
            '.gitignore',
            'GITIGNORE_BUILD_OUTPUT',
            'Exclude build output (dist/, build/, out/) from version control, or publish the committed build explicitly via "files".',
          ),
        );
      }
    }

    const envLike = await context.scan(
      ['**/.env', '**/.env.*', '**/*.pem', '**/id_rsa', '**/id_ed25519'],
      [],
      { scope: 'repository' },
    );
    const committedEnv = envLike.files.filter((file) => !/\.(?:example|sample|template)$/i.test(file.path));
    if (committedEnv.length > 0) {
      for (const file of committedEnv.slice(0, 10)) {
        findings.push(
          finding(file.path, 'SECRET_FILE_COMMITTED', 'Credential-like file is committed. Remove it and add it to .gitignore.'),
        );
      }
    }
    let npmrcCommitted: string | undefined;
    const npmrc = await context.readText('.npmrc');
    if (npmrc.ok && /_authToken\s*=|_auth\s*=/.test(npmrc.content)) {
      npmrcCommitted = '.npmrc';
      findings.push(
        finding('.npmrc', 'SECRET_FILE_COMMITTED', '.npmrc contains an authentication token; use CI secrets instead.', {
          line: 1,
        }),
      );
    }
    void npmrcCommitted;

    return cap(
      findings,
      statusFor(findings, 'warning'),
      findings.length === 0
        ? 'Ignore rules and repository hygiene look sound.'
        : `${findings.length} repository hygiene issue(s).`,
    );
  },
};

const workflowExistenceRule: Rule = {
  id: 'ci/workflow-present',
  title: 'Automated compliance runs in CI',
  summary:
    'A GitHub Actions workflow runs the OSL checker or this repository\'s own compliance script.',
  obs: 'OBS-004',
  category: 'ci',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'ci-workflow-present',
  async evaluate(context) {
    const workflows = await context.scan(
      ['.github/workflows/*.yml', '.github/workflows/*.yaml'],
      [],
      { scope: 'repository' },
    );
    if (workflows.files.length === 0) {
      return {
        status: 'FAIL',
        message: 'No GitHub Actions workflows found under .github/workflows/. OBS-004 requires automated compliance verification.',
        findings: [
          finding(
            '.github/workflows',
            'CI_WORKFLOW_MISSING',
            'Add a workflow (see the OSL reusable-compliance.yml) that runs the compliance checker on pull requests.',
          ),
        ],
      };
    }
    const findings: Finding[] = [];
    let complianceWorkflows = 0;
    let reusableOnly = 0;
    for (const file of workflows.files) {
      const read = await context.readText(file.path);
      if (!read.ok) {
        continue;
      }
      // Reusable workflows (workflow_call) only run compliance when another
      // workflow calls them, so they satisfy OBS-004 on their own.
      const isReusable = /^on:\s*\n?\s*workflow_call:/m.test(read.content) || /^\s{0,2}workflow_call:/m.test(read.content);
      const runsOsl =
        /\bosl\b|open-standard-license|scripts\/compliance\.(?:ts|mjs|js)/.test(read.content) ||
        /(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?compliance\b/.test(read.content);
      if (runsOsl) {
        complianceWorkflows += 1;
        continue;
      }
      if (isReusable) {
        reusableOnly += 1;
        continue;
      }
      findings.push(
        finding(
          file.path,
          'CI_WORKFLOW_NOT_COMPLIANCE',
          'This workflow does not run the OSL checker; at least one workflow must (add "npx -y open-standard-license@^1 check --strict" or call the reusable workflow).',
        ),
      );
    }
    if (complianceWorkflows === 0 && findings.length > 0) {
      return {
        status: 'FAIL',
        message: `Found ${workflows.files.length} workflow(s), but none runs OSL compliance verification.`,
        findings,
      };
    }
    if (findings.length > 0) {
      return cap(findings, 'WARNING', `${complianceWorkflows} workflow(s) run compliance; ${findings.length} do not.`);
    }
    const reusableNote = reusableOnly > 0 ? ` (${reusableOnly} reusable workflow(s) not counted)` : '';
    return {
      status: 'PASS',
      message: `${complianceWorkflows} workflow(s) run OSL compliance verification${reusableNote}.`,
    };
  },
};

const workflowSafetyRule: Rule = {
  id: 'ci/workflow-safety',
  title: 'CI workflows follow security hardening',
  summary:
    'Workflows use pinned actions, least-privilege permissions and do not interpolate untrusted event data directly into shell commands.',
  obs: 'OBS-004',
  category: 'ci',
  severity: 'mandatory',
  overridable: false,
  docsAnchor: 'ci-workflow-safety',
  async evaluate(context) {
    const workflows = await context.scan(
      ['.github/workflows/*.yml', '.github/workflows/*.yaml'],
      [],
      { scope: 'repository' },
    );
    if (workflows.files.length === 0) {
      return { status: 'NOT_APPLICABLE', message: 'No workflows to inspect.' };
    }
    const findings: Finding[] = [];
    for (const file of workflows.files) {
      const read = await context.readText(file.path);
      if (!read.ok) {
        continue;
      }
      const lines = read.content.split('\n');
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? '';
        const uses = /^\s*(?:-\s*)?uses:\s*([^\s#]+)/.exec(line);
        if (uses !== null) {
          const reference = uses[1] ?? '';
          if (reference.startsWith('./') || reference.startsWith('docker://')) {
            continue;
          }
          const at = reference.lastIndexOf('@');
          const version = at === -1 ? '' : reference.slice(at + 1);
          const pinned = /^[0-9a-f]{40}$/i.test(version);
          const commentPinned = /#\s*v?\d+(?:\.\d+){0,2}/i.test(line);
          if (!pinned && !commentPinned) {
            findings.push(
              finding(
                file.path,
                'CI_UNPINNED_ACTION',
                `Action "${reference}" is not pinned to a commit SHA or documented major version comment.`,
                { line: index + 1, excerpt: line.trim() },
              ),
            );
          }
        }
        // Script injection: untrusted event data must never reach the shell.
        // A `run:` step may be a single line, a `run: |` block, or a `run: >`
        // folded block, so track the block's indentation and inspect every line
        // it contains rather than only the line with `run:`.
        // `github.head_ref` comes from the fork's branch name, and every
        // `github.event.*` field except a small set of repository-controlled
        // ones is attacker-controlled. `inputs.*` is trusted only for `type:
        // boolean` (validated by Actions), never for `string`.
        const injectionPattern =
          /\$\{\{\s*github\.head_ref\s*\}\}|\$\{\{\s*github\.event\.(?:issue|pull_request|comment|review|discussion|head_commit|commits)[\w.]*\s*\}\}|\$\{\{\s*(?:inputs|github\.event\.inputs)\.[\w-]*(?:command|title|body|name|message|branch|label|path|ref)[\w-]*\s*\}\}/i;
        const run = /^(\s*)(?:-\s*)?run:\s*(?:(\||>)[-+]?\s*)?(.*)$/.exec(line);
        if (run !== null) {
          const indent = (run[1] ?? '').length + (line.trimStart().startsWith('-') ? 2 : 0);
          const blockStart = run[2] !== undefined ? index + 1 : index;
          const inline = run[3] ?? '';
          const isBlock = run[2] !== undefined;
          const lastLine = isBlock
            ? (() => {
                let end = index;
                for (let scan = index + 1; scan < lines.length; scan += 1) {
                  const candidate = lines[scan] ?? '';
                  if (candidate.trim().length === 0) {
                    end = scan;
                    continue;
                  }
                  const candidateIndent = candidate.length - candidate.trimStart().length;
                  if (candidateIndent <= indent) {
                    break;
                  }
                  end = scan;
                }
                return end;
              })()
            : index;
          for (let stepLine = blockStart; stepLine <= lastLine && stepLine < lines.length; stepLine += 1) {
            const candidate = stepLine === index ? inline : lines[stepLine] ?? '';
            if (!injectionPattern.test(candidate)) {
              continue;
            }
            findings.push(
              finding(
                file.path,
                'CI_SCRIPT_INJECTION',
                'Untrusted event data is interpolated into a shell command (script injection risk). Pass it through an environment variable instead.',
                { line: stepLine + 1, excerpt: candidate.trim() },
              ),
            );
            break;
          }
          continue;
        }
      }
      if (!/^permissions:/m.test(read.content) && !/^on:\s*\n[\s\S]*?\bpermissions:/m.test(read.content)) {
        findings.push(
          finding(
            file.path,
            'CI_PERMISSIONS_MISSING',
            'No top-level "permissions:" block: add least-privilege permissions (contents: read unless more is required).',
          ),
        );
      }
      if (/permissions:\s*\n\s+[^\n]*:\s*write-all/im.test(read.content)) {
        findings.push(
          finding(file.path, 'CI_PERMISSIONS_WRITE_ALL', 'Workflow requests "write-all"; grant only the scopes it needs.'),
        );
      }
      if (/\bpull_request_target\b/.test(read.content) && /\bactions\/checkout\b/.test(read.content)) {
        const linesWithCheckout = read.content.split('\n');
        const targetIndex = linesWithCheckout.findIndex((line) => /pull_request_target/.test(line));
        const checkoutIndex = linesWithCheckout.findIndex((line) => /actions\/checkout/.test(line));
        if (targetIndex !== -1 && checkoutIndex > targetIndex) {
          findings.push(
            finding(
              file.path,
              'CI_PULL_REQUEST_TARGET_CHECKOUT',
              '"pull_request_target" combined with checking out the pull request head exposes repository secrets.',
            ),
          );
        }
      }
    }
    return cap(
      findings,
      statusFor(findings, 'error'),
      findings.length === 0 ? 'Workflows are pinned, least-privilege and injection-free.' : `${findings.length} CI hardening issue(s).`,
    );
  },
};

export const RULES: readonly Rule[] = [
  packageManifestRule,
  packageExportsRule,
  sourceRule,
  dependencyHygieneRule,
  placeholderCoreRule,
  todoCommentsRule,
  licenseFileRule,
  unlicenseTextRule,
  licenseMetadataRule,
  sourceHeadersRule,
  readmeRule,
  hygieneRule,
  workflowExistenceRule,
  workflowSafetyRule,
];

/** Look up rule descriptors by id. */
export function ruleDescriptors(): RuleDescriptor[] {
  return RULES.map(({ evaluate: _evaluate, summary, ...descriptor }) => ({ ...descriptor, summary }));
}

/** Look up a single rule. */
export function findRule(id: string): Rule | undefined {
  return RULES.find((rule) => rule.id === id);
}
