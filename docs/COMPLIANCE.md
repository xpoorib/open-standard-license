# Compliance Verification Guide

How to install, run and automate the OSL checker, and how to read its output.

- **Package:** `open-standard-license` (not published at the time of writing — see
  [Publication status](#publication-status))
- **CLI:** `osl` (alias `open-standard-license`)
- **Engine:** Node.js ≥ 22.12, ESM + CommonJS, TypeScript declarations included
- **Rules:** see [`docs/RULES.md`](RULES.md)

## Installation

```sh
# One-off run, no install (recommended for CI and first checks)
npx -y open-standard-license@^1 check --strict

# Project-local installation
npm install --save-dev open-standard-license@^1

# Then
npx osl check --strict
```

> **Publication status.** At the time this document was written the package had **not** been
> published to the npm registry (`https://registry.npmjs.org/open-standard-license` returned
> `404 Not Found`). It is fully buildable and testable locally (`npm pack` in this repository), and
> the GitHub Actions [publish workflow](../.github/workflows/publish.yml) performs the publication
> once a maintainer creates a release. Until then, install from the repository:
>
> ```sh
> npm install --save-dev github:xpoorib/open-standard-license
> ```

## CLI

```text
osl <command> [options]

Commands
  check                 verify a repository (default)

Options for check
  --root <dir>          project root to inspect (default: current directory)
  --format <format>     text (default) | json | markdown
  --output <file>       write the report to a file ("-" for stdout)
  --strict              treat warnings as failures (exit code 3)
  --config <file>       use an explicit configuration file
  --no-color            disable ANSI colours
  --help, -h            show help
  --version, -V         print the tool version
```

Examples:

```sh
osl check                                   # human-readable report of .
osl check --strict                          # fail on warnings too
osl check --format json --output report.json
osl check --format markdown >> "$GITHUB_STEP_SUMMARY"
osl check --root ./packages/core            # monorepo package
osl check --config ./ci/osl.config.json     # explicit configuration
```

## Exit codes

| Code | Meaning | When |
| --- | --- | --- |
| `0` | Compliant | no FAIL (warnings allowed unless `--strict`) |
| `1` | Non-compliant | at least one mandatory rule FAIL |
| `2` | Cannot verify | bad usage, missing/unreadable root, invalid configuration |
| `3` | Warned under `--strict` | warnings present and `--strict` set |

Exit code `2` exists so a broken configuration can never look like a pass. A configuration error
while a real rule also fails returns `1` (the rule failure is definitive and more specific).

## Programmatic API

```ts
import { checkProject, renderReport, exitCodeFor } from 'open-standard-license';

const report = await checkProject({
  root: '.',
  strict: true,
  // Optional: bypass config-file discovery
  // config: { rules: { 'repository/readme': 'off' } },
});

console.log(report.summary.status);   // 'PASS' | 'WARNING' | 'FAIL'
console.log(report.summary.exitCode); // 0 | 1 | 3
process.exitCode = exitCodeFor(report);

// Render in any supported format
const json = renderReport(report, 'json');
const markdown = renderReport(report, 'markdown');
const text = renderReport(report, 'text', { color: false });
```

CommonJS:

```js
const { checkProject } = require('open-standard-license');
```

### API surface

| Export | Purpose |
| --- | --- |
| `checkProject(options)` | run every rule, return a `ComplianceReport` |
| `checkRule(id, options)` | run one rule (useful for focused diagnostics) |
| `renderReport(report, format, options)` | `text` / `json` / `markdown` |
| `renderText`, `renderJson`, `renderMarkdown` | direct renderers |
| `summarizeReport(rules, strict)` | aggregate counts + status + exit code |
| `exitCodeFor(report)` | report → process exit code |
| `RULES`, `RULE_IDS`, `ruleDescriptors()`, `findRule(id)` | rule catalogue |
| `UNLICENSE_TEXT`, `analyzeLicenseText(text)` | canonical text and licence analysis |
| `detectPlaceholders(source)`, `extractComments(source)` | source analysis primitives |
| `detectPlaceholders`, `isTestPath`, … | path classifiers |
| `globToRegExp`, `expandBraces`, `resolveInsideRoot` | safe path/glob utilities |
| `stripJsonComments`, `parseJsonSafe` | JSONC / safe JSON parsing |

Types: `ComplianceReport`, `RuleResult`, `Finding`, `RuleStatus`, `CheckOptions`, `OslConfig`, and
more — all exported from the package root and available in `dist/types/`.

`checkProject` **throws** `ProjectRootError` (code `missing` | `not_a_directory` | `unreadable`)
when the root itself is unusable; every other problem is reported inside the returned report. A rule
that throws internally is reported as a FAILed rule with the error message — never as a pass.

## Report format

The JSON report is stable, versioned (`schemaVersion: "1.0"`) and validated against
[`schema/report.schema.json`](../schema/report.schema.json) by the test suite.

```jsonc
{
  "schemaVersion": "1.0",
  "tool": { "name": "open-standard-license", "version": "1.0.0", "standardVersion": "1.0.0" },
  "generatedAt": "2026-01-01T00:00:00.000Z",
  "root": "/path/to/project",
  "strict": true,
  "appliedConfig": { "source": "none", "include": [], "exclude": [], "overrides": {} },
  "summary": { "status": "FAIL", "pass": 9, "fail": 2, "warning": 1, "notApplicable": 2, "total": 14, "exitCode": 1 },
  "rules": [
    {
      "id": "license/file-present",
      "title": "A license file is present",
      "obs": "OBS-003",
      "category": "license",
      "severity": "mandatory",
      "overridable": false,
      "docsAnchor": "license-file-present",
      "status": "FAIL",
      "message": "No license file found …",
      "findings": [
        { "file": "LICENSE", "code": "LICENSE_MISSING", "message": "Add the full Unlicense text …" }
      ],
      "durationMs": 3
    }
  ],
  "errors": []
}
```

Field notes:

- `findings[].excerpt` is truncated to 160 characters and whitespace-collapsed. Secret-looking
  content is never included.
- `rules[].docsAnchor` links to the rule's section in this repository's `docs/RULES.md`.
- `report.errors` contains configuration problems and warnings; a non-empty array with no FAIL makes
  the CLI exit `2`.
- `summary.exitCode` is the code the CLI returns **ignoring** `report.errors`; use `exitCodeFor()` to
  include them.

## Configuration

`osl.config.json` in the project root:

```json
{
  "$schema": "https://raw.githubusercontent.com/xpoorib/open-standard-license/main/schema/oslrc.schema.json",
  "include": ["src/**", "scripts/**"],
  "exclude": ["**/*.generated.ts"],
  "rules": {
    "repository/readme": "off",
    "repository/ignore-and-secrets": "fail"
  }
}
```

or the same object under `"osl"` in `package.json`. Explicit `--config` (CLI) or `config:` (API)
wins over discovery.

- **Overridable rules only:** `repository/readme`, `repository/ignore-and-secrets`. Attempts to
  change anything else are ignored and listed in `report.errors`.
- Build output (`dist/`, `build/`, `out/`) is skipped by source scans. The hygiene rule performs a
  separate walk that includes build output when it needs to know whether a build is committed.
- `include` narrows code scans only; repository-level evidence (license, CI, README) is always
  scanned. `exclude` applies everywhere.
- **Unknown ids/keys** are warnings; they never silently disappear.
- The schema [`schema/oslrc.schema.json`](../schema/oslrc.schema.json) documents every key.

## Security model

The checker **reads** files. It does not:

- execute project code, scripts, binaries or package lifecycle hooks;
- install the inspected project's dependencies;
- load the inspected project's modules (`import()`, `require`) or run a TypeScript compiler over it;
- follow symbolic links (links are reported and skipped);
- access the network;
- write to the inspected project (reports go where you point `--output`).

Hardening built in:

| Concern | Mitigation |
| --- | --- |
| Path traversal | every path is resolved and refused if it leaves the root (`resolveInsideRoot`) |
| Symlink escape | `checkSymlinks` inspects every component and compares real paths |
| Unbounded reads | 2 MiB per file, 25 000 files per scan, then explicit findings/truncation |
| Malformed JSON | `parseJsonSafe` returns diagnostics with line/column; never throws |
| Malformed YAML/JSONC | JSONC stripped by a string-aware scanner, never `eval` |
| Regex DoS | globs compile to linear patterns; no nested quantifiers from user input |
| Secrets in reports | findings reference file paths, never the matched secret |
| Arbitrary execution | there is no `child_process`, `eval` or `new Function` in the library |

See [`SECURITY.md`](../SECURITY.md) for the reporting process.

## CI integration

Minimal workflow (see [`docs/WORKFLOWS.md`](WORKFLOWS.md) for full recipes):

```yaml
name: OSL compliance
on: [push, pull_request]
permissions:
  contents: read
jobs:
  compliance:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - run: npx -y open-standard-license@^1 check --strict --format markdown >> "$GITHUB_STEP_SUMMARY"
```

## Monorepos

Run the check per package (`--root packages/foo`) for publishable packages. Running it at a workspace
root with `"private": true` checks repository-level requirements (licence, CI, placeholders) while
correctly returning `NOT_APPLICABLE` for npm packaging rules that only make sense per package.

## Versioning

- `package.json#version` follows semver; the report's `tool.version` matches it (enforced by a test).
- Rule ids are stable. Removing or renaming one is a major release.
- Adding a rule is a minor release.
- A patch release may fix false positives/negatives but cannot intentionally change a verdict on an
  unchanged repository; if it does, the changelog says so and a `--rule-filter` migration is offered.

## Publication status

| Item | Status |
| --- | --- |
| Package name available on npm | verified `404 Not Found` on 2026-12-09 |
| Build (`npm run build`) | verified locally — ESM, CJS, declarations |
| Test suite (`npm test`) | verified locally |
| npm publication | **not performed** — requires an npm token or trusted publishing configured by a maintainer (see [`docs/WORKFLOWS.md`](WORKFLOWS.md#publishing)) |
| GitHub Actions execution | workflows are committed and locally validated; first execution happens on push |

No claim in this repository should be read as "published" until the npm registry lists the package.
