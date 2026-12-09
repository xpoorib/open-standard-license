/**
 * Configuration loading for the compliance engine.
 *
 * Discovery order (first match wins):
 * 1. explicit configuration passed to `checkProject` (used by the CLI)
 * 2. `osl.config.json` in the project root
 * 3. the `osl` field of `package.json`
 *
 * Unknown keys and invalid rule identifiers are reported back to the caller so
 * the CLI can fail with a useful message instead of silently ignoring typos.
 */

import { parseJsonSafe } from './fsutil.js';
import type { OslConfig } from './types.js';

export interface ConfigLoadResult {
  config: OslConfig;
  source: 'none' | 'osl.config.json' | 'package.json#osl' | 'explicit';
  errors: string[];
  warnings: string[];
}

const OVERRIDE_VALUES = new Set(['off', 'warn', 'fail']);

/** Validate and normalise a raw configuration object. */
export function validateConfig(
  raw: unknown,
  source: ConfigLoadResult['source'],
  knownRuleIds: readonly string[],
): { config: OslConfig; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const config: OslConfig = {};

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      config,
      errors: [`Configuration must be a JSON object (source: ${source}).`],
      warnings,
    };
  }

  const record = raw as Record<string, unknown>;
  const knownKeys = new Set(['$schema', 'include', 'exclude', 'rules']);
  for (const key of Object.keys(record)) {
    if (!knownKeys.has(key)) {
      warnings.push(`Unknown configuration key "${key}" ignored (source: ${source}).`);
    }
  }

  for (const key of ['include', 'exclude'] as const) {
    const value = record[key];
    if (value === undefined) {
      continue;
    }
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string')) {
      errors.push(`"${key}" must be an array of glob strings (source: ${source}).`);
      continue;
    }
    const patterns = value.filter((entry): entry is string => typeof entry === 'string');
    if (patterns.some((pattern) => pattern.length > 256)) {
      errors.push(`"${key}" contains a glob longer than 256 characters (source: ${source}).`);
      continue;
    }
    config[key] = patterns;
  }

  const rules = record['rules'];
  if (rules !== undefined) {
    if (rules === null || typeof rules !== 'object' || Array.isArray(rules)) {
      errors.push(`"rules" must be an object mapping rule ids to "off" | "warn" | "fail" (source: ${source}).`);
    } else {
      const overrides: Record<string, 'off' | 'warn' | 'fail'> = {};
      const known = new Set(knownRuleIds);
      for (const [ruleId, value] of Object.entries(rules as Record<string, unknown>)) {
        if (!known.has(ruleId)) {
          warnings.push(`Unknown rule id "${ruleId}" in "rules" ignored (source: ${source}).`);
          continue;
        }
        if (typeof value !== 'string' || !OVERRIDE_VALUES.has(value)) {
          errors.push(`Rule "${ruleId}" must be "off", "warn" or "fail" (source: ${source}).`);
          continue;
        }
        overrides[ruleId] = value as 'off' | 'warn' | 'fail';
      }
      config.rules = overrides;
    }
  }

  return { config, errors, warnings };
}

/**
 * Parse `osl.config.json` text. Returns validated configuration plus any
 * problems; never throws.
 */
export function parseConfigText(
  text: string,
  source: ConfigLoadResult['source'],
  knownRuleIds: readonly string[],
): { config: OslConfig; errors: string[]; warnings: string[] } {
  const parsed = parseJsonSafe(text);
  if (!parsed.ok) {
    return {
      config: {},
      errors: [
        `Invalid JSON in configuration (${source}): ${parsed.message}${
          parsed.line === undefined ? '' : ` at line ${parsed.line}, column ${parsed.column}`
        }`,
      ],
      warnings: [],
    };
  }
  return validateConfig(parsed.value, source, knownRuleIds);
}
