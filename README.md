# Open Standard License (OSL)

**Free software that is also real software.**

OSL is an open compliance standard and a working verification engine for JavaScript and TypeScript
projects. It pairs the [Unlicense](https://unlicense.org/) — the entire legal license, with the full
freedom to use, modify, copy, distribute and sell — with four mandatory technical requirements that
are checked automatically in CI.

No placeholders. No fake features. No hidden terms. Just public-domain code you can verify.

```sh
npx -y open-standard-license@^1 check --strict
```

> **Status:** the standard (v1.0.0) and reference implementation are complete and tested. The npm
> package is **not published yet** (the name is unregistered as of 2026-12-09 — see
> [Publication status](#publication-status)). Until publication, install from GitHub:
> `npm install --save-dev github:xpoorib/open-standard-license`.
>
> **OSL is not legal advice.** It verifies that the Unlicense text is present and unmodified; it does
> not guarantee that a public-domain dedication is enforceable in every jurisdiction. See
> [Limitations](#limitations).

---

## What OSL guarantees

| Requirement | What it means | How it is checked |
| --- | --- | --- |
| **OBS-001** JavaScript / TypeScript | Real JS/TS implementation, valid npm package metadata, working `exports` and typed API | `package/*`, `source/*` rules |
| **OBS-002** No placeholders | No `throw new Error('not implemented')`, empty exported functions, mock-only modules or TODO-gated stubs in shipped code | `placeholder/*` rules (comment/string-aware scanner) |
| **OBS-003** Unlicense | The complete, unmodified Unlicense, `"license": "Unlicense"`, no added restrictions | `license/*` rules (normalised text comparison) |
| **OBS-004** Automated compliance | A hardened GitHub Actions workflow runs the check and fails the build | `ci/*` rules + generated reports |

Every rule returns one of four statuses: **PASS**, **FAIL**, **WARNING** or **NOT_APPLICABLE**. Only
FAIL blocks compliance. Words like "TODO" in documentation never fail a project on their own — the
line between planning notes and shipped stubs is drawn explicitly in [`docs/RULES.md`](docs/RULES.md).

## Try it

```sh
# Check the current project
npx -y open-standard-license@^1 check

# Machine-readable report and a Markdown job summary
npx -y open-standard-license@^1 check --strict --format json --output osl-report.json
npx -y open-standard-license@^1 check --format markdown >> "$GITHUB_STEP_SUMMARY"
```

```text
Open Standard License compliance report
tool open-standard-license@1.0.0 · standard 1.0.0 · schema 1.0
root /workspace/my-library
generated 2026-12-09T10:00:00.000Z · strict mode
config none

[PASS] package/manifest-valid — package.json is valid (my-library@1.4.2).
[PASS] package/exports-and-types — Exports (3) and type declarations resolve to existing files.
[PASS] source/javascript-or-typescript — Found 24 JavaScript/TypeScript source file(s) and a valid tsconfig.json.
[PASS] placeholder/production-code — No placeholder implementations detected across 24 production source file(s).
[FAIL] ci/workflow-present — Found 2 workflow(s), but none runs OSL compliance verification.
        • .github/workflows/test.yml [CI_WORKFLOW_NOT_COMPLIANCE] Workflow does not reference the OSL checker …
[PASS] license/unlicense-text — The license file contains the complete, unmodified Unlicense text.
…
Summary: 11 passed · 1 failed · 1 warning(s) · 1 not applicable (14 rules)
Result: FAIL
```

## Install

```sh
# As a dev dependency (recommended for repeatable CI)
npm install --save-dev open-standard-license@^1

# From source, until the package is published
git clone https://github.com/xpoorib/open-standard-license.git
cd open-standard-license
npm ci
npm run build && npm test
npm pack                        # produces open-standard-license-1.0.0.tgz
```

Requirements: Node.js ≥ 22.12. ESM and CommonJS are both supported; TypeScript declarations ship with
the package.

## Programmatic API

```ts
import { checkProject, exitCodeFor, renderReport } from 'open-standard-license';

const report = await checkProject({ root: '.', strict: true });

console.log(report.summary.status);          // 'PASS' | 'WARNING' | 'FAIL'
for (const rule of report.rules.filter((r) => r.status === 'FAIL')) {
  console.error(`${rule.id}: ${rule.message}`);
}
console.log(renderReport(report, 'markdown'));
process.exitCode = exitCodeFor(report);      // 0 | 1 | 2 | 3
```

CommonJS works too: `const { checkProject } = require('open-standard-license');`.

## GitHub Actions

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
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: npm ci --ignore-scripts && npm run build
      - run: npx osl check --strict --format json --output osl-report.json
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: always()
        with:
          name: osl-report
          path: osl-report.json
```

More recipes (job summaries, PR comments, the reusable workflow, monorepos, publishing) in
[`docs/WORKFLOWS.md`](docs/WORKFLOWS.md).

## Adopting OSL

1. Copy the verbatim Unlicense from [`LICENSE`](LICENSE) into your project as `LICENSE`.
2. Set `"license": "Unlicense"` in `package.json`.
3. Remove placeholder code, or make unsupported paths fail with a real, documented error.
4. Add a workflow that runs the checker (above).
5. Run `npx osl check --strict` and fix every FAIL.

Full checklist and the four requirements: [`docs/STANDARD.md`](docs/STANDARD.md). Normative one-page
specification: [`SPEC.md`](SPEC.md).

## Documentation

| Document | Contents |
| --- | --- |
| [`SPEC.md`](SPEC.md) | Normative, one-page specification |
| [`docs/STANDARD.md`](docs/STANDARD.md) | What OSL is, why it exists, requirements, limitations |
| [`docs/RULES.md`](docs/RULES.md) | Every rule with examples, finding codes and rationale |
| [`docs/COMPLIANCE.md`](docs/COMPLIANCE.md) | CLI, API, report schema, exit codes, config, security model |
| [`docs/WORKFLOWS.md`](docs/WORKFLOWS.md) | GitHub Actions recipes incl. publishing |
| [`docs/ADOPTION.md`](docs/ADOPTION.md) | Migrating an existing project |
| [`docs/FAQ.md`](docs/FAQ.md) | Questions and objections |
| [`docs/REPORTING.md`](docs/REPORTING.md) | Reporting violations and security issues |
| [`RELEASE.md`](RELEASE.md) | Release checklist and publication steps (including what is *not* yet done) |
| [`CHANGELOG.md`](CHANGELOG.md) | Version history and conventions |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) · [`SECURITY.md`](SECURITY.md) | Community and security |

## Legal vs. technical compliance

- **Legal:** the Unlicense. It is the whole license. It grants everyone the freedom to use, modify,
  copy, distribute and sell this software, commercially or not.
- **Technical:** the OBS requirements. They are an optional, self-imposed quality standard. They add
  no conditions to the Unlicense and cannot restrict anyone's rights.

OSL does not replace legal advice and does not guarantee enforceability of the public-domain
dedication in every jurisdiction. Read [`docs/STANDARD.md#9-limitations-and-non-goals`](docs/STANDARD.md#9-limitations-and-non-goals).

## Repository layout

```text
open-standard-license/
├── LICENSE                     # verbatim Unlicense (generated from src/unlicense.ts)
├── SPEC.md                     # normative one-page specification
├── README.md · CONTRIBUTING.md · CODE_OF_CONDUCT.md · SECURITY.md · CHANGELOG.md
├── package.json · tsconfig*.json · eslint.config.js · vitest.config.ts
├── .github/workflows/          # compliance.yml · tests.yml · publish.yml · reusable-compliance.yml
├── docs/                       # STANDARD · RULES · COMPLIANCE · WORKFLOWS · ADOPTION · FAQ · REPORTING
├── schema/                     # JSON Schema for reports and configuration
├── src/                        # TypeScript library, CLI and rules
│   ├── index.ts · cli.ts · validator.ts · rules.ts · reporter.ts
│   ├── context.ts · fsutil.ts · source-scan.ts · unlicense.ts · config.ts · jsonc.ts
├── scripts/compliance.ts       # this repository's own compliance run
├── tests/                      # unit, integration, negative, edge-case and CLI tests
└── examples/
    ├── compliant-project/      # minimal project that passes (verified by tests)
    └── non-compliant-project/  # deliberately broken project that fails (verified by tests)
```

## Testing and quality

```sh
npm run lint        # ESLint (typescript-eslint)
npm run typecheck   # tsc --noEmit over src, tests, scripts
npm test            # Vitest: unit, integration, negative, edge-case, CLI, schema
npm run build       # ESM + CJS + declarations, then postbuild metadata
npm run verify      # lint + typecheck + test + build
npm run compliance  # the checker applied to this repository
```

The suite includes both sample projects: `examples/compliant-project` must pass and
`examples/non-compliant-project` must fail with specific rule ids (asserted in
`tests/integration.test.ts`). Test results are reported in [the final summary of the build
session](#verification-status) and by CI.

## Security

The checker never executes project code, never installs dependencies of the inspected project, never
follows symlinks out of the root, and never touches the network. Hardening details:
[`docs/COMPLIANCE.md#security-model`](docs/COMPLIANCE.md#security-model). To report a vulnerability:
[`SECURITY.md`](SECURITY.md).

## Publication status

| Item | Status (2026-12-09) |
| --- | --- |
| Standard v1.0.0 | complete — [`SPEC.md`](SPEC.md), [`docs/STANDARD.md`](docs/STANDARD.md) |
| Package build (ESM + CJS + `.d.ts`) | verified locally with `npm run build` |
| Tests | verified locally with `npm test` |
| `npm pack` tarball | verified locally |
| **npm publication** | **not performed**; `registry.npmjs.org/open-standard-license` → `404 Not Found` |
| GitHub Actions workflows | committed; execution begins when this branch is pushed |
| GitHub Release | not created |

Publication requires an npm account with publish rights for the package name (trusted publishing or
an `NPM_TOKEN` secret) and a maintainer-created GitHub Release. The workflow for it is committed and
does nothing until then. **No claim of publication is made anywhere in this repository.**

## Limitations

- Not legal advice; does not guarantee enforceability of the Unlicense in every jurisdiction.
- Static analysis: placeholder detection catches common dishonest patterns, it does not prove
  correctness.
- GitHub-specific CI rules (OBS-004 names GitHub Actions).
- The checker sees the working tree only — not git history, npm tarballs, or runtime behaviour.
- "OSL-compliant" is self-asserted and reproducible; there is no certifying authority.

## Contributing

Issues and pull requests are welcome. Every rule change needs tests against both example projects and
a `docs/RULES.md` update (the test suite enforces the documentation). See
[`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## License

This project is released into the public domain under [the Unlicense](LICENSE). There is no
copyright holder and no conditions to comply with. The standard and the tool are provided "as is",
without warranty of any kind.
