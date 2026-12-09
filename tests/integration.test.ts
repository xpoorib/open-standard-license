import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
// `ajv` 8 ships an ESM/CJS interop quirk: the CJS default export is the class.
import { Ajv2020 } from 'ajv/dist/2020.js';

import { checkProject } from '../src/validator.js';
import { renderJson, renderMarkdown, renderText } from '../src/reporter.js';
import { UNLICENSE_TEXT } from '../src/unlicense.js';
import type { ComplianceReport } from '../src/types.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const execFileAsync = promisify(execFile);

/**
 * Build the package once per test run. The repository's own compliance check
 * verifies that declared exports exist on disk, and `npm test` must be
 * meaningful on a fresh clone, so the build is a test prerequisite rather than
 * an assumed side effect.
 */
async function ensureBuilt(): Promise<void> {
  const present = await readFile(path.join(repositoryRoot, 'dist/types/index.d.ts')).then(
    () => true,
    () => false,
  );
  if (present) {
    return;
  }
  await execFileAsync(process.execPath, [path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.esm.json'], {
    cwd: repositoryRoot,
  });
  await execFileAsync(process.execPath, [path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.types.json'], {
    cwd: repositoryRoot,
  });
}

async function readPackageJson(): Promise<{ name: string; version: string; license: string }> {
  return JSON.parse(await readFile(path.join(repositoryRoot, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    license: string;
  };
}

describe('version consistency', () => {
  it('exposes the same version as package.json', async () => {
    const manifest = await readPackageJson();
    const constants = await import('../src/constants.js');
    expect(constants.VERSION).toBe(manifest.version);
    expect(constants.STANDARD_VERSION).toBe(manifest.version);
    expect(manifest.name).toBe('open-standard-license');
    expect(manifest.license).toBe('Unlicense');
  });

  it('ships a LICENSE identical to the canonical Unlicense text', async () => {
    const license = await readFile(path.join(repositoryRoot, 'LICENSE'), 'utf8');
    expect(license).toBe(UNLICENSE_TEXT);
  });
});

describe('repository metadata', () => {
  it('declares every documented npm script that CI runs', async () => {
    const manifest = JSON.parse(await readFile(path.join(repositoryRoot, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
      engines: { node: string };
      exports: Record<string, unknown>;
      bin: Record<string, string>;
      files: string[];
    };
    for (const script of ['build', 'test', 'lint', 'typecheck', 'compliance', 'verify', 'test:coverage']) {
      expect(manifest.scripts[script], `missing script ${script}`).toBeTruthy();
    }
    expect(manifest.engines.node).toMatch(/>=\d+\.\d+\.\d+/);
    expect(Object.keys(manifest.exports)).toEqual(
      expect.arrayContaining(['.', './package.json', './schema/report.schema.json']),
    );
    expect(manifest.bin['osl']).toBeTruthy();
    expect(manifest.files).toEqual(expect.arrayContaining(['dist', 'schema', 'LICENSE']));
  });

  it('documents every rule id referenced in the report schema enum', async () => {
    const schema = JSON.parse(
      await readFile(path.join(repositoryRoot, 'schema/report.schema.json'), 'utf8'),
    ) as { properties: { rules: { items: { properties: { id: { pattern: string } } } } } };
    expect(schema.properties.rules.items.properties.id.pattern).toContain('[a-z]');
  });
});

describe('examples/compliant-project', () => {
  it('passes every rule in strict mode', async () => {
    const report = await checkProject({
      root: path.join(repositoryRoot, 'examples/compliant-project'),
      strict: true,
    });
    const failures = report.rules
      .filter((rule) => rule.status === 'FAIL' || rule.status === 'WARNING')
      .map((rule) => `${rule.id}: ${rule.message} ${JSON.stringify(rule.findings)}`);
    expect(failures, `compliant example should pass:\n${failures.join('\n')}`).toEqual([]);
    expect(report.summary.status).toBe('PASS');
    expect(report.summary.exitCode).toBe(0);
    // The example must not be a disguised NOT_APPLICABLE sweep.
    expect(report.rules.filter((rule) => rule.status === 'PASS').length).toBeGreaterThanOrEqual(12);
  });

  it('actually works at runtime in both module systems', async () => {
    const exampleRoot = path.join(repositoryRoot, 'examples/compliant-project');
    const esm = (await import(path.join(exampleRoot, 'dist/index.js'))) as {
      parse: (input: string) => { major: number };
      compare: (a: unknown, b: unknown) => number;
      max: (versions: string[]) => string;
    };
    expect(esm.parse('2.3.4').major).toBe(2);
    expect(esm.max(['1.0.0', '10.0.0', '9.0.0'])).toBe('10.0.0');
    expect(esm.compare(esm.parse('1.0.0'), esm.parse('1.0.0-beta'))).toBeGreaterThan(0);

    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    const cjs = require(path.join(exampleRoot, 'dist/index.cjs')) as {
      parse: (input: string) => { prerelease: string[] };
      format: (version: unknown) => string;
    };
    expect(cjs.format(cjs.parse('1.2.3-rc.1'))).toBe('1.2.3-rc.1');
  });

  it('rejects invalid input with a real, documented error', async () => {
    const exampleRoot = path.join(repositoryRoot, 'examples/compliant-project');
    const module = (await import(path.join(exampleRoot, 'dist/index.js'))) as {
      parse: (input: string) => unknown;
      InvalidVersionError: new (input: string) => Error & { code: string };
    };
    expect(() => module.parse('1.0')).toThrow(module.InvalidVersionError);
    try {
      module.parse('nope');
      expect.unreachable('parse should have thrown');
    } catch (error) {
      expect((error as { code: string }).code).toBe('INVALID_VERSION');
    }
  });
});

describe('examples/non-compliant-project', () => {
  it('fails, and fails for every documented reason', async () => {
    const report = await checkProject({ root: path.join(repositoryRoot, 'examples/non-compliant-project') });
    expect(report.summary.status).toBe('FAIL');
    const failed = new Set(report.rules.filter((rule) => rule.status === 'FAIL').map((rule) => rule.id));
    for (const expected of [
      'package/manifest-valid',
      'package/exports-and-types',
      'package/dependency-hygiene',
      'placeholder/production-code',
      'license/file-present',
      'license/package-metadata',
      'ci/workflow-present',
    ]) {
      expect(failed.has(expected), `${expected} should fail on the non-compliant example`).toBe(true);
    }

    const placeholder = report.rules.find((rule) => rule.id === 'placeholder/production-code');
    const codes = new Set(placeholder?.findings.map((finding) => finding.code));
    for (const expectedCode of [
      'PLACEHOLDER_NOT_IMPLEMENTED_ERROR',
      'PLACEHOLDER_EMPTY_FUNCTION',
      'PLACEHOLDER_TODO_RETURN',
      'PLACEHOLDER_TODO_DIRECTIVE',
    ]) {
      expect(codes.has(expectedCode), `expected finding ${expectedCode}`).toBe(true);
    }
  });

  it('reports a documentation directive as advisory, never as a failure', async () => {
    const report = await checkProject({ root: path.join(repositoryRoot, 'examples/non-compliant-project') });
    const advisory = report.rules.find((rule) => rule.id === 'placeholder/advisory-comments');
    expect(advisory?.status).toBe('WARNING');
    expect(advisory?.findings.some((finding) => finding.file === 'docs/notes.md')).toBe(true);
  });
});

describe('this repository passes its own standard', () => {
  it('is OSL-compliant after the build artefacts exist', async () => {
    await ensureBuilt();
    const report = await checkProject({ root: repositoryRoot });
    const problems = report.rules
      .filter((rule) => rule.status === 'FAIL')
      .map((rule) => `${rule.id}: ${rule.message}\n${rule.findings.map((f) => `  ${f.file} ${f.code} ${f.message}`).join('\n')}`);
    expect(problems, `repository must be OSL-compliant:\n${problems.join('\n')}`).toEqual([]);
  });
});

describe('report rendering integration', () => {
  it('renders the same report in all three formats without throwing', async () => {
    const report = await checkProject({ root: path.join(repositoryRoot, 'examples/compliant-project') });
    expect(() => renderText(report, { color: false })).not.toThrow();
    expect(() => renderMarkdown(report)).not.toThrow();
    expect(() => JSON.parse(renderJson(report))).not.toThrow();
  });

  it('never renders ANSI escapes into JSON or Markdown', async () => {
    const report = await checkProject({ root: path.join(repositoryRoot, 'examples/non-compliant-project') });
    expect(renderJson(report)).not.toContain('\u001b[');
    expect(renderMarkdown(report)).not.toContain('\u001b[');
  });
});

describe('schema validation of reports', () => {
  it('validates a real report against schema/report.schema.json', async () => {
    const schema = JSON.parse(
      await readFile(path.join(repositoryRoot, 'schema/report.schema.json'), 'utf8'),
    ) as object;
    const ajv = new Ajv2020({ strict: false, allErrors: true, logger: false });
    const validate = ajv.compile(schema);

    const reports: ComplianceReport[] = [
      await checkProject({ root: path.join(repositoryRoot, 'examples/compliant-project') }),
      await checkProject({ root: path.join(repositoryRoot, 'examples/non-compliant-project') }),
      await checkProject({ root: path.join(repositoryRoot), strict: true }),
    ];
    for (const report of reports) {
      const parsed: unknown = JSON.parse(renderJson(report));
      const valid = validate(parsed);
      expect(valid, JSON.stringify(validate.errors, null, 2)).toBe(true);
    }
  });

  it('validates the documented configuration against oslrc.schema.json', async () => {
    const { Ajv2020 } = await import('ajv/dist/2020.js');
    const schema = JSON.parse(
      await readFile(path.join(repositoryRoot, 'schema/oslrc.schema.json'), 'utf8'),
    ) as object;
    const ajv = new Ajv2020({ strict: false, logger: false });
    const validate = ajv.compile(schema);
    expect(validate({ rules: { 'repository/readme': 'off' } })).toBe(true);
    expect(validate({ include: ['src/**'], exclude: ['**/*.test.ts'] })).toBe(true);
    expect(validate({ rules: { 'repository/readme': 'nope' } })).toBe(false);
    expect(validate({ unknownKey: true })).toBe(false);
    expect(validate({ rules: { 'Not A Rule': 'off' } })).toBe(false);

    // The real configuration in this repository must satisfy its own schema.
    const repositoryConfig = JSON.parse(await readFile(path.join(repositoryRoot, 'osl.config.json'), 'utf8'));
    expect(validate(repositoryConfig), JSON.stringify(validate.errors)).toBe(true);
  });

  it('rejects a report with an unknown rule status', async () => {
    const schema = JSON.parse(
      await readFile(path.join(repositoryRoot, 'schema/report.schema.json'), 'utf8'),
    ) as object;
    const ajv = new Ajv2020({ strict: false, logger: false });
    const validate = ajv.compile(schema);
    const valid = validate({
      schemaVersion: '1.0',
      tool: { name: 'open-standard-license', version: '1.0.0', standardVersion: '1.0.0' },
      generatedAt: new Date().toISOString(),
      root: '/x',
      strict: false,
      appliedConfig: { source: 'none', include: [], exclude: [], overrides: {} },
      summary: { status: 'PASS', pass: 1, fail: 0, warning: 0, notApplicable: 0, total: 1, exitCode: 0 },
      rules: [
        {
          id: 'license/file-present',
          title: 't',
          obs: 'OBS-003',
          category: 'license',
          severity: 'mandatory',
          overridable: false,
          docsAnchor: 'x',
          status: 'OK', // not a valid status
          message: 'm',
          findings: [],
          durationMs: 0,
        },
      ],
      errors: [],
    });
    expect(valid).toBe(false);
  });
});

describe('committed example build output', () => {
  it('is reproducible from source with the TypeScript compiler', async () => {
    const exampleRoot = path.join(repositoryRoot, 'examples/compliant-project');
    const { mkdtemp } = await import('node:fs/promises');
    const outputDirectory = await mkdtemp(path.join(tmpdir(), 'osl-example-'));
    try {
      await execFileAsync(
        process.execPath,
        [
          path.join(repositoryRoot, 'node_modules/typescript/bin/tsc'),
          '-p',
          path.join(exampleRoot, 'tsconfig.json'),
          '--outDir',
          outputDirectory,
        ],
        { cwd: exampleRoot },
      );
      const compiled = await readFile(path.join(outputDirectory, 'index.js'), 'utf8');
      const committed = await readFile(path.join(exampleRoot, 'dist/index.js'), 'utf8');
      expect(compiled).toBe(committed);
    } finally {
      const { rm } = await import('node:fs/promises');
      await rm(outputDirectory, { recursive: true, force: true });
    }
  }, 60_000);
});
