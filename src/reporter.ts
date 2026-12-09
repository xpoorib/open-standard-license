/**
 * Report renderers: human-readable text, GitHub-flavoured Markdown and the
 * machine-readable JSON report.
 *
 * Every renderer is a pure function of a `ComplianceReport`, which makes the
 * output deterministic and easy to snapshot-test.
 */

import { EXIT_CODES, STANDARD_NAME } from './constants.js';
import type {
  AppliedConfig,
  ComplianceReport,
  ReportFormat,
  ReportSummary,
  RuleResult,
  RuleStatus,
} from './types.js';

/** Compute the aggregate summary for a set of rule results. */
export function summarizeReport(rules: readonly RuleResult[], strict: boolean): ReportSummary {
  let pass = 0;
  let fail = 0;
  let warning = 0;
  let notApplicable = 0;
  for (const rule of rules) {
    switch (rule.status) {
      case 'PASS':
        pass += 1;
        break;
      case 'FAIL':
        fail += 1;
        break;
      case 'WARNING':
        warning += 1;
        break;
      case 'NOT_APPLICABLE':
        notApplicable += 1;
        break;
      default: {
        const exhaustive: never = rule.status;
        throw new Error(`Unhandled rule status: ${String(exhaustive)}`);
      }
    }
  }

  const status: ReportSummary['status'] = fail > 0 ? 'FAIL' : warning > 0 ? 'WARNING' : 'PASS';
  const exitCode =
    fail > 0 ? EXIT_CODES.FAIL : strict && warning > 0 ? EXIT_CODES.STRICT_WARNING : EXIT_CODES.PASS;

  return {
    status,
    pass,
    fail,
    warning,
    notApplicable,
    total: rules.length,
    exitCode,
  };
}

const STATUS_LABEL: Record<RuleStatus, string> = {
  PASS: 'PASS',
  FAIL: 'FAIL',
  WARNING: 'WARN',
  NOT_APPLICABLE: 'N/A ',
};

const ANSI = {
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  red: '\u001b[31m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  blue: '\u001b[34m',
  cyan: '\u001b[36m',
} as const;

function colorize(text: string, status: RuleStatus, enabled: boolean): string {
  if (!enabled) {
    return text;
  }
  const color =
    status === 'PASS'
      ? ANSI.green
      : status === 'FAIL'
        ? ANSI.red
        : status === 'WARNING'
          ? ANSI.yellow
          : ANSI.dim;
  return `${color}${text}${ANSI.reset}`;
}

export interface RenderOptions {
  /** Use ANSI colours (default: auto-detect). */
  color?: boolean;
}

function orderForReport(rules: readonly RuleResult[]): RuleResult[] {
  const rank = (status: RuleStatus): number =>
    status === 'FAIL' ? 0 : status === 'WARNING' ? 1 : status === 'PASS' ? 2 : 3;
  return [...rules].sort((left, right) => rank(left.status) - rank(right.status));
}

/** Render a compact, human-readable report suitable for a terminal. */
export function renderText(report: ComplianceReport, options: RenderOptions = {}): string {
  const color = options.color ?? false;
  const lines: string[] = [];
  const heading = `${STANDARD_NAME} compliance report`;
  lines.push(color ? `${ANSI.bold}${heading}${ANSI.reset}` : heading);
  lines.push(
    `tool ${report.tool.name}@${report.tool.version} · standard ${report.tool.standardVersion} · schema ${report.schemaVersion}`,
  );
  lines.push(`root ${report.root}`);
  lines.push(`generated ${report.generatedAt}${report.strict ? ' · strict mode' : ''}`);
  lines.push(`config ${describeAppliedConfig(report.appliedConfig)}`);
  lines.push('');

  for (const rule of orderForReport(report.rules)) {
    const label = colorize(STATUS_LABEL[rule.status], rule.status, color);
    lines.push(`[${label}] ${rule.id} — ${rule.title}`);
    lines.push(`        ${rule.message}`);
    for (const partial of rule.findings.slice(0, 5)) {
      const location = partial.line === undefined ? partial.file : `${partial.file}:${partial.line}`;
      lines.push(`        • ${location} [${partial.code}] ${partial.message}`);
      if (partial.excerpt !== undefined) {
        lines.push(`          ${partial.excerpt.replace(/\s+/g, ' ').trim().slice(0, 140)}`);
      }
    }
    if (rule.findings.length > 5) {
      lines.push(`        … ${rule.findings.length - 5} more finding(s) omitted from console output`);
    }
  }

  lines.push('');
  const summary = report.summary;
  lines.push(
    `Summary: ${summary.pass} passed · ${summary.fail} failed · ${summary.warning} warning(s) · ${summary.notApplicable} not applicable (${summary.total} rules)`,
  );
  lines.push(`Result: ${colorize(summary.status, summary.status === 'FAIL' ? 'FAIL' : summary.status === 'WARNING' ? 'WARNING' : 'PASS', color)}`);
  if (summary.status === 'WARNING' && summary.exitCode === EXIT_CODES.STRICT_WARNING) {
    lines.push('Strict mode: warnings are treated as failures (exit code 3).');
  }
  for (const error of report.errors) {
    lines.push(`Error: ${error}`);
  }
  return lines.join('\n');
}

function describeAppliedConfig(config: AppliedConfig): string {
  const parts: string[] = [config.source];
  if (config.include.length > 0) {
    parts.push(`include=[${config.include.join(', ')}]`);
  }
  if (config.exclude.length > 0) {
    parts.push(`exclude=[${config.exclude.join(', ')}]`);
  }
  const overrides = Object.entries(config.overrides);
  if (overrides.length > 0) {
    parts.push(`overrides=${overrides.map(([id, value]) => `${id}=${value}`).join(',')}`);
  }
  return parts.join(' ');
}

/** Escape a value for use inside a Markdown table cell. */
function markdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

/** Render a GFM report suitable for a PR comment or GitHub job summary. */
export function renderMarkdown(report: ComplianceReport): string {
  const lines: string[] = [];
  const icon = report.summary.status === 'PASS' ? '✅' : report.summary.status === 'WARNING' ? '⚠️' : '❌';
  lines.push(`# ${icon} ${STANDARD_NAME} compliance report`);
  lines.push('');
  lines.push(`> ${report.summary.pass} passed · ${report.summary.fail} failed · ${report.summary.warning} warning(s) · ${report.summary.notApplicable} not applicable`);
  lines.push('');
  lines.push('| Rule | OBS | Status | Result |');
  lines.push('| --- | --- | --- | --- |');
  for (const rule of orderForReport(report.rules)) {
    const status = rule.status === 'PASS' ? '✅ PASS' : rule.status === 'FAIL' ? '❌ FAIL' : rule.status === 'WARNING' ? '⚠️ WARNING' : '➖ N/A';
    lines.push(`| [\`${rule.id}\`](${rule.docsAnchor}) | ${rule.obs} | ${status} | ${markdownCell(rule.message)} |`);
  }
  const failing = report.rules.filter((rule) => rule.status === 'FAIL' || rule.status === 'WARNING');
  if (failing.length > 0) {
    lines.push('');
    lines.push('## Findings');
    for (const rule of failing) {
      if (rule.findings.length === 0) {
        continue;
      }
      lines.push('');
      lines.push(`### ${rule.status === 'FAIL' ? '❌' : '⚠️'} \`${rule.id}\``);
      for (const partial of rule.findings.slice(0, 20)) {
        const location = partial.line === undefined ? partial.file : `${partial.file}:${partial.line}`;
        lines.push(`- \`${location}\` (${partial.code}) ${markdownCell(partial.message)}`);
      }
      if (rule.findings.length > 20) {
        lines.push(`- … ${rule.findings.length - 20} more`);
      }
    }
  }
  if (report.errors.length > 0) {
    lines.push('');
    lines.push('## Errors');
    for (const error of report.errors) {
      lines.push(`- ${markdownCell(error)}`);
    }
  }
  lines.push('');
  lines.push(
    `<sub>Generated by ${report.tool.name}@${report.tool.version} on ${report.generatedAt}. This report verifies technical compliance with the OSL rules; it is not legal advice.</sub>`,
  );
  return lines.join('\n');
}

/** Render the canonical machine-readable JSON report. */
export function renderJson(report: ComplianceReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/**
 * Render a report in the requested format.
 * @throws Error when the format is unknown (never silently defaults).
 */
export function renderReport(report: ComplianceReport, format: ReportFormat, options: RenderOptions = {}): string {
  switch (format) {
    case 'text':
      return renderText(report, options);
    case 'json':
      return renderJson(report);
    case 'markdown':
      return renderMarkdown(report);
    default: {
      const exhaustive: never = format;
      throw new Error(`Unsupported report format: ${String(exhaustive)}`);
    }
  }
}

/** Compute the exit code for a report. */
export function exitCodeFor(report: ComplianceReport): number {
  return report.errors.length > 0 ? EXIT_CODES.USAGE : report.summary.exitCode;
}
