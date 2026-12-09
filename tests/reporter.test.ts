import { describe, expect, it } from 'vitest';

import { EXIT_CODES } from '../src/constants.js';
import {
  exitCodeFor,
  renderJson,
  renderMarkdown,
  renderReport,
  renderText,
  summarizeReport,
} from '../src/reporter.js';
import type { ComplianceReport, RuleResult, RuleStatus } from '../src/types.js';

function makeRule(overrides: Partial<RuleResult> & { status: RuleStatus; id: string }): RuleResult {
  return {
    title: `Title for ${overrides.id}`,
    obs: 'OBS-001',
    category: 'package',
    severity: 'mandatory',
    overridable: false,
    docsAnchor: 'anchor',
    message: 'message',
    findings: [],
    durationMs: 1,
    ...overrides,
  };
}

function makeReport(rules: RuleResult[]): ComplianceReport {
  return {
    schemaVersion: '1.0',
    tool: { name: 'open-standard-license', version: '1.0.0', standardVersion: '1.0.0' },
    generatedAt: '2026-01-01T00:00:00.000Z',
    root: '/tmp/project',
    strict: false,
    appliedConfig: { source: 'none', include: [], exclude: [], overrides: {} },
    summary: summarizeReport(rules, false),
    rules,
    errors: [],
  };
}

describe('summarizeReport', () => {
  it('counts each status and picks the worst aggregate', () => {
    const rules = [
      makeRule({ id: 'a', status: 'PASS' }),
      makeRule({ id: 'b', status: 'WARNING' }),
      makeRule({ id: 'c', status: 'NOT_APPLICABLE' }),
    ];
    const summary = summarizeReport(rules, false);
    expect(summary).toEqual({
      status: 'WARNING',
      pass: 1,
      fail: 0,
      warning: 1,
      notApplicable: 1,
      total: 3,
      exitCode: EXIT_CODES.PASS,
    });
  });

  it('fails when any rule fails, regardless of warnings', () => {
    const summary = summarizeReport(
      [makeRule({ id: 'a', status: 'FAIL' }), makeRule({ id: 'b', status: 'WARNING' })],
      true,
    );
    expect(summary.status).toBe('FAIL');
    expect(summary.exitCode).toBe(EXIT_CODES.FAIL);
  });

  it('returns exit code 3 for warnings under strict', () => {
    const summary = summarizeReport([makeRule({ id: 'a', status: 'WARNING' })], true);
    expect(summary.exitCode).toBe(EXIT_CODES.STRICT_WARNING);
  });

  it('returns PASS for all-not-applicable reports', () => {
    const summary = summarizeReport([makeRule({ id: 'a', status: 'NOT_APPLICABLE' })], false);
    expect(summary.status).toBe('PASS');
    expect(summary.exitCode).toBe(0);
  });
});

describe('renderText', () => {
  it('renders a readable report with findings', () => {
    const report = makeReport([
      makeRule({
        id: 'license/file-present',
        status: 'FAIL',
        message: 'No license file found.',
        findings: [{ file: 'LICENSE', code: 'LICENSE_MISSING', message: 'Add the Unlicense.' }],
      }),
    ]);
    const text = renderText(report);
    expect(text).toContain('compliance report');
    expect(text).toContain('[FAIL] license/file-present');
    expect(text).toContain('LICENSE [LICENSE_MISSING] Add the Unlicense.');
    expect(text).toContain('1 failed');
    expect(text).toContain('Result: FAIL');
  });

  it('adds ANSI colours only when requested', () => {
    const report = makeReport([makeRule({ id: 'a', status: 'PASS' })]);
    expect(renderText(report, { color: true })).toContain('\u001b[');
    expect(renderText(report, { color: false })).not.toContain('\u001b[');
  });

  it('explains strict-mode warnings', () => {
    const rules = [makeRule({ id: 'a', status: 'WARNING' })];
    const report = { ...makeReport(rules), strict: true, summary: summarizeReport(rules, true) };
    expect(renderText(report)).toContain('Strict mode');
  });
});

describe('renderMarkdown', () => {
  it('renders a table and escaping for pipes', () => {
    const report = makeReport([
      makeRule({ id: 'a', status: 'PASS', message: 'ok | fine' }),
      makeRule({ id: 'b', status: 'FAIL', message: 'broken' }),
    ]);
    const markdown = renderMarkdown(report);
    expect(markdown).toContain('| Rule | OBS | Status | Result |');
    expect(markdown).toContain('ok \\| fine');
    expect(markdown).toContain('❌ FAIL');
    expect(markdown).toContain('## Findings');
  });

  it('does not emit a findings section when everything passes', () => {
    const report = makeReport([makeRule({ id: 'a', status: 'PASS' })]);
    expect(renderMarkdown(report)).not.toContain('## Findings');
  });
});

describe('renderJson', () => {
  it('round-trips the report through JSON', () => {
    const report = makeReport([makeRule({ id: 'a', status: 'PASS' })]);
    const rendered = renderJson(report);
    expect(rendered.endsWith('\n')).toBe(true);
    expect(JSON.parse(rendered)).toEqual(report);
  });
});

describe('renderReport', () => {
  it('dispatches on format', () => {
    const report = makeReport([makeRule({ id: 'a', status: 'PASS' })]);
    expect(renderReport(report, 'json')).toBe(renderJson(report));
    expect(renderReport(report, 'markdown')).toBe(renderMarkdown(report));
    expect(renderReport(report, 'text')).toBe(renderText(report));
  });

  it('throws on an unsupported format instead of guessing', () => {
    const report = makeReport([]);
    expect(() => renderReport(report, 'xml' as never)).toThrow('Unsupported report format');
  });
});

describe('exitCodeFor', () => {
  it('maps engine errors to the usage exit code', () => {
    const report = { ...makeReport([makeRule({ id: 'a', status: 'PASS' })]), errors: ['bad config'] };
    expect(exitCodeFor(report)).toBe(EXIT_CODES.USAGE);
  });

  it('preserves the summary exit code otherwise', () => {
    expect(exitCodeFor(makeReport([makeRule({ id: 'a', status: 'FAIL' })]))).toBe(1);
  });
});
