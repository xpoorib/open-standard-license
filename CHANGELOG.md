# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres
to [Semantic Versioning](https://semver.org/). The package version, the values of `VERSION` /
`STANDARD_VERSION` in `src/constants.ts`, and the git tag must always agree — `tests/version.test.ts`
enforces this.

## Versioning conventions

- **Patch**: documentation, wording, performance, and bug fixes that do not change a rule verdict on
  an unchanged repository.
- **Minor**: new rules, new configuration options, additive report fields. Existing reports remain
  valid; new rules may introduce new FAILs.
- **Major**: a verdict change for an unchanged repository, a removed/renamed rule id, a report schema
  change, or a Node.js support drop. Ships a migration section.

The `ComplianceReport` carries `schemaVersion`, `tool.version` and `tool.standardVersion` so
consumers can pin behaviour.

## [Unreleased]

_Nothing yet._

---

## [1.0.0] — 2026-12-09

First complete release of the standard and the reference implementation.

### Added

- **The OSL standard v1.0** — [`SPEC.md`](SPEC.md) (normative) and
  [`docs/STANDARD.md`](docs/STANDARD.md) (rationale), defining OBS-001 (JavaScript/TypeScript),
  OBS-002 (no placeholders), OBS-003 (Unlicense) and OBS-004 (automated compliance).
- **Compliance engine** (`checkProject`) with 14 independent rules:
  `package/manifest-valid`, `package/exports-and-types`, `source/javascript-or-typescript`,
  `package/dependency-hygiene`, `placeholder/production-code`, `placeholder/advisory-comments`,
  `license/file-present`, `license/unlicense-text`, `license/package-metadata`,
  `license/source-headers`, `repository/readme`, `repository/ignore-and-secrets`,
  `ci/workflow-present`, `ci/workflow-safety`.
- **CLI** (`osl`) with `check`, `help`, `version`; `--root`, `--format text|json|markdown`,
  `--output`, `--strict`, `--config`, `--no-color`; stable exit codes 0/1/2/3.
- **Human, Markdown and JSON reporters**, with a versioned JSON schema
  ([`schema/report.schema.json`](schema/report.schema.json)) and config schema
  ([`schema/oslrc.schema.json`](schema/oslrc.schema.json)).
- **Canonical Unlicense module** with normalisation that treats the SPDX and choosealicense.com
  variants as equivalent, and rejects near-miss or restrictive texts.
- **Comment/string/template/regex-aware source scanner** for honest placeholder detection
  (`extractComments`, `detectPlaceholders`).
- **Safe filesystem layer**: root-confined path resolution, symlink escape detection, size and file
  caps, JSON/JSONC parsing that never throws, linear-time glob matching with brace expansion.
- **Configuration** via `osl.config.json` or `package.json#osl`, with locked mandatory rules,
  `off`/`warn`/`fail` overrides for advisory rules, and explicit reporting of ignored overrides.
- **Dual ESM/CJS package with TypeScript declarations**, `exports` map, `bin` entries, and postbuild
  type markers (`dist/esm/package.json`, `dist/cjs/package.json`).
- **GitHub Actions**: `compliance.yml` (strict check + JSON artefact + job summary),
  `tests.yml` (lint, typecheck, Node 22/24/26, coverage, build, pack verification),
  `publish.yml` (Release-triggered, provenance, trusted publishing or `NPM_TOKEN`),
  `reusable-compliance.yml` (called by other repositories), plus Dependabot and issue templates.
- **Examples**: `examples/compliant-project` (must pass) and `examples/non-compliant-project`
  (deliberately fails; asserted by integration tests).
- **Tests**: unit, integration, negative, edge-case and CLI suites covering all rules and both
  example projects, plus JSON schema validation of reports and configuration.
- **Documentation**: STANDARD, RULES, COMPLIANCE, WORKFLOWS, ADOPTION, FAQ, REPORTING,
  CONTRIBUTING, CODE_OF_CONDUCT, SECURITY.

### Known limitations

- npm publication has **not** happened; the package name is unregistered. See
  [`docs/COMPLIANCE.md#publication-status`](docs/COMPLIANCE.md#publication-status).
- Placeholder detection is heuristic by design (documented in
  [`docs/STANDARD.md#9-limitations-and-non-goals`](docs/STANDARD.md#9-limitations-and-non-goals)).
- CI rules target GitHub Actions only.
- The code of conduct contact email must be configured before public release.

[Unreleased]: https://github.com/xpoorib/open-standard-license/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/xpoorib/open-standard-license/releases/tag/v1.0.0
