/**
 * The compliance engine.
 *
 * `checkProject` loads configuration, runs every rule against a project, applies
 * user configuration (rule overrides, include/exclude pruning) and returns an
 * immutable, serialisable report. Rule failures are isolated: a rule that
 * throws is reported as a failed rule and the remaining rules still run, so a
 * single bug can never silently produce a "passing" project.
 */

import { PACKAGE_NAME, STANDARD_VERSION, VERSION } from './constants.js';
import { ProjectContext, ProjectRootError } from './context.js';
import { parseConfigText, validateConfig } from './config.js';
import { summarizeReport } from './reporter.js';
import { RULES, type Rule } from './rules.js';
import { pathExists, resolveInsideRoot } from './fsutil.js';
import type {
  AppliedConfig,
  CheckOptions,
  ComplianceReport,
  OslConfig,
  RuleResult,
  RuleStatus,
} from './types.js';

export interface ConfigResolution {
  config: OslConfig;
  source: AppliedConfig['source'];
  errors: string[];
  warnings: string[];
}

const CONFIG_FILE = 'osl.config.json';

/** Known rule ids (exposed for configuration validation and tests). */
export const RULE_IDS: readonly string[] = RULES.map((rule) => rule.id);

/**
 * Discover and validate configuration for a project root.
 * Explicit configuration (options.config) always wins and bypasses discovery.
 */
export async function resolveConfig(
  context: ProjectContext,
  explicit: OslConfig | undefined,
): Promise<ConfigResolution> {
  if (explicit !== undefined) {
    const validated = validateConfig(explicit, 'explicit', RULE_IDS);
    return { config: validated.config, source: 'explicit', errors: validated.errors, warnings: validated.warnings };
  }

  try {
    const absolute = resolveInsideRoot(context.root, CONFIG_FILE);
    if (await pathExists(absolute)) {
      const read = await context.readText(CONFIG_FILE);
      if (!read.ok) {
        return { config: {}, source: 'osl.config.json', errors: [read.message], warnings: [] };
      }
      const validated = parseConfigText(read.content, 'osl.config.json', RULE_IDS);
      return {
        config: validated.config,
        source: 'osl.config.json',
        errors: validated.errors,
        warnings: validated.warnings,
      };
    }
  } catch (error) {
    return {
      config: {},
      source: 'none',
      errors: [error instanceof Error ? error.message : String(error)],
      warnings: [],
    };
  }

  const manifestState = await context.packageJson();
  if (manifestState.status === 'valid' && manifestState.value.osl !== undefined) {
    const validated = validateConfig(manifestState.value.osl, 'package.json#osl', RULE_IDS);
    return {
      config: validated.config,
      source: 'package.json#osl',
      errors: validated.errors,
      warnings: validated.warnings,
    };
  }

  return { config: {}, source: 'none', errors: [], warnings: [] };
}

/**
 * Apply a configuration override to a rule result.
 *
 * - `off` turns any result into NOT_APPLICABLE (the rule is skipped).
 * - `warn` downgrades a FAIL to WARNING; it never upgrades a PASS.
 * - `fail` upgrades a WARNING to FAIL; it never changes a PASS.
 *
 * Overrides on non-overridable rules are ignored (and reported as an error by
 * `checkProject`) so a project cannot disable the mandatory OSL requirements.
 */
export function applyOverride(
  result: RuleResult,
  override: 'off' | 'warn' | 'fail' | undefined,
): RuleResult {
  if (override === undefined || !result.overridable) {
    return result;
  }
  if (override === 'off') {
    return {
      ...result,
      status: 'NOT_APPLICABLE',
      message: `Disabled by configuration; last observed result was ${result.status}. ${result.message}`,
      findings: [],
    };
  }
  if (override === 'warn' && result.status === 'FAIL') {
    return { ...result, status: 'WARNING', message: `Downgraded to warning by configuration. ${result.message}` };
  }
  if (override === 'fail' && result.status === 'WARNING') {
    return { ...result, status: 'FAIL', message: `Promoted to failure by configuration. ${result.message}` };
  }
  return result;
}

async function runRule(rule: Rule, context: ProjectContext, timeoutMs: number): Promise<RuleResult> {
  const started = performance.now();
  try {
    const evaluation = await withTimeout(rule.evaluate(context), timeoutMs, rule.id);
    const durationMs = Math.round(performance.now() - started);
    const findings = evaluation.findings ?? [];
    return {
      id: rule.id,
      title: rule.title,
      obs: rule.obs,
      category: rule.category,
      severity: rule.severity,
      overridable: rule.overridable,
      docsAnchor: rule.docsAnchor,
      status: evaluation.status,
      message: evaluation.message,
      findings,
      durationMs,
    };
  } catch (error) {
    const durationMs = Math.round(performance.now() - started);
    const message = error instanceof Error ? error.message : String(error);
    const status: RuleStatus = 'FAIL';
    return {
      id: rule.id,
      title: rule.title,
      obs: rule.obs,
      category: rule.category,
      severity: rule.severity,
      overridable: rule.overridable,
      docsAnchor: rule.docsAnchor,
      status,
      message: `Rule crashed while evaluating the project: ${message}`,
      findings: [],
      durationMs,
    };
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (timeoutMs <= 0) {
    return promise;
  }
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Rule "${label}" exceeded the ${timeoutMs}ms time limit.`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Doesn't mutate `rules`; returns a new array with non-overridable overrides
 * removed and a list of configuration errors to expose in the report.
 */
function validateOverrides(config: OslConfig): { overrides: AppliedConfig['overrides']; errors: string[] } {
  const overrides: AppliedConfig['overrides'] = {};
  const errors: string[] = [];
  for (const [ruleId, value] of Object.entries(config.rules ?? {})) {
    const rule = RULES.find((candidate) => candidate.id === ruleId);
    if (rule === undefined) {
      continue;
    }
    if (!rule.overridable && value !== 'fail') {
      errors.push(
        `Rule "${ruleId}" is a mandatory OSL requirement and cannot be set to "${value}". The override was ignored.`,
      );
      continue;
    }
    overrides[ruleId] = value;
  }
  return { overrides, errors };
}

/**
 * Run a full compliance check.
 *
 * @throws ProjectRootError when the root does not exist or is not a directory.
 * @throws Error when `options` is not an object.
 */
export async function checkProject(options: CheckOptions = {}): Promise<ComplianceReport> {
  if (options === null || typeof options !== 'object') {
    throw new TypeError('checkProject(options): options must be an object.');
  }
  const strict = options.strict === true;
  const root = options.root ?? process.cwd();
  const discoveryContext = new ProjectContext(root);
  await discoveryContext.assertUsable();

  const resolved = await resolveConfig(discoveryContext, options.config);
  // Configuration is discovered before rules run; the context the rules use
  // carries the include/exclude filters so they genuinely narrow every scan.
  const context = new ProjectContext(root, {
    include: resolved.config.include ?? [],
    exclude: resolved.config.exclude ?? [],
  });
  const { overrides, errors: overrideErrors } = validateOverrides(resolved.config);
  const errors = [...resolved.errors, ...overrideErrors, ...resolved.warnings];

  const ruleTimeoutMs = 30_000;
  const results: RuleResult[] = [];
  for (const rule of RULES) {
    const result = await runRule(rule, context, ruleTimeoutMs);
    results.push(applyOverride(result, overrides[rule.id]));
  }

  const summary = summarizeReport(results, strict);

  return {
    schemaVersion: '1.0',
    tool: {
      name: PACKAGE_NAME,
      version: VERSION,
      standardVersion: STANDARD_VERSION,
    },
    generatedAt: (options.now?.() ?? new Date()).toISOString(),
    root: context.root,
    strict,
    appliedConfig: {
      source: resolved.source,
      include: resolved.config.include ?? [],
      exclude: resolved.config.exclude ?? [],
      overrides,
    },
    summary,
    rules: results,
    errors,
  };
}

/** Wrap `ProjectRootError` into a user-facing message (used by the CLI/tests). */
export function describeProjectRootError(error: unknown): string | undefined {
  if (error instanceof ProjectRootError) {
    return error.message;
  }
  return undefined;
}

/** Re-run a single rule by id (used by CLI `--rule` and tests). */
export async function checkRule(ruleId: string, options: CheckOptions = {}): Promise<RuleResult> {
  const rule = RULES.find((candidate) => candidate.id === ruleId);
  if (rule === undefined) {
    throw new Error(`Unknown rule "${ruleId}". Available rules: ${RULE_IDS.join(', ')}`);
  }
  const context = new ProjectContext(options.root ?? process.cwd());
  await context.assertUsable();
  return runRule(rule, context, 30_000);
}
