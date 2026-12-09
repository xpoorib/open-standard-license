/**
 * JSONC (JSON with comments) support.
 *
 * TypeScript's `tsconfig.json` is JSONC: it allows `//` and `/* *\/` comments,
 * trailing commas and (historically) a UTF-8 BOM. `JSON.parse` rejects all of
 * these, so the compliance engine needs a small, safe converter.
 *
 * The implementation is a single-pass, string-aware scanner. It never uses
 * `eval` or `Function`, and it refuses inputs above a size limit.
 */

import { parseJsonSafe, type JsonParseResult } from './fsutil.js';

/** Maximum tsconfig size accepted by the engine (1 MiB). */
export const MAX_JSONC_BYTES = 1024 * 1024;

/**
 * Strip comments and trailing commas from JSONC text.
 *
 * Characters inside string literals (including escaped quotes) are preserved
 * verbatim, so string values containing `//` or `,}` are not damaged.
 */
export function stripJsonComments(input: string): string {
  const withoutBom = input.replace(/^\uFEFF/, '');
  let output = '';
  let index = 0;
  const length = withoutBom.length;
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (index < length) {
    const character = withoutBom[index] ?? '';
    const next = withoutBom[index + 1] ?? '';

    if (inLineComment) {
      if (character === '\n') {
        inLineComment = false;
        output += character;
      }
      index += 1;
      continue;
    }

    if (inBlockComment) {
      if (character === '*' && next === '/') {
        inBlockComment = false;
        index += 2;
        continue;
      }
      if (character === '\n') {
        output += '\n';
      }
      index += 1;
      continue;
    }

    if (inString) {
      output += character;
      if (character === '\\') {
        output += next;
        index += 2;
        continue;
      }
      if (character === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }

    if (character === '"') {
      inString = true;
      output += character;
      index += 1;
      continue;
    }

    if (character === '/' && next === '/') {
      inLineComment = true;
      index += 2;
      continue;
    }

    if (character === '/' && next === '*') {
      inBlockComment = true;
      index += 2;
      continue;
    }

    output += character;
    index += 1;
  }

  return removeTrailingCommas(output);
}

/**
 * Remove commas that are immediately followed (modulo whitespace) by `}` or `]`.
 *
 * A comma is held back until the next significant character is known, so
 * `[1,]`, `{"a":{"b":1},}` and `[{"a":1},]` all lose the trailing comma while
 * `[1,2]` keeps both. Whitespace is buffered alongside the comma so formatting
 * is preserved.
 */
function removeTrailingCommas(input: string): string {
  const output: string[] = [];
  let inString = false;
  let buffer = '';
  let sawComma = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index] ?? '';

    if (inString) {
      output.push(character);
      if (character === '\\') {
        output.push(input[index + 1] ?? '');
        index += 1;
        continue;
      }
      if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      if (sawComma) {
        output.push(',', buffer);
        buffer = '';
        sawComma = false;
      }
      inString = true;
      output.push(character);
      continue;
    }

    if (character === ',') {
      if (sawComma) {
        // Two commas in a row: keep the first, drop the second later.
        output.push(',', buffer);
        buffer = '';
      }
      sawComma = true;
      continue;
    }

    if (/\s/.test(character)) {
      if (sawComma) {
        buffer += character;
        continue;
      }
      output.push(character);
      continue;
    }

    if (sawComma) {
      if (character !== '}' && character !== ']') {
        output.push(',');
      }
      output.push(buffer);
      buffer = '';
      sawComma = false;
    }
    output.push(character);
  }

  if (sawComma) {
    // Dangling comma at end of input is malformed; keep it so the JSON parser
    // reports the real error.
    output.push(',', buffer);
  }

  return output.join('');
}

/** Parse JSONC text without throwing. */
export function parseJsoncSafe<T = unknown>(text: string): JsonParseResult<T> {
  if (Buffer.byteLength(text, 'utf8') > MAX_JSONC_BYTES) {
    return { ok: false, message: `JSONC document exceeds ${MAX_JSONC_BYTES} bytes` };
  }
  let stripped: string;
  try {
    stripped = stripJsonComments(text);
  } catch (error) {
    return {
      ok: false,
      message: `Could not preprocess JSONC: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return parseJsonSafe<T>(stripped);
}
