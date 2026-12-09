import { describe, expect, it } from 'vitest';

import {
  detectMockOnlyModule,
  detectPlaceholders,
  extractComments,
  findEmptyExportedFunction,
  isDocumentationPath,
  isExamplePath,
  isJavaScriptOrTypeScript,
  isTestPath,
  meaningfulCodeLength,
  sourceLanguageOf,
} from '../src/source-scan.js';

describe('extractComments', () => {
  it('extracts line and block comments', () => {
    const source = `// leading\nconst a = 1; /* inline */\n/**\n * jsdoc\n */\nconst b = 2;\n`;
    const { comments } = extractComments(source);
    expect(comments.map((comment) => comment.text)).toEqual(['leading', 'inline', 'jsdoc']);
  });

  it('ignores comment markers inside strings and templates', () => {
    const source = `
const url = "https://example.com//path";
const tpl = \`// not a comment \${"/* nor this */"}\`;
const re = /\\/\\*not-a-comment/g;
`;
    const { comments } = extractComments(source);
    expect(comments).toHaveLength(0);
  });

  it('removes comments from the code view while preserving line numbers', () => {
    const source = `const a = 1; // one\nconst b = 2;\n`;
    const { codeWithoutComments } = extractComments(source);
    expect(codeWithoutComments.split('\n')).toHaveLength(3);
    expect(codeWithoutComments).toContain('const a = 1;');
    expect(codeWithoutComments).not.toContain('one');
  });

  it('handles nested template literal interpolation', () => {
    const source = 'const x = `a${`b${"c"}`}d`;\n// after\n';
    const { comments } = extractComments(source);
    expect(comments.map((comment) => comment.text)).toEqual(['after']);
  });
});

describe('detectPlaceholders', () => {
  it('flags a not-implemented throw', () => {
    const matches = detectPlaceholders(`export function pay(): void {\n  throw new Error('not implemented');\n}\n`);
    expect(matches.some((match) => match.kind === 'not-implemented-error')).toBe(true);
  });

  it('flags a Promise.reject of not-implemented', () => {
    const matches = detectPlaceholders(`export const pay = () => Promise.reject(new Error('Not yet implemented'));\n`);
    expect(matches.some((match) => match.kind === 'not-implemented-error')).toBe(true);
  });

  it('flags an empty exported function', () => {
    const matches = detectPlaceholders('export function calculate(): number {\n}\n');
    expect(matches.some((match) => match.kind === 'empty-function')).toBe(true);
  });

  it('flags an arrow function that returns only undefined', () => {
    const matches = detectPlaceholders('export const calculate = (): number | undefined => undefined;\n');
    expect(matches.some((match) => match.kind === 'empty-function')).toBe(true);
  });

  it('does not flag a real implementation that merely mentions the word TODO in prose', () => {
    const matches = detectPlaceholders(`/**\n * Formats a date. See the roadmap for TODO tracking.\n */\nexport function format(date: Date): string {\n  return date.toISOString();\n}\n`);
    expect(matches).toHaveLength(0);
  });

  it('treats bare TODO markers without a description as bookkeeping', () => {
    const matches = detectPlaceholders('// TODO\nexport const a = 1;\n');
    expect(matches).toHaveLength(0);
  });

  it('reports a TODO comment describing missing work as an advisory warning', () => {
    const matches = detectPlaceholders('// TODO: implement billing before v1\nexport const a = 1;\n');
    expect(matches.map((match) => match.kind)).toContain('todo-directive');
  });

  it('flags a TODO-gated placeholder return', () => {
    const matches = detectPlaceholders(`export function total() {\n  // TODO: implement the real calculation\n  return undefined;\n}\n`);
    expect(matches.some((match) => match.kind === 'todo-return')).toBe(true);
  });

  it('suppresses TODO markers in test fixtures', () => {
    const matches = detectPlaceholders('// TODO: add more cases\nexpect(1).toBe(1);\n', { test: true });
    expect(matches).toHaveLength(0);
  });

  it('still reports not-implemented throws in tests (they hide real gaps)', () => {
    const matches = detectPlaceholders(`it('works', () => { throw new Error('not implemented'); });\n`, { test: true });
    expect(matches.some((match) => match.kind === 'not-implemented-error')).toBe(true);
  });

  it('does not flag a legitimate throw of a domain error', () => {
    const matches = detectPlaceholders(`export function parse(value: string): number {\n  const parsed = Number(value);\n  if (Number.isNaN(parsed)) {\n    throw new Error('Invalid number');\n  }\n  return parsed;\n}\n`);
    expect(matches).toHaveLength(0);
  });

  it('does not flag a string mentioning "not implemented" outside a throw', () => {
    const matches = detectPlaceholders(`export const message = 'not implemented yet';\n`);
    expect(matches.filter((match) => match.kind === 'not-implemented-error')).toHaveLength(0);
  });

  it('reports line numbers relative to the file', () => {
    const source = `const a = 1;\nconst b = 2;\nexport function empty() {}\n`;
    const matches = detectPlaceholders(source);
    const empty = matches.find((match) => match.kind === 'empty-function');
    expect(empty?.line).toBe(3);
  });
});

describe('detectMockOnlyModule', () => {
  it('flags a purpose-named NotImplementedError thrown with no arguments', () => {
    expect(detectPlaceholders('export function pay() { throw new NotImplementedError(); }')).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'not-implemented-error' })]),
    );
  });

  it('does not flag a purpose-named error class declared and used honestly', () => {
    const source = [
      'export class UnsupportedFormatError extends Error {',
      '  public constructor(format: string) { super(`Unsupported format: ${format}`); }',
      '}',
      'export function parse(format: string) {',
      '  if (format !== "json") { throw new UnsupportedFormatError(format); }',
      '  return JSON.parse("{}");',
      '}',
    ].join('\n');
    expect(detectPlaceholders(source)).toHaveLength(0);
  });

  it('flags assert.fail and assert(false) in exported code', () => {
    expect(detectPlaceholders('export function f() { assert.fail("TODO"); }')).not.toHaveLength(0);
    expect(detectPlaceholders('export function f() { assert(false); }')).not.toHaveLength(0);
  });

  it('accepts a real thrown domain error and an empty catch block', () => {
    const source = [
      'export function safeDivide(left: number, right: number): number {',
      '  if (right === 0) { throw new RangeError("division by zero"); }',
      '  try { return left / right; } catch { return 0; }',
      '}',
    ].join('\n');
    expect(detectPlaceholders(source)).toHaveLength(0);
  });

  it('accepts an empty interface (no runtime promise)', () => {
    expect(detectPlaceholders('export interface Props {}')).toHaveLength(0);
  });

  it('detects a module exporting only mock constants', () => {
    expect(detectMockOnlyModule(`export const mockUser = { id: 1 };\nexport const fakeTotal = 42;\n`)).toBeDefined();
  });

  it('does not flag a module with behaviour', () => {
    expect(detectMockOnlyModule(`export const mockUser = { id: 1 };\nexport function greet(name: string) { return name; }\n`)).toBeUndefined();
  });

  it('does not flag exported non-mock constants', () => {
    expect(detectMockOnlyModule('export const MAX_RETRIES = 3;\n')).toBeUndefined();
  });
});

describe('findEmptyExportedFunction', () => {
  it('finds a method with an empty body', () => {
    expect(findEmptyExportedFunction('class A {\n  reset() {}\n}\n')).toBeDefined();
  });

  it('returns undefined for real implementations', () => {
    expect(findEmptyExportedFunction('export function add(a, b) { return a + b; }\n')).toBeUndefined();
  });
});

describe('path classification', () => {
  it('detects JavaScript and TypeScript languages', () => {
    expect(sourceLanguageOf('a.ts')).toBe('typescript');
    expect(sourceLanguageOf('a.mts')).toBe('typescript');
    expect(sourceLanguageOf('a.tsx')).toBe('tsx');
    expect(sourceLanguageOf('a.js')).toBe('javascript');
    expect(sourceLanguageOf('a.cjs')).toBe('javascript');
    expect(sourceLanguageOf('types.d.ts')).toBe('declaration');
    expect(sourceLanguageOf('a.json')).toBeUndefined();
    expect(isJavaScriptOrTypeScript('src/index.ts')).toBe(true);
    expect(isJavaScriptOrTypeScript('README.md')).toBe(false);
  });

  it('classifies tests, examples and documentation', () => {
    expect(isTestPath('tests/a.ts')).toBe(true);
    expect(isTestPath('src/a.test.ts')).toBe(true);
    expect(isTestPath('src/a.ts')).toBe(false);
    expect(isExamplePath('examples/demo/index.js')).toBe(true);
    expect(isExamplePath('src/demo.ts')).toBe(false);
    expect(isDocumentationPath('docs/guide.md')).toBe(true);
    expect(isDocumentationPath('src/guide.ts')).toBe(false);
  });
});

describe('meaningfulCodeLength', () => {
  it('ignores comments and whitespace', () => {
    expect(meaningfulCodeLength('// only a comment\n\nexport {};')).toBeGreaterThan(0);
    expect(meaningfulCodeLength('/* a */\n\n\t')).toBe(0);
  });
});
