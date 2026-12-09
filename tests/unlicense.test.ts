import { describe, expect, it } from 'vitest';

import {
  NORMALIZED_UNLICENSE_TEXT,
  UNLICENSE_KEY_PHRASES,
  UNLICENSE_TEXT,
  analyzeLicenseText,
  normalizeLicenseText,
} from '../src/unlicense.js';

const SPDX_VARIANT = `This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or distribute this software, either in source code form or as a compiled binary, for any purpose, commercial or non-commercial, and by any means.

In jurisdictions that recognize copyright laws, the author or authors of this software dedicate any and all copyright interest in the software to the public domain. We make this dedication for the benefit of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of relinquishment in perpetuity of all present and future rights to this software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <http://unlicense.org/>
`;

describe('canonical Unlicense text', () => {
  it('contains every required key phrase', () => {
    const normalized = NORMALIZED_UNLICENSE_TEXT;
    for (const phrase of UNLICENSE_KEY_PHRASES) {
      expect(normalized).toContain(phrase);
    }
  });

  it('grants the five freedoms exercised by OBS-003', () => {
    const normalized = NORMALIZED_UNLICENSE_TEXT;
    for (const verb of ['copy', 'modify', 'publish', 'use', 'compile', 'sell', 'distribute']) {
      expect(normalized).toContain(verb);
    }
    expect(normalized).toContain('either in source code form or as a compiled binary');
    expect(normalized).toContain('for any purpose, commercial or non-commercial');
    expect(normalized).toContain('without warranty of any kind');
  });

  it('normalises the choosealicense.com and SPDX variants to the same text', () => {
    expect(normalizeLicenseText(SPDX_VARIANT)).toBe(NORMALIZED_UNLICENSE_TEXT);
    expect(normalizeLicenseText(UNLICENSE_TEXT.replace(/\n/g, '\r\n'))).toBe(NORMALIZED_UNLICENSE_TEXT);
    expect(normalizeLicenseText(`\uFEFF${UNLICENSE_TEXT}`)).toBe(NORMALIZED_UNLICENSE_TEXT);
  });
});

describe('analyzeLicenseText', () => {
  it('accepts the canonical text', () => {
    const result = analyzeLicenseText(UNLICENSE_TEXT);
    expect(result.compliant).toBe(true);
    expect(result.containsCanonical).toBe(true);
    expect(result.missingPhrases).toEqual([]);
  });

  it('accepts a short attribution header above the text', () => {
    const result = analyzeLicenseText(`Copyright-free project. SPDX-License-Identifier: Unlicense\n\n${UNLICENSE_TEXT}`);
    expect(result.compliant).toBe(true);
  });

  it('rejects a missing license body with a useful similarity diagnostic', () => {
    const result = analyzeLicenseText('All rights reserved. This software may not be used without payment.');
    expect(result.compliant).toBe(false);
    expect(result.containsCanonical).toBe(false);
    expect(result.missingPhrases.length).toBeGreaterThan(0);
    expect(result.similarity).toBeLessThan(0.9);
    expect(result.firstDifference).toBeDefined();
  });

  it('reports a near-miss text as non-compliant rather than guessing', () => {
    const tampered = UNLICENSE_TEXT.replace('commercial or non-commercial', 'non-commercial');
    const result = analyzeLicenseText(tampered);
    expect(result.compliant).toBe(false);
    expect(result.containsCanonical).toBe(false);
    expect(result.similarity).toBeGreaterThan(0.9);
  });

  it('rejects restrictive terms added after the Unlicense', () => {
    const result = analyzeLicenseText(`${UNLICENSE_TEXT}\nYou may not use this software for commercial purposes.\n`);
    expect(result.containsCanonical).toBe(true);
    expect(result.compliant).toBe(false);
    expect(result.extraText).toContain('may not');
  });

  it('rejects substantial extra prose even without an obvious restriction keyword', () => {
    const result = analyzeLicenseText(`${UNLICENSE_TEXT}\n${'Additional terms. '.repeat(40)}`);
    expect(result.containsCanonical).toBe(true);
    expect(result.compliant).toBe(false);
  });

  it('treats an empty document as non-compliant', () => {
    const result = analyzeLicenseText('');
    expect(result.compliant).toBe(false);
    expect(result.similarity).toBe(0);
  });
});
