/**
 * Safe filesystem primitives used by the compliance engine.
 *
 * Security properties (see SECURITY.md):
 * - every requested path is resolved and verified to stay inside the project
 *   root, both lexically and after symlink resolution;
 * - symbolic links that escape the root are refused;
 * - file reads are bounded by a configurable size limit;
 * - JSON and YAML parsing never throws; callers receive a discriminated result;
 * - nothing in this module executes repository code (no `eval`, no child
 *   processes, no module loading from the inspected project).
 */

import { constants as fsConstants } from 'node:fs';
import { access, lstat, readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

/** Default maximum size of a file the engine will read (2 MiB). */
export const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Default maximum number of files visited in a single scan (25 000). */
export const DEFAULT_MAX_FILES = 25_000;

/** Directory names that are never traversed as project source. */
export const DEFAULT_IGNORED_DIRECTORIES: readonly string[] = [
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.output',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  '.yarn',
  '.pnpm-store',
  'vendor',
];

/** Error raised when a path would escape the project root or is otherwise unsafe. */
export class UnsafePathError extends Error {
  public readonly requestedPath: string;

  public constructor(requestedPath: string, reason: string) {
    super(`Unsafe path rejected (${reason}): ${requestedPath}`);
    this.name = 'UnsafePathError';
    this.requestedPath = requestedPath;
  }
}

/** Error raised when the file limit for a scan is exceeded. */
export class FileLimitError extends Error {
  public constructor(limit: number) {
    super(
      `File limit exceeded (${limit}). Refusing to scan further to protect against unbounded traversal; narrow the scan with "include"/"exclude" configuration.`,
    );
    this.name = 'FileLimitError';
  }
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
}

/**
 * Resolve `relativePath` inside `root` and refuse anything that escapes it.
 * Purely lexical: no filesystem access, so it also works for paths that do not
 * exist yet.
 */
export function resolveInsideRoot(root: string, relativePath: string): string {
  if (typeof relativePath !== 'string' || relativePath.length === 0) {
    throw new UnsafePathError(String(relativePath), 'empty path');
  }
  if (relativePath.includes('\0')) {
    throw new UnsafePathError(relativePath, 'NUL byte in path');
  }
  const absoluteRoot = path.resolve(root);
  const candidate = path.resolve(absoluteRoot, relativePath);
  if (!isInside(absoluteRoot, candidate) || candidate === absoluteRoot) {
    throw new UnsafePathError(relativePath, 'outside the project root');
  }
  return candidate;
}

export interface SymlinkCheck {
  /** True when the path (or one of its ancestors) is a symlink. */
  hasSymlink: boolean;
  /** Real path after resolving symlinks, when the target exists. */
  realPath?: string;
  /** True when the real path is inside the real project root. */
  escapesRoot: boolean;
}

/**
 * Inspect every path component for symbolic links and report whether the final
 * target escapes the project root. Never throws for missing paths.
 */
export async function checkSymlinks(root: string, relativePath: string): Promise<SymlinkCheck> {
  const absolute = resolveInsideRoot(root, relativePath);
  const realRoot = await safeRealpath(root);

  let current = realRoot;
  const segments = path
    .relative(path.resolve(root), absolute)
    .split(path.sep)
    .filter((segment) => segment.length > 0);
  let hasSymlink = false;

  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink()) {
        hasSymlink = true;
      }
    } catch {
      // Missing intermediate component: the final target does not exist.
      return { hasSymlink, escapesRoot: false };
    }
  }

  const realTarget = await safeRealpath(current);
  return {
    hasSymlink,
    realPath: realTarget,
    escapesRoot: !isInside(realRoot, realTarget),
  };
}

async function safeRealpath(target: string): Promise<string> {
  try {
    return await realpath(target);
  } catch {
    return path.resolve(target);
  }
}

/**
 * Resolve a path for reading, refusing traversal and symlink escapes.
 * Throws `UnsafePathError` when the path is not safe.
 */
export async function resolveSafeExistingPath(root: string, relativePath: string): Promise<string> {
  const absolute = resolveInsideRoot(root, relativePath);
  const check = await checkSymlinks(root, relativePath);
  if (check.escapesRoot) {
    throw new UnsafePathError(relativePath, 'symlink escapes the project root');
  }
  return absolute;
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export type ReadTextResult =
  | { ok: true; content: string; size: number }
  | {
      ok: false;
      reason: 'missing' | 'not_a_file' | 'too_large' | 'unreadable' | 'unsafe';
      message: string;
      size?: number;
    };

export interface ReadTextOptions {
  maxBytes?: number;
}

/**
 * Read a UTF-8 text file inside the project root with size and safety checks.
 * Never throws: failures are returned as a discriminated result so rules can
 * report them as findings instead of crashing the engine.
 */
export async function readTextFileSafe(
  root: string,
  relativePath: string,
  options: ReadTextOptions = {},
): Promise<ReadTextResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_FILE_BYTES;
  let absolute: string;
  try {
    absolute = await resolveSafeExistingPath(root, relativePath);
  } catch (error) {
    return {
      ok: false,
      reason: 'unsafe',
      message: error instanceof Error ? error.message : String(error),
    };
  }

  let stats;
  try {
    stats = await stat(absolute);
  } catch {
    return { ok: false, reason: 'missing', message: `File not found: ${relativePath}` };
  }
  if (!stats.isFile()) {
    return { ok: false, reason: 'not_a_file', message: `Not a regular file: ${relativePath}` };
  }
  if (stats.size > maxBytes) {
    return {
      ok: false,
      reason: 'too_large',
      message: `File exceeds the ${maxBytes} byte limit: ${relativePath}`,
      size: stats.size,
    };
  }

  try {
    const buffer = await readFile(absolute);
    return { ok: true, content: buffer.toString('utf8'), size: stats.size };
  } catch (error) {
    return {
      ok: false,
      reason: 'unreadable',
      message: `Could not read ${relativePath}: ${error instanceof Error ? error.message : String(error)}`,
      size: stats.size,
    };
  }
}

export type JsonParseResult<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; message: string; line?: number; column?: number };

/**
 * Locate the first syntax error in a JSON document and report its byte offset.
 *
 * `JSON.parse` error messages have changed shape across V8 versions (and the
 * offset was removed entirely in some releases), so we cannot rely on them for
 * diagnostics. This validator walks the document with a recursive-descent
 * grammar and returns the offset of the first structural error, or `undefined`
 * when the document is well-formed. It is only used after `JSON.parse` has
 * already failed, so its result is purely advisory.
 */
export function findJsonSyntaxErrorOffset(text: string): number | undefined {
  let index = 0;
  const fail = (): never => {
    throw new JsonSyntaxSignal(index);
  };
  const skipWhitespace = (): void => {
    while (index < text.length && /[ \t\n\r]/.test(text[index] ?? '')) {
      index += 1;
    }
  };
  const parseString = (): void => {
    if (text[index] !== '"') {
      fail();
    }
    index += 1;
    while (index < text.length) {
      const character = text[index] ?? '';
      if (character === '"') {
        index += 1;
        return;
      }
      if (character === '\\') {
        index += 2;
        continue;
      }
      if ((character.codePointAt(0) ?? 0) < 0x20) {
        fail();
      }
      index += 1;
    }
    fail();
  };
  const parseNumber = (): void => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(index));
    if (match === null) {
      return fail();
    }
    index += match[0].length;
  };
  const parseLiteral = (literal: string): void => {
    if (text.slice(index, index + literal.length) !== literal) {
      fail();
    }
    index += literal.length;
  };
  const parseValue = (): void => {
    skipWhitespace();
    const character = text[index];
    if (character === '{') {
      parseObject();
      return;
    }
    if (character === '[') {
      parseArray();
      return;
    }
    if (character === '"') {
      parseString();
      return;
    }
    if (character === 't') {
      parseLiteral('true');
      return;
    }
    if (character === 'f') {
      parseLiteral('false');
      return;
    }
    if (character === 'n') {
      parseLiteral('null');
      return;
    }
    parseNumber();
  };
  const parseObject = (): void => {
    index += 1;
    skipWhitespace();
    if (text[index] === '}') {
      index += 1;
      return;
    }
    for (;;) {
      skipWhitespace();
      if (text[index] !== '"') {
        fail();
      }
      parseString();
      skipWhitespace();
      if (text[index] !== ':') {
        fail();
      }
      index += 1;
      parseValue();
      skipWhitespace();
      if (text[index] === ',') {
        index += 1;
        continue;
      }
      if (text[index] === '}') {
        index += 1;
        return;
      }
      fail();
    }
  };
  const parseArray = (): void => {
    index += 1;
    skipWhitespace();
    if (text[index] === ']') {
      index += 1;
      return;
    }
    for (;;) {
      parseValue();
      skipWhitespace();
      if (text[index] === ',') {
        index += 1;
        continue;
      }
      if (text[index] === ']') {
        index += 1;
        return;
      }
      fail();
    }
  };

  try {
    parseValue();
    skipWhitespace();
    if (index !== text.length) {
      fail();
    }
    return undefined;
  } catch (error) {
    if (error instanceof JsonSyntaxSignal) {
      return Math.min(error.offset, text.length);
    }
    return 0;
  }
}

class JsonSyntaxSignal extends Error {
  public readonly offset: number;

  public constructor(offset: number) {
    super('JSON syntax error');
    this.name = 'JsonSyntaxSignal';
    this.offset = offset;
  }
}

function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, offset);
  const lines = before.split('\n');
  return { line: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
}

/** Parse JSON without throwing. Includes 1-based line/column when available. */
export function parseJsonSafe<T = unknown>(text: string): JsonParseResult<T> {
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const offset = findJsonSyntaxErrorOffset(text);
    if (offset === undefined) {
      return { ok: false, message };
    }
    const { line, column } = offsetToLineColumn(text, offset);
    return { ok: false, message, line, column };
  }
}

export interface ProjectFile {
  /** Path relative to the root, POSIX separators. */
  path: string;
  size: number;
}

export interface WalkOptions {
  include?: readonly string[];
  exclude?: readonly string[];
  ignoreDirectories?: readonly string[];
  maxFiles?: number;
  signal?: AbortSignal;
  /**
   * Final say on whether a file is visited, applied after `include`/`exclude`.
   * Used to let user configuration narrow a rule's scan without ever widening
   * it: the rule's own patterns are the ceiling.
   */
  filter?: (relativePath: string) => boolean;
}

/**
 * Recursively list regular files under `root`.
 *
 * - symbolic links are reported by path but never followed, so a link cannot
 *   pull content from outside the root into the scan;
 * - ignored directories are pruned by basename;
 * - `include`/`exclude` are simple globs (`*`, `**`, `?`, character classes are
 *   not supported) evaluated against POSIX-style relative paths;
 * - traversal order is deterministic (sorted by directory entry name).
 */
export async function walkProject(
  root: string,
  options: WalkOptions = {},
): Promise<{ files: ProjectFile[]; truncated: boolean; skippedSymlinks: string[] }> {
  const ignored = new Set(
    (options.ignoreDirectories ?? DEFAULT_IGNORED_DIRECTORIES).map((name) => name.toLowerCase()),
  );
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const compileAll = (patterns: readonly string[]): RegExp[] =>
    patterns.flatMap((pattern) => expandBraces(pattern)).map(globToRegExp);
  const includeMatchers = compileAll(options.include ?? []);
  const excludeMatchers = compileAll(options.exclude ?? []);

  const files: ProjectFile[] = [];
  const skippedSymlinks: string[] = [];
  const queue: string[] = [''];

  while (queue.length > 0) {
    options.signal?.throwIfAborted();
    const relativeDirectory = queue.shift() ?? '';
    const absoluteDirectory =
      relativeDirectory === '' ? path.resolve(root) : path.join(path.resolve(root), relativeDirectory);

    let entries;
    try {
      entries = await readdir(absoluteDirectory, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name, 'en'));

    for (const entry of entries) {
      const relative = relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        skippedSymlinks.push(relative);
        continue;
      }
      if (entry.isDirectory()) {
        if (ignored.has(entry.name.toLowerCase())) {
          continue;
        }
        queue.push(relative);
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      if (excludeMatchers.some((matcher) => matcher.test(relative))) {
        continue;
      }
      if (includeMatchers.length > 0 && !includeMatchers.some((matcher) => matcher.test(relative))) {
        continue;
      }
      if (options.filter !== undefined && !options.filter(relative)) {
        continue;
      }

      const size = await lstat(path.join(absoluteDirectory, entry.name))
        .then((stats) => stats.size)
        .catch(() => 0);
      files.push({ path: relative, size });
      if (files.length >= maxFiles) {
        return { files, truncated: true, skippedSymlinks };
      }
    }
  }

  return { files, truncated: false, skippedSymlinks };
}

/**
 * Expand a single level of `{a,b,c}` alternation into multiple globs.
 *
 * Nested braces are supported. An unbalanced brace is treated literally rather
 * than throwing, because glob patterns come from untrusted project config.
 */
export function expandBraces(glob: string): string[] {
  const open = glob.indexOf('{');
  if (open === -1) {
    return [glob];
  }
  let depth = 0;
  let close = -1;
  const parts: string[] = [];
  let current = '';
  for (let index = open; index < glob.length; index += 1) {
    const character = glob[index] ?? '';
    if (character === '{') {
      depth += 1;
      if (depth === 1) {
        continue;
      }
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        close = index;
        parts.push(current);
        break;
      }
    } else if (character === ',' && depth === 1) {
      parts.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  if (close === -1) {
    return [glob];
  }
  const prefix = glob.slice(0, open);
  const suffix = glob.slice(close + 1);
  return parts.flatMap((part) => expandBraces(`${prefix}${part}${suffix}`));
}

/**
 * Compile a minimal, linear-time glob to a regular expression.
 *
 * Supported syntax: `**` (any path segments), `*` (any characters except `/`),
 * `?` (one character except `/`), `{a,b}` alternation (expanded by the caller
 * via `expandBraces`), and literal characters. The implementation is
 * deliberately small: it translates to a regex without backtracking-prone
 * constructs, and all special characters are escaped.
 */
export function globToRegExp(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  let source = '^';
  let index = 0;
  while (index < normalized.length) {
    const character = normalized[index] ?? '';
    if (character === '*') {
      const isDouble = normalized[index + 1] === '*';
      if (isDouble) {
        const isSegmentBoundary = normalized[index + 2] === '/';
        if (isSegmentBoundary) {
          source += '(?:[^/]+/)*';
          index += 3;
          continue;
        }
        source += '.*';
        index += 2;
        continue;
      }
      source += '[^/]*';
      index += 1;
      continue;
    }
    if (character === '?') {
      source += '[^/]';
      index += 1;
      continue;
    }
    source += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    index += 1;
  }
  source += '$';
  return new RegExp(source);
}
