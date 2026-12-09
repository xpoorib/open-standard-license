/**
 * Open Standard License (OSL) — public API.
 *
 * ```ts
 * import { checkProject } from 'open-standard-license';
 *
 * const report = await checkProject({ root: '.', strict: true });
 * console.log(report.summary.status); // 'PASS' | 'WARNING' | 'FAIL'
 * ```
 *
 * The package is dual-published (ESM + CommonJS) and ships TypeScript
 * declarations. See docs/COMPLIANCE.md for the report schema and exit codes.
 */

export { VERSION, STANDARD_VERSION, STANDARD_NAME, PACKAGE_NAME } from './constants.js';

export {
  checkProject,
  checkRule,
  resolveConfig,
  applyOverride,
  describeProjectRootError,
  RULE_IDS,
} from './validator.js';

export { RULES, ruleDescriptors, findRule } from './rules.js';
export type { Rule } from './rules.js';

export {
  renderReport,
  renderText,
  renderJson,
  renderMarkdown,
  summarizeReport,
  exitCodeFor,
} from './reporter.js';

export { ProjectContext, ProjectRootError } from './context.js';

export {
  UNLICENSE_TEXT,
  UNLICENSE_SPDX_ID,
  UNLICENSE_KEY_PHRASES,
  normalizeLicenseText,
  analyzeLicenseText,
  NORMALIZED_UNLICENSE_TEXT,
} from './unlicense.js';
export type { LicenseTextAnalysis } from './unlicense.js';

export { EXIT_CODES, LICENSE_FILE_NAMES, README_FILE_NAMES, REQUIRED_SPDX_LICENSE } from './constants.js';

export {
  detectPlaceholders,
  extractComments,
  isDocumentationPath,
  isExamplePath,
  isJavaScriptOrTypeScript,
  isTestPath,
  meaningfulCodeLength,
  sourceLanguageOf,
} from './source-scan.js';
export type {
  CommentBlock,
  PlaceholderMatch,
  PlaceholderKind,
  ScannedSource,
  SourceLanguage,
} from './source-scan.js';

export { globToRegExp, resolveInsideRoot, UnsafePathError } from './fsutil.js';
export { stripJsonComments } from './jsonc.js';
export { validateConfig } from './config.js';

export type {
  AppliedConfig,
  CheckOptions,
  ComplianceReport,
  Finding,
  ObsRequirementId,
  OslConfig,
  PackageJson,
  ReportFormat,
  ReportSummary,
  RuleCategory,
  RuleDescriptor,
  RuleEvaluation,
  RuleResult,
  RuleSeverity,
  RuleStatus,
} from './types.js';
