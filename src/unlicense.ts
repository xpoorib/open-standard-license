/**
 * Canonical Unlicense text and text comparison helpers.
 *
 * The text below is the verbatim Unlicense as published by
 * <https://unlicense.org/> and mirrored by the SPDX license list
 * (`Unlicense`) and choosealicense.com. It is reproduced here as the single
 * source of truth used to generate the repository `LICENSE` file (see
 * `scripts/sync-assets.ts`) and to validate OSL projects.
 *
 * Two universally distributed variants differ only in the final URL
 * (`http://unlicense.org/` in the SPDX text, `https://unlicense.org` in the
 * choosealicense.com text) and in line wrapping. `normalizeLicenseText`
 * removes those differences so neither variant produces a false result.
 */

export const UNLICENSE_TEXT = `This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <https://unlicense.org>
`;

/** SPDX identifier of the license that OSL is based on. */
export const UNLICENSE_SPDX_ID = 'Unlicense';

const URL_PLACEHOLDER = '<unlicense-url>';

/**
 * Normalise license text for comparison.
 *
 * - strips a UTF-8 BOM and normalises line endings
 * - replaces both canonical unlicense.org URLs with a placeholder
 * - collapses intra-paragraph line wrapping (paragraph breaks are preserved)
 * - collapses runs of spaces and lowercases everything
 */
export function normalizeLicenseText(text: string): string {
  const unified = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/<https?:\/\/(?:www\.)?unlicense\.org\/?>/gi, URL_PLACEHOLDER)
    .replace(/https?:\/\/(?:www\.)?unlicense\.org\/?/gi, URL_PLACEHOLDER)
    .toLowerCase();

  return unified
    .split(/\n[ \t]*\n+/)
    .map((paragraph) =>
      paragraph
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join(' ')
        .replace(/[ \t]+/g, ' ')
        .trim(),
    )
    .filter((paragraph) => paragraph.length > 0)
    .join('\n\n');
}

/** Normalised canonical text, computed once. */
export const NORMALIZED_UNLICENSE_TEXT = normalizeLicenseText(UNLICENSE_TEXT);

/** Key phrases a complete Unlicense must contain (defence in depth). */
export const UNLICENSE_KEY_PHRASES: readonly string[] = [
  'free and unencumbered software released into the public domain',
  'anyone is free to copy, modify, publish, use, compile, sell, or distribute this software',
  'commercial or non-commercial',
  'dedicate any and all copyright interest in the software to the public domain',
  'the software is provided "as is"',
  'in no event shall the authors be liable',
];

export interface LicenseTextAnalysis {
  /** True when the complete canonical text is present after normalisation. */
  containsCanonical: boolean;
  /** True when the canonical text is present and no restrictive extra text surrounds it. */
  compliant: boolean;
  /** Text found before and after the canonical block (normalised, trimmed). */
  extraText: string;
  /** Missing key phrases, if any. */
  missingPhrases: string[];
  /**
   * Word-level similarity in the range 0..1. Only used to produce a helpful
   * diagnostic for near-miss texts; it never turns a near miss into a pass.
   */
  similarity: number;
  /** First word position at which the text diverges from the canonical text. */
  firstDifference?: {
    expected: string;
    actual: string;
    wordIndex: number;
  };
}

const RESTRICTIVE_PATTERNS: readonly RegExp[] = [
  /\bmay not\b/,
  /\bmust not\b/,
  /\bprohibit(?:ed|s|ion)?\b/,
  /\brestrict(?:ed|ion|s)?\b/,
  /\bnon-?commercial use only\b/,
  /\bwithout (?:the )?prior written permission\b/,
  /\bprovided that\b/,
  /\bcommercial use (?:is )?prohibited\b/,
];

/** Split normalised text into words for comparison. */
function words(text: string): string[] {
  return text.split(/\s+/).filter((word) => word.length > 0);
}

/**
 * Analyse a candidate license text against the canonical Unlicense.
 *
 * A text is compliant when it contains the complete canonical Unlicense and
 * any additional text around it is short (< 400 characters) and free of
 * restrictive language. This allows an attribution header or a short
 * "SPDX-License-Identifier" note without allowing extra conditions.
 */
export function analyzeLicenseText(candidate: string): LicenseTextAnalysis {
  const normalized = normalizeLicenseText(candidate);
  const canonical = NORMALIZED_UNLICENSE_TEXT;
  const position = normalized.indexOf(canonical);

  const missingPhrases = UNLICENSE_KEY_PHRASES.filter(
    (phrase) => !normalized.replace(/\s+/g, ' ').includes(phrase),
  );

  if (position === -1) {
    const actual = words(normalized);
    const expected = words(canonical);
    // Multiset intersection: a single missing/extra word shifts every
    // subsequent position, so positional comparison would understate how close
    // a near-miss text is. The score is only used for the diagnostic message.
    const remaining = new Map<string, number>();
    for (const word of actual) {
      remaining.set(word, (remaining.get(word) ?? 0) + 1);
    }
    let shared = 0;
    for (const word of expected) {
      const count = remaining.get(word) ?? 0;
      if (count > 0) {
        shared += 1;
        remaining.set(word, count - 1);
      }
    }
    let firstDifference: LicenseTextAnalysis['firstDifference'];
    const limit = Math.max(actual.length, expected.length);
    for (let index = 0; index < limit; index += 1) {
      if (actual[index] !== expected[index]) {
        firstDifference = {
          expected: expected[index] ?? '<end of text>',
          actual: actual[index] ?? '<end of text>',
          wordIndex: index,
        };
        break;
      }
    }
    return {
      containsCanonical: false,
      compliant: false,
      extraText: normalized.slice(0, 200),
      missingPhrases,
      similarity: expected.length === 0 ? 0 : shared / expected.length,
      ...(firstDifference === undefined ? {} : { firstDifference }),
    };
  }

  const before = normalized.slice(0, position).trim();
  const after = normalized.slice(position + canonical.length).trim();
  const extraText = [before, after].filter((part) => part.length > 0).join('\n\n');
  const extraIsShort = extraText.replace(/\s+/g, ' ').trim().length <= 400;

  const extraIsNonRestrictive = !RESTRICTIVE_PATTERNS.some((pattern) =>
    pattern.test(extraText),
  );

  return {
    containsCanonical: true,
    compliant: extraIsShort && extraIsNonRestrictive,
    extraText,
    missingPhrases,
    similarity: 1,
  };
}
