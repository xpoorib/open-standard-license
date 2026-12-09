/**
 * Text analysis utilities: comment/string-aware scanning, placeholder pattern
 * classification, and source-file detection.
 *
 * The scanner deliberately errs towards avoiding false positives: a word such
 * as "TODO" inside a comment does not fail a project. Only patterns that look
 * like unimplemented functionality (`throw new Error('not implemented')`,
 * `return undefined; // TODO`, `assert.fail('unreachable')`, ...) are reported,
 * and documentation, tests and examples are treated as advisory by default
 * (see docs/RULES.md#obs-002).
 */

export type SourceLanguage = 'javascript' | 'typescript' | 'jsx' | 'tsx' | 'declaration';

const SOURCE_EXTENSIONS: Record<string, SourceLanguage> = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'jsx',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'tsx',
};

/** Return the source language inferred from a path, or `undefined`. */
export function sourceLanguageOf(filePath: string): SourceLanguage | undefined {
  if (filePath.endsWith('.d.ts') || filePath.endsWith('.d.mts') || filePath.endsWith('.d.cts')) {
    return 'declaration';
  }
  const dot = filePath.lastIndexOf('.');
  if (dot === -1) {
    return undefined;
  }
  return SOURCE_EXTENSIONS[filePath.slice(dot).toLowerCase()];
}

export function isJavaScriptOrTypeScript(filePath: string): boolean {
  return sourceLanguageOf(filePath) !== undefined;
}

/** True when the path lives inside a documentation folder. */
export function isDocumentationPath(filePath: string): boolean {
  const segments = filePath.toLowerCase().split('/');
  return segments.some((segment) =>
    ['docs', 'doc', 'documentation', 'site', 'website', '.github'].includes(segment),
  );
}

/** True when the path looks like a test file. */
export function isTestPath(filePath: string): boolean {
  return (
    /(?:^|\/)(?:tests?|__tests__|spec|e2e|fixtures?|test-data)\//i.test(filePath) ||
    /\.(?:test|spec|bench)\.[cm]?[jt]sx?$/i.test(filePath) ||
    /(?:^|\/)(?:vitest|jest|playwright|karma)\.config\.[cm]?[jt]s$/i.test(filePath)
  );
}

/** True when the path is inside an examples directory or named as an example. */
export function isExamplePath(filePath: string): boolean {
  return (
    /(?:^|\/)(?:examples?|samples?|demos?|templates?|benchmarks?|scripts?)\//i.test(filePath) ||
    /\.example\.[cm]?[jt]sx?$/i.test(filePath)
  );
}

export interface CommentBlock {
  /** Raw comment text, including delimiters. */
  raw: string;
  /** Inner text without delimiters, with leading `*` decoration removed. */
  text: string;
  kind: 'line' | 'block';
  /** Zero-based offset of the comment start in the source. */
  start: number;
  end: number;
}

export interface ScannedSource {
  comments: CommentBlock[];
  /** Source with comments replaced by spaces (newlines preserved). */
  codeWithoutComments: string;
}

/**
 * Extract comments from JavaScript/TypeScript source.
 *
 * This is a lexical scan, not a parser: it understands strings, template
 * literals (including nested `${}` expressions), regular-expression literals
 * and all four comment forms. It never executes or evaluates source code.
 */
export function extractComments(source: string): ScannedSource {
  const comments: CommentBlock[] = [];
  const codeChars = source.split('');
  const length = source.length;
  let index = 0;

  const blank = (start: number, end: number): void => {
    for (let position = start; position < end && position < codeChars.length; position += 1) {
      if (codeChars[position] !== '\n') {
        codeChars[position] = ' ';
      }
    }
  };

  const canStartRegex = (): boolean => {
    for (let back = index - 1; back >= 0; back -= 1) {
      const character = source[back] ?? '';
      if (/\s/.test(character)) {
        continue;
      }
      return /[=(:,![{;&|?+\-*%^~<>]/.test(character);
    }
    return true;
  };

  const readString = (quote: string): void => {
    index += 1;
    while (index < length) {
      const character = source[index] ?? '';
      if (character === '\\') {
        index += 2;
        continue;
      }
      index += 1;
      if (character === quote) {
        return;
      }
    }
  };

  const readTemplate = (): void => {
    index += 1;
    while (index < length) {
      const character = source[index] ?? '';
      if (character === '\\') {
        index += 2;
        continue;
      }
      if (character === '`') {
        index += 1;
        return;
      }
      if (character === '$' && source[index + 1] === '{') {
        index += 2;
        readExpressionUntilBrace();
        continue;
      }
      index += 1;
    }
  };

  const readExpressionUntilBrace = (): void => {
    let depth = 1;
    while (index < length && depth > 0) {
      const character = source[index] ?? '';
      if (character === '{') {
        depth += 1;
        index += 1;
        continue;
      }
      if (character === '}') {
        depth -= 1;
        index += 1;
        continue;
      }
      if (character === '"' || character === "'") {
        readString(character);
        continue;
      }
      if (character === '`') {
        readTemplate();
        continue;
      }
      index += 1;
    }
  };

  const readRegex = (): void => {
    index += 1;
    let inClass = false;
    while (index < length) {
      const character = source[index] ?? '';
      if (character === '\\') {
        index += 2;
        continue;
      }
      if (character === '[') {
        inClass = true;
      } else if (character === ']') {
        inClass = false;
      } else if (character === '/' && !inClass) {
        index += 1;
        while (index < length && /[a-z]/i.test(source[index] ?? '')) {
          index += 1;
        }
        return;
      } else if (character === '\n') {
        return;
      }
      index += 1;
    }
  };

  while (index < length) {
    const character = source[index] ?? '';
    const next = source[index + 1] ?? '';

    if (character === '/' && next === '/') {
      const start = index;
      index += 2;
      while (index < length && source[index] !== '\n') {
        index += 1;
      }
      const raw = source.slice(start, index);
      comments.push({
        raw,
        text: raw.replace(/^\/\/+\s?/, ''),
        kind: 'line',
        start,
        end: index,
      });
      blank(start, index);
      continue;
    }

    if (character === '/' && next === '*') {
      const start = index;
      index += 2;
      while (index < length && !(source[index] === '*' && source[index + 1] === '/')) {
        index += 1;
      }
      index = Math.min(index + 2, length);
      const raw = source.slice(start, index);
      const inner = raw
        .replace(/^\/\*+/, '')
        .replace(/\*+\/$/, '')
        .split('\n')
        .map((line) => line.replace(/^\s*\*\s?/, ''))
        .join('\n')
        .trim();
      comments.push({ raw, text: inner, kind: 'block', start, end: index });
      blank(start, index);
      continue;
    }

    if (character === '"' || character === "'") {
      readString(character);
      continue;
    }

    if (character === '`') {
      readTemplate();
      continue;
    }

    if (character === '/' && canStartRegex()) {
      const before = index;
      readRegex();
      if (index === before + 1) {
        index += 1;
      }
      continue;
    }

    index += 1;
  }

  return { comments, codeWithoutComments: codeChars.join('') };
}

export type PlaceholderKind =
  | 'not-implemented-error'
  | 'empty-function'
  | 'todo-return'
  | 'todo-directive'
  | 'mock-only-export';

export interface PlaceholderPatternDefinition {
  kind: PlaceholderKind;
  /** Short description used in reports. */
  description: string;
  /** Default severity for production code. */
  severity: 'fail' | 'warning';
}

export const PLACEHOLDER_PATTERNS: readonly PlaceholderPatternDefinition[] = [
  {
    kind: 'not-implemented-error',
    description: 'Code throws or rejects with "not implemented" instead of doing work.',
    severity: 'fail',
  },
  {
    kind: 'empty-function',
    description: 'Exported function or method has an empty body / returns only undefined.',
    severity: 'fail',
  },
  {
    kind: 'todo-directive',
    description: 'Comment or annotation marks incomplete core functionality (TODO/FIXME/XXX/HACK).',
    severity: 'warning',
  },
  {
    kind: 'todo-return',
    description: 'Placeholder return (`return undefined`) immediately preceded by an incomplete-work comment.',
    severity: 'fail',
  },
  {
    kind: 'mock-only-export',
    description: 'Module exports only a hardcoded/mock value with no real implementation.',
    severity: 'warning',
  },
];

const INCOMPLETE_WORK_COMMENT = /\b(?:TODO|FIXME|XXX|HACK|STUB|PLACEHOLDER|not\s+yet\s+implemented)\b/i;

/**
 * A marker that starts a marginal note, e.g. `TODO: implement`, `FIXME(scope)`,
 * `HACK - remove`. Prose mentions such as "see the roadmap for TODO tracking"
 * are deliberately not treated as directives.
 */
const DIRECTIVE_AT_START =
  /^\s*(?:[A-Z]+\s*)?(?:[-–—:*]\s*)?\(?\s*(?:[\w./@-]+\s*\)?\s*(?:[:–—-]|$))/;

const ERROR_TYPE = String.raw`(?:[\w$]+\.)*[\w$]*Error`;

const NOT_IMPLEMENTED_CALL = new RegExp(
  String.raw`\bthrow\s+(?:new\s+)?${ERROR_TYPE}\s*\(\s*(?:[\x60][^\x60]*not[\s_-]*(?:yet\s+)?implemented[^\x60]*[\x60]|'[^']*not[\s_-]*(?:yet\s+)?implemented[^']*'|"[^"]*not[\s_-]*(?:yet\s+)?implemented[^"]*")\s*\)`,
  'i',
);

const NOT_IMPLEMENTED_ASSIGNMENT = new RegExp(
  String.raw`\b(?:Promise\.reject|reject|callback)\s*\(\s*new\s+${ERROR_TYPE}\s*\(\s*['"\x60][^'"\x60]*not[\s_-]*(?:yet\s+)?implemented`,
  'i',
);

/**
 * A purpose-named error class thrown with no arguments, e.g.
 * `throw new NotImplementedError()`. This is a placeholder unless the class is
 * declared in the same file (in which case its own message/behaviour is what
 * matters, and the throw is an honest refusal).
 */
const NOT_IMPLEMENTED_ERROR_CLASS =
  /\bthrow\s+new\s+(?:[\w$]+\.)*[\w$]*(?:NotImplemented|Unimplemented|NotSupported|TODO|TODOError)[\w$]*\s*\(\s*\)/i;

const ASSERT_FAIL =
  /\bassert\.(?:fail|ok\s*\(\s*false)\s*\(|\bassert\s*\(\s*false\b|\bunreachable\s*\(\s*['"`][^'"`]*(?:implement|todo|stub)/i;

/** Describes one placeholder occurrence. */
export interface PlaceholderMatch {
  kind: PlaceholderKind;
  /** The matched snippet (trimmed, truncated). */
  snippet: string;
  /** Which part of the file it was found in. */
  where: 'code' | 'comment' | 'string';
  /** 1-based line number. */
  line: number;
}

/** Extract the directive text (everything after the marker). */
function directiveRemainder(commentText: string): string | undefined {
  const match = /\b(?:TODO|FIXME|XXX|HACK)\b\s*([\s\S]*)$/i.exec(commentText);
  return match?.[1];
}

const PLACEHOLDER_RETURN =
  /\breturn\s+(?:undefined\s*;?|void\s+0\s*;?|null\s*;?)\s*\}?/;

function lineOf(source: string, index: number): number {
  let line = 1;
  for (let position = 0; position < index && position < source.length; position += 1) {
    if (source[position] === '\n') {
      line += 1;
    }
  }
  return line;
}

function truncate(value: string, limit = 160): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1)}…` : trimmed;
}

/**
 * Detect likely placeholder implementations.
 *
 * @param source       file content
 * @param options.test treat the file as a test fixture: incomplete-work
 *                     comments and mock values are expected and are not
 *                     reported.
 */
export function detectPlaceholders(
  source: string,
  options: { test?: boolean; documentation?: boolean } = {},
): PlaceholderMatch[] {
  const { comments, codeWithoutComments } = extractComments(source);
  const matches: PlaceholderMatch[] = [];

  const declaredErrorClasses = new Set<string>();
  for (const declaration of codeWithoutComments.matchAll(
    /\bclass\s+([A-Za-z_][\w$]*)\s+extends\s+(?:[\w$.]+)?Error\b/g,
  )) {
    const name = declaration[1];
    if (name !== undefined) {
      declaredErrorClasses.add(name);
    }
  }
  const errorClassIndex = findFirstIndex(codeWithoutComments, [NOT_IMPLEMENTED_ERROR_CLASS]);
  const declaredErrorIsThrownHere =
    errorClassIndex !== undefined &&
    [...declaredErrorClasses].some((name) =>
      new RegExp(String.raw`\bthrow\s+new\s+(?:[\w$]+\.)*${name}\s*\(`).test(codeWithoutComments),
    );

  const notImplementedIndex =
    errorClassIndex !== undefined && !declaredErrorIsThrownHere
      ? errorClassIndex
      : findFirstIndex(codeWithoutComments, [NOT_IMPLEMENTED_CALL, NOT_IMPLEMENTED_ASSIGNMENT, ASSERT_FAIL]);
  if (notImplementedIndex !== undefined) {
    matches.push({
      kind: 'not-implemented-error',
      snippet: truncate(snippetAround(codeWithoutComments, notImplementedIndex)),
      where: 'code',
      line: lineOf(source, notImplementedIndex),
    });
  }

  for (const comment of comments) {
    if (!INCOMPLETE_WORK_COMMENT.test(comment.text)) {
      continue;
    }
    if (options.test) {
      continue;
    }
    const remainder = (directiveRemainder(comment.text) ?? '').trim();
    if (!DIRECTIVE_AT_START.test(comment.text)) {
      // The marker appears mid-sentence in prose, not as a directive.
      continue;
    }
    // A bare TODO/FIXME with no description is bookkeeping, not a claim of a
    // missing feature. Only report when it describes work that sounds core.
    if (remainder.length === 0) {
      continue;
    }
    matches.push({
      kind: 'todo-directive',
      snippet: truncate(comment.raw),
      where: 'comment',
      line: lineOf(source, comment.start),
    });

    const afterComment = source.slice(comment.end);
    const returnMatch = PLACEHOLDER_RETURN.exec(afterComment.slice(0, 120));
    if (returnMatch !== null && !options.test && !options.documentation) {
      matches.push({
        kind: 'todo-return',
        snippet: truncate(comment.raw),
        where: 'code',
        line: lineOf(source, comment.start),
      });
    }
  }

  const exportsOnlyMock = detectMockOnlyModule(codeWithoutComments);
  if (exportsOnlyMock !== undefined && !options.test) {
    matches.push({
      kind: 'mock-only-export',
      snippet: truncate(exportsOnlyMock),
      where: 'code',
      line: lineOf(source, codeWithoutComments.indexOf(exportsOnlyMock)),
    });
  }

  if (!options.test) {
    const emptyFunctionIndex = findEmptyExportedFunction(codeWithoutComments);
    if (emptyFunctionIndex !== undefined) {
      matches.push({
        kind: 'empty-function',
        snippet: truncate(snippetAround(codeWithoutComments, emptyFunctionIndex)),
        where: 'code',
        line: lineOf(source, emptyFunctionIndex),
      });
    }
  }

  const seen = new Set<string>();
  return matches.filter((match) => {
    const key = `${match.kind}:${match.line}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function findFirstIndex(source: string, patterns: readonly RegExp[]): number | undefined {
  let best: number | undefined;
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (match !== null && (best === undefined || match.index < best)) {
      best = match.index;
    }
  }
  return best;
}

function snippetAround(source: string, index: number, radius = 80): string {
  const start = Math.max(0, index - radius);
  const end = Math.min(source.length, index + radius);
  // Comment blanks are spaces; collapse them so the excerpt stays readable.
  return source.slice(start, end).replace(/\s+/g, ' ').trim();
}

/**
 * Detect an exported function declaration whose body contains no executable
 * statement, e.g. `export function calculate(): number {}` or
 * `export const calculate = () => undefined;`.
 */
export function findEmptyExportedFunction(source: string): number | undefined {
  const patterns: readonly RegExp[] = [
    /export\s+(?:async\s+)?function\s*\*?\s*[A-Za-z_$][\w$]*\s*\([^)]*\)\s*(?::[^{]+)?\{\s*\}/g,
    /export\s+const\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>\s*(?:undefined|null|\{\s*\}|void\s+0)\s*;?/g,
    /export\s+default\s+(?:async\s+)?function\s*[A-Za-z_$]*\s*\([^)]*\)\s*(?::[^{]+)?\{\s*\}/g,
    /(?:^|\n)\s*(?:async\s+)?[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{\s*\}\s*(?=\n|$)/g,
  ];
  let first: number | undefined;
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (match === null) {
      continue;
    }
    const offset = match[0].startsWith('\n') ? match.index + 1 : match.index;
    if (first === undefined || offset < first) {
      first = offset;
    }
  }
  return first;
}

/**
 * Detect a module that only exports literal values (a mock) and has no
 * function or class that could implement behaviour.
 */
export function detectMockOnlyModule(source: string): string | undefined {
  const exportMatches = [
    ...source.matchAll(/export\s+(?:default\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g),
  ];
  if (exportMatches.length === 0) {
    return undefined;
  }
  const hasBehaviour =
    /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class)\b/.test(source) ||
    /=>\s*\{/.test(source) ||
    /\bfunction\b/.test(source) ||
    /\bclass\b/.test(source) ||
    /\bexport\s*\{[^}]*\b(?:function|default)\b/.test(source);
  if (hasBehaviour) {
    return undefined;
  }
  const names = exportMatches.map((match) => match[1] ?? '').filter((name) => name.length > 0);
  if (names.length === 0) {
    return undefined;
  }
  const onlyMockish = names.every((name) => /(?:mock|fake|stub|dummy|sample|example|placeholder|fixture)/i.test(name));
  if (!onlyMockish) {
    return undefined;
  }
  return `exported values: ${names.join(', ')}`;
}

/**
 * Count the number of meaningful (non-comment, non-whitespace) characters.
 * Used to distinguish an empty stub file from a real implementation.
 */
export function meaningfulCodeLength(source: string): number {
  const { codeWithoutComments } = extractComments(source);
  return codeWithoutComments.replace(/\s+/g, '').length;
}
