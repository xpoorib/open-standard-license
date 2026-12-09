/**
 * Core public types for the Open Standard License (OSL) compliance engine.
 *
 * These types describe the machine-readable contract of the tool. They are part
 * of the public API and follow semantic versioning (see docs/COMPLIANCE.md).
 */

/** Terminal status of a single rule, as required by the OSL standard (docs/RULES.md). */
export type RuleStatus = 'PASS' | 'FAIL' | 'WARNING' | 'NOT_APPLICABLE';

/** Identifier of one of the four mandatory OSL requirements (docs/STANDARD.md). */
export type ObsRequirementId = 'OBS-001' | 'OBS-002' | 'OBS-003' | 'OBS-004';

/** Coarse grouping used for human-readable reports and documentation. */
export type RuleCategory =
  | 'repository'
  | 'license'
  | 'package'
  | 'source'
  | 'placeholder'
  | 'documentation'
  | 'ci';

/**
 * Default severity of a rule:
 * - `mandatory`: a failure (or an unresolved warning promoted by configuration)
 *   blocks OSL compliance.
 * - `advisory`: the rule reports a problem as WARNING and never fails the
 *   project unless the user explicitly promotes it.
 */
export type RuleSeverity = 'mandatory' | 'advisory';

/** A single concrete problem located in a file (or in package metadata). */
export interface Finding {
  /** Path relative to the project root, using POSIX separators. */
  file: string;
  /** 1-based line number, when the finding is line-addressable. */
  line?: number;
  /** Machine-readable finding code, stable within a major release. */
  code: string;
  /** Human-readable explanation. */
  message: string;
  /** Short excerpt of the offending content, truncated to 160 characters. */
  excerpt?: string;
}

/** Result returned by a rule's `evaluate` function. */
export interface RuleEvaluation {
  status: RuleStatus;
  message: string;
  findings?: Finding[];
}

/** Static, serialisable description of a rule. */
export interface RuleDescriptor {
  /** Stable dotted identifier, e.g. `license/unlicense-text`. */
  id: string;
  title: string;
  /** One-sentence statement of what the rule requires. */
  summary: string;
  obs: ObsRequirementId;
  category: RuleCategory;
  severity: RuleSeverity;
  /** Whether a user may change the severity through OSL configuration. */
  overridable: boolean;
  /** Anchor of the rule's entry in docs/RULES.md (without the leading `#`). */
  docsAnchor: string;
}

/** Serialised result of one rule inside a compliance report. */
export interface RuleResult extends Omit<RuleDescriptor, 'summary'> {
  status: RuleStatus;
  message: string;
  findings: Finding[];
  durationMs: number;
}

/** Aggregate counts for a report. */
export interface ReportSummary {
  /** `FAIL` when at least one rule failed, otherwise `WARNING` when any rule warned, otherwise `PASS`. */
  status: 'PASS' | 'FAIL' | 'WARNING';
  pass: number;
  fail: number;
  warning: number;
  notApplicable: number;
  total: number;
  /** Exit code the CLI would return for this report (see docs/COMPLIANCE.md). */
  exitCode: number;
}

/** A fully resolved, serialisable compliance report. */
export interface ComplianceReport {
  schemaVersion: '1.0';
  tool: {
    name: 'open-standard-license';
    version: string;
    standardVersion: string;
  };
  generatedAt: string;
  root: string;
  strict: boolean;
  appliedConfig: AppliedConfig;
  summary: ReportSummary;
  rules: RuleResult[];
  /** Engine-level problems (for example an unreadable config file). */
  errors: string[];
}

/** Configuration actually applied during a run (useful for auditing). */
export interface AppliedConfig {
  /** Where configuration came from, if any. */
  source: 'none' | 'osl.config.json' | 'package.json#osl' | 'explicit';
  include: string[];
  exclude: string[];
  overrides: Record<string, 'off' | 'warn' | 'fail'>;
}

/** User-provided configuration, loaded from `osl.config.json` or `package.json#osl`. */
export interface OslConfig {
  $schema?: string;
  include?: string[];
  exclude?: string[];
  rules?: Record<string, 'off' | 'warn' | 'fail'>;
}

/** Options accepted by `checkProject`. */
export interface CheckOptions {
  /** Directory to inspect. Defaults to `process.cwd()`. */
  root?: string;
  /**
   * Treat warnings as failures. The CLI exposes this as `--strict`.
   * Defaults to `false`.
   */
  strict?: boolean;
  /** Explicit configuration, bypassing config file discovery. */
  config?: OslConfig;
  /** Override the clock (used by tests for deterministic reports). */
  now?: () => Date;
}

export type ReportFormat = 'text' | 'json' | 'markdown';

/** Parsed `package.json` subset used by rules. Values are intentionally loose. */
export interface PackageJson {
  name?: unknown;
  version?: unknown;
  description?: unknown;
  license?: unknown;
  private?: unknown;
  type?: unknown;
  main?: unknown;
  module?: unknown;
  types?: unknown;
  typings?: unknown;
  exports?: unknown;
  bin?: unknown;
  files?: unknown;
  engines?: unknown;
  scripts?: unknown;
  osl?: unknown;
  [key: string]: unknown;
}
