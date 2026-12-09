/**
 * Compile-time constants for the OSL tool.
 *
 * `VERSION` must match `package.json#version`; `tests/version.test.ts` and the
 * repository's own compliance run enforce this, so the published package can
 * never report a stale version.
 */

export const PACKAGE_NAME = 'open-standard-license';

/** Version of the npm package (`package.json#version`). */
export const VERSION = '1.0.0';

/** Version of the OSL standard this tool implements. */
export const STANDARD_VERSION = '1.0.0';

/** SPDX license identifier required by OBS-003. */
export const REQUIRED_SPDX_LICENSE = 'Unlicense';

/** Human-readable name of the standard. */
export const STANDARD_NAME = 'Open Standard License';

/** Exit codes returned by the CLI (documented in docs/COMPLIANCE.md). */
export const EXIT_CODES = {
  /** Every mandatory rule passed (warnings allowed unless --strict). */
  PASS: 0,
  /** At least one mandatory rule failed. */
  FAIL: 1,
  /** Invalid usage, missing root, unreadable or invalid configuration. */
  USAGE: 2,
  /** `--strict` was set and at least one warning was reported. */
  STRICT_WARNING: 3,
} as const;

/** File names accepted as the project license file, in priority order. */
export const LICENSE_FILE_NAMES: readonly string[] = [
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'UNLICENSE',
  'UNLICENSE.txt',
  'COPYING',
];

/** File names accepted as the project readme, in priority order. */
export const README_FILE_NAMES: readonly string[] = [
  'README.md',
  'README.markdown',
  'README.rst',
  'README.txt',
  'README',
];

/** Marker strings that indicate a workflow runs OSL compliance. */
export const COMPLIANCE_WORKFLOW_MARKERS: readonly string[] = [
  'open-standard-license',
  'osl check',
  'reusable-compliance.yml',
  'npx osl',
];
