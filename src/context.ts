/**
 * Project context: everything rules need about the inspected repository,
 * loaded exactly once per run.
 *
 * Loading is lazy and memoised. Reading the project never executes project
 * code, never spawns child processes and never follows symlinks outside the
 * root (see src/fsutil.ts).
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';

import { LICENSE_FILE_NAMES, README_FILE_NAMES } from './constants.js';
import {
  DEFAULT_IGNORED_DIRECTORIES,
  expandBraces,
  globToRegExp,
  parseJsonSafe,
  pathExists,
  readTextFileSafe,
  resolveInsideRoot,
  walkProject,
  type ProjectFile,
  type ReadTextResult,
  type WalkOptions,
} from './fsutil.js';
import { parseJsoncSafe } from './jsonc.js';
import type { PackageJson } from './types.js';

export type PackageJsonState =
  | { status: 'missing' }
  | {
      status: 'invalid';
      path: 'package.json';
      message: string;
      line?: number;
      column?: number;
    }
  | { status: 'valid'; path: 'package.json'; value: PackageJson; raw: string };

export type TsconfigState =
  | { status: 'missing' }
  | { status: 'invalid'; path: string; message: string }
  | { status: 'valid'; path: string; value: Record<string, unknown>; raw: string };

export interface PackageManagerInfo {
  name: 'npm' | 'pnpm' | 'yarn' | 'bun' | 'unknown';
  /** Lockfiles found in the root, in a stable order. */
  lockfiles: string[];
  /** True when the repository is (or contains) a package workspace. */
  isWorkspaceRoot: boolean;
}

/** Reasons a directory cannot be inspected at all. */
export class ProjectRootError extends Error {
  public readonly code: 'missing' | 'not_a_directory' | 'unreadable';

  public constructor(message: string, code: ProjectRootError['code']) {
    super(message);
    this.name = 'ProjectRootError';
    this.code = code;
  }
}

export interface FileScan {
  files: ProjectFile[];
  truncated: boolean;
  skippedSymlinks: string[];
}

export interface ScanFilters {
  /** Extra globs appended to every rule's `exclude` list. */
  exclude?: readonly string[];
  /** When non-empty, every scanned file must match at least one glob. */
  include?: readonly string[];
}

export class ProjectContext {
  /** Absolute, resolved project root. */
  public readonly root: string;
  private readonly cache = new Map<string, unknown>();
  private readonly filters: ScanFilters;

  public constructor(root: string, filters: ScanFilters = {}) {
    this.root = path.resolve(root);
    this.filters = filters;
  }

  /** The effective user filters (used by tests and the report). */
  public scanFilters(): ScanFilters {
    return this.filters;
  }

  private memo<T>(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.cache.get(key);
    if (existing !== undefined) {
      return existing as Promise<T>;
    }
    const pending = load();
    this.cache.set(key, pending);
    return pending;
  }

  /** Verify the root exists and is a readable directory. */
  public async assertUsable(): Promise<void> {
    try {
      const stats = await stat(this.root);
      if (!stats.isDirectory()) {
        throw new ProjectRootError(`Project root is not a directory: ${this.root}`, 'not_a_directory');
      }
    } catch (error) {
      if (error instanceof ProjectRootError) {
        throw error;
      }
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        throw new ProjectRootError(`Project root does not exist: ${this.root}`, 'missing');
      }
      throw new ProjectRootError(
        `Project root is not readable: ${this.root} (${code ?? 'unknown error'})`,
        'unreadable',
      );
    }
  }

  /** Relative path of the first existing file in `names`, or `undefined`. */
  public async findFirst(names: readonly string[]): Promise<string | undefined> {
    for (const name of names) {
      try {
        if (await pathExists(resolveInsideRoot(this.root, name))) {
          return name;
        }
      } catch {
        continue;
      }
    }
    return undefined;
  }

  public readText(relativePath: string, maxBytes?: number): Promise<ReadTextResult> {
    return readTextFileSafe(this.root, relativePath, maxBytes === undefined ? {} : { maxBytes });
  }

  /** License file path (LICENSE, UNLICENSE, COPYING, ...) if present. */
  public licenseFile(): Promise<string | undefined> {
    return this.memo('licenseFile', () => this.findFirst(LICENSE_FILE_NAMES));
  }

  /** Readme file path if present. */
  public readmeFile(): Promise<string | undefined> {
    return this.memo('readmeFile', async () => {
      const found = await this.findFirst(README_FILE_NAMES);
      if (found !== undefined) {
        return found;
      }
      // Case-insensitive fallback: README.MD, readme.md, ...
      try {
        const scan = await this.scan([], []);
        return scan.files
          .map((file) => file.path)
          .filter((file) => !file.includes('/'))
          .sort((left, right) => left.localeCompare(right, 'en'))
          .find((file) => /^readme(?:\.(?:md|markdown|rst|txt))?$/i.test(file));
      } catch {
        return undefined;
      }
    });
  }

  public packageJson(): Promise<PackageJsonState> {
    return this.memo('packageJson', async () => {
      const read = await this.readText('package.json');
      if (!read.ok) {
        if (read.reason === 'missing') {
          return { status: 'missing' };
        }
        return {
          status: 'invalid',
          path: 'package.json',
          message: read.message,
        };
      }
      const parsed = parseJsonSafe<PackageJson>(read.content);
      if (!parsed.ok) {
        return {
          status: 'invalid',
          path: 'package.json',
          message: parsed.message,
          ...(parsed.line === undefined ? {} : { line: parsed.line }),
          ...(parsed.column === undefined ? {} : { column: parsed.column }),
        };
      }
      return { status: 'valid', path: 'package.json', value: parsed.value, raw: read.content };
    });
  }

  /** Parsed `package.json`, or `undefined` when missing or invalid. */
  public async manifest(): Promise<PackageJson | undefined> {
    const state = await this.packageJson();
    return state.status === 'valid' ? state.value : undefined;
  }

  /**
   * Is this a publishable npm package? True when a valid manifest exists and
   * `private` is not `true`. Private projects (workspace roots, applications)
   * are still checked for source quality, but npm packaging rules become
   * NOT_APPLICABLE instead of failing.
   */
  public async isPublishablePackage(): Promise<boolean> {
    const manifest = await this.manifest();
    return manifest !== undefined && manifest.private !== true;
  }

  public tsconfig(): Promise<TsconfigState> {
    return this.memo('tsconfig', async () => {
      const read = await this.readText('tsconfig.json');
      if (!read.ok) {
        return read.reason === 'missing'
          ? { status: 'missing' }
          : { status: 'invalid', path: 'tsconfig.json', message: read.message };
      }
      const parsed = parseJsoncSafe<Record<string, unknown>>(read.content);
      if (!parsed.ok) {
        return { status: 'invalid', path: 'tsconfig.json', message: parsed.message };
      }
      return { status: 'valid', path: 'tsconfig.json', value: parsed.value, raw: read.content };
    });
  }

  public packageManager(): Promise<PackageManagerInfo> {
    return this.memo('packageManager', async () => {
      const candidates = [
        'package-lock.json',
        'npm-shrinkwrap.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'bun.lockb',
        'bun.lock',
      ];
      const lockfiles: string[] = [];
      for (const candidate of candidates) {
        if (await pathExists(path.join(this.root, candidate))) {
          lockfiles.push(candidate);
        }
      }
      const manifest = await this.manifest();
      const isWorkspaceRoot =
        manifest?.['workspaces'] !== undefined ||
        (await pathExists(path.join(this.root, 'pnpm-workspace.yaml'))) ||
        (await pathExists(path.join(this.root, 'lerna.json'))) ||
        (await pathExists(path.join(this.root, 'rush.json')));

      let name: PackageManagerInfo['name'] = 'unknown';
      if (lockfiles.includes('pnpm-lock.yaml')) {
        name = 'pnpm';
      } else if (lockfiles.includes('yarn.lock')) {
        name = 'yarn';
      } else if (lockfiles.includes('bun.lockb') || lockfiles.includes('bun.lock')) {
        name = 'bun';
      } else if (lockfiles.includes('package-lock.json') || lockfiles.includes('npm-shrinkwrap.json')) {
        name = 'npm';
      }
      return { name, lockfiles, isWorkspaceRoot };
    });
  }

  /**
   * Recursive file listing, memoised per options.
   *
   * By default build output (`dist/`, `build/`, `out/`) and VCS folders are
   * pruned: rules that inspect *source* must not be confused by generated code.
   * Rules asking "what is committed?" pass `{ includeBuildOutput: true }` so
   * that a committed build directory is visible to them.
   *
   * `scope` tells the context whether the user's `include` configuration should
   * apply to this scan. A user include narrows *code* scans (so a project can
   * say "only `src/` is shipped code"), but it must never hide repository-level
   * evidence such as the license, CI workflows or a README — doing so would
   * produce misleading failures unrelated to the user's intent.
   */
  public scan(
    include: readonly string[],
    exclude: readonly string[],
    options: { includeBuildOutput?: boolean; scope?: 'code' | 'repository' } = {},
  ): Promise<FileScan> {
    const includeBuildOutput = options.includeBuildOutput === true;
    // User filters narrow a scan; they can never widen it:
    //  - a rule's own `include` is the ceiling (a rule that reads workflows
    //    must never be pointed at unrelated data files by user config);
    //  - the user `exclude` is always added;
    //  - a user `include` is applied as an additional exclusion of everything
    //    that does not match it, so the effective set is rule-patterns ∩
    //    user-patterns.
    const applyUserInclude = (options.scope ?? 'code') === 'code';
    const userInclude = applyUserInclude
      ? (this.filters.include ?? []).flatMap((pattern) => expandBraces(pattern))
      : [];
    const userIncludeMatchers = userInclude.map(globToRegExp);
    const effectiveExclude = [...exclude, ...(this.filters.exclude ?? [])];
    const filter =
      userIncludeMatchers.length > 0
        ? (relativePath: string) => userIncludeMatchers.some((matcher) => matcher.test(relativePath))
        : undefined;
    const key = `scan:${include.join('\u0000')}:${effectiveExclude.join('\u0000')}:${includeBuildOutput ? 'with-build' : 'source'}`;
    return this.memo(key, async () => {
      const walkOptions: WalkOptions = {
        include,
        exclude: effectiveExclude,
        ...(filter === undefined ? {} : { filter }),
        ignoreDirectories: includeBuildOutput
          ? DEFAULT_IGNORED_DIRECTORIES.filter(
              (directory) => !['dist', 'build', 'out'].includes(directory),
            )
          : DEFAULT_IGNORED_DIRECTORIES,
      };
      return walkProject(this.root, walkOptions);
    });
  }
}
