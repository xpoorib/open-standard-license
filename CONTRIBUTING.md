# Contributing to Open Standard License

Thanks for helping make public-domain JavaScript more trustworthy. This project has an unusually
strict bar — **everything advertised must work** — so the contribution process is shaped around that.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Quick start

```sh
git clone https://github.com/xpoorib/open-standard-license.git
cd open-standard-license
npm ci
npm run verify        # lint + typecheck + tests + build
npm run compliance    # the checker on this repository; must pass
```

Requires Node.js ≥ 22.12.

## What we accept

| Kind | Welcome | Notes |
| --- | --- | --- |
| Bug reports (wrong PASS/FAIL) | ✅ | Include a minimal reproduction repository or file tree |
| New rules | ✅ with discussion | Must map to one of OBS-001…004 or argue for a new requirement (major version) |
| Documentation fixes | ✅ | Typos, clarity, examples |
| Security hardening | ✅ | See [SECURITY.md](SECURITY.md) |
| New dependencies | ⚠️ rarely | Justify why the standard library or an existing dependency is insufficient |
| Features that require network/execution at check time | ❌ | Violates the security model |
| "Also check Python projects" | ❌ for 1.x | OBS-001 scopes the standard to JS/TS |

## Non-negotiable rules for contributions

1. **No placeholders.** The rule applies to this project too. Do not stub a function "for later".
   If something is unimplemented, either leave it out or make it fail with a real, documented error
   and describe the limitation in the PR.
2. **Every advertised feature is tested.** A new rule needs tests for: pass, fail, every finding
   code, and at least one false-positive guard.
3. **Both examples must behave.** `examples/compliant-project` passes; `examples/non-compliant-project`
   fails with the documented rule ids. `tests/integration.test.ts` asserts this.
4. **Documentation is part of the change.** The test suite fails if a rule is not documented in
   `docs/RULES.md` under `### <rule.id>`. If the report schema changes, update
   `schema/report.schema.json` and `docs/COMPLIANCE.md` together.
5. **No fabricated results.** Never claim a test, workflow or publication succeeded unless it did. CI
   output is the record.
6. **Security first.** No new `child_process`, `eval`, `new Function`, or network access in `src/`.
   Read files through `ProjectContext` / `readTextFileSafe`. Never follow symlinks out of the root.

## Adding a rule

1. Open an issue describing the failure mode the rule prevents and why an existing rule cannot cover
   it. Include a real-world example if possible.
2. Add the rule to `src/rules.ts` following the existing shape:
   - stable dotted `id`, human `title`, one-sentence `summary`;
   - `obs` (OBS-001…004), `category`, `severity`, `overridable`, `docsAnchor`;
   - `evaluate(context)` returns `RuleEvaluation` with a `status`, a `message`, and `findings` that
     point at exact files/lines and use stable `SCREAMING_SNAKE_CASE` codes.
3. Register it in the `RULES` array. Rule order is report order.
4. Add tests in `tests/rules.test.ts` and, if it needs a project shape, an integration fixture.
5. Document it in `docs/RULES.md` with a `### <rule.id>` heading, a table of finding codes, and
   pass/fail examples.
6. Update `docs/STANDARD.md` if the rule changes the requirement it enforces.
7. Add a `CHANGELOG.md` entry under `Unreleased`.

Rules that FAIL by default are rare: they must be unambiguous, low-false-positive, and directly tied
to a mandatory requirement. Otherwise make them advisory (WARNING) and overridable.

## Code style

- TypeScript strict mode with `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`; the build
  fails on any type error.
- ESM source; no default exports; explicit `.js` extensions in relative imports.
- Node.js built-ins only, plus the dependencies already present (`yaml`).
- Comments explain *why*, not *what*. Do not leave commented-out code.
- Error messages: lowercase, specific, and actionable (`Add "license": "Unlicense".`).

## Commit and PR guidelines

- **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`).
- One logical change per PR; keep documentation and its tests in the same PR.
- PR description: what changed, why, how it was verified (commands and their real output), and any
  limitation introduced.
- CI must pass: `tests.yml` (lint, typecheck, Node 22/24/26, build) and `compliance.yml`.

## Release process (maintainers)

1. Update `package.json#version`, `src/constants.ts#VERSION` and `STANDARD_VERSION` if the standard
   changed. The `version.test.ts` test fails if they diverge.
2. Move `CHANGELOG.md` entries from `Unreleased` into a new version heading.
3. `npm run verify && npm run compliance`.
4. Commit, tag `vX.Y.Z`, publish a GitHub Release. The release triggers `publish.yml`, which builds,
   verifies the tarball and publishes to npm using trusted publishing (or `NPM_TOKEN`).
5. Confirm the publication on npmjs.com and record it in `docs/COMPLIANCE.md#publication-status`.
   Do not state that a release is published before it is.

## Need help?

Open a discussion or an issue. Please be specific and kind; the project runs on volunteer time.
