# Frequently Asked Questions

## What exactly is OSL?

Two layers: the **Unlicense** (the legal terms — the whole license) and a **technical compliance
standard** for JavaScript/TypeScript projects (OBS-001 … OBS-004, checked by a tool). "OSL-compliant"
is a verifiable statement about metadata and code quality, not a new license and not a legal status.

## Is OSL a license I paste into my project?

No. The license to paste is the Unlicense, which is reproduced verbatim in
[`LICENSE`](../LICENSE) and exported from the package as `UNLICENSE_TEXT`. OSL is the standard that
says what a *compliant* Unlicensed JS/TS project looks like. Adopting OSL means keeping the Unlicense
and satisfying the four OBS requirements.

## Relationship with the Unlicense

- **OSL adds no terms.** It never conditions use, modification, copying, distribution or sale on
  compliance. A non-compliant fork of an OSL project is still free software under the Unlicense.
- **No restrictions that contradict the Unlicense.** The checker rejects license files that append
  restrictive terms to the Unlicense (`license/unlicense-text` → `LICENSE_EXTRA_TERMS`).
- **The Unlicense governs.** If this documentation and the Unlicense appear to conflict, the
  Unlicense wins and the documentation is the bug.
- **Verbatim text.** The canonical text is reproduced from <https://unlicense.org/>, cross-checked
  against the SPDX license list and choosealicense.com. The only differences between the two
  canonical distributions are the trailing URL (`http(s)://unlicense.org/`) and line wrapping, and
  the checker normalises both.

## Does OSL guarantee the dedication is enforceable in my jurisdiction?

**No.** Public-domain dedications are interpreted differently around the world, and some
jurisdictions do not allow authors to waive all rights (notably certain moral rights). The Unlicense
addresses copyright-based jurisdictions explicitly; that is a legal question the Unlicense itself
speaks to, and OSL does not add or subtract from it. OSL can only verify that the complete text is
present and unmodified. **This is not legal advice.** For commercial or high-risk use, consult a
lawyer.

## Is OSL a certification or a trademark?

No. There is no registry, fee, auditor or certifying body. "OSL-compliant" is an empirical claim you
can reproduce by running the checker. Nobody can revoke it, and nobody certifies it.

## Why not just use the Unlicense and stop there?

Because "public domain" does not tell a user whether the code works. In practice, unlicensed or
loosely licensed JS packages are sometimes stubs, demos with hardcoded output, or unbuildable due to
broken `exports`. OSL turns "no placeholders, real functionality, verifiable in CI" into a concrete,
automatable definition. It is an option, not a requirement, and it never restricts your Unlicense
rights.

## Why JavaScript/TypeScript only (OBS-001)?

The npm ecosystem has specific, checkable conventions — `package.json`, `exports`, `types`,
`tsconfig.json` — that make automated compliance meaningful without ambiguous guesses. OSL 1.x is
scoped to JS/TS deliberately; a future major version could define adapters for other ecosystems, but
none is claimed today.

## How does the checker avoid false positives for "TODO"?

TODO/`FIXME` markers **never fail** a project by themselves. Only markers that (a) sit on shipped
production code, (b) are written as a directive (`TODO: implement billing`, not "see roadmap for
TODO tracking"), and (c) describe work, become a WARNING. Structural placeholders — a
`throw new Error('not implemented')`, an empty exported function, a TODO-gated `return undefined` —
are what actually FAIL. Tests, examples, scripts and documentation are exempt from the strict scan
and reported only as advisory. This is spelled out with examples in
[`docs/RULES.md`](RULES.md#obs-002--no-placeholders).

## Won't aggressive placeholder detection flag legitimate code?

The scanner is comment-, string- and template-aware and never uses a bare word match. A real error
(`throw new RangeError('price must be non-negative')`), an explicit unsupported path, an empty
interface, or an internal no-op callback do not match. If you find a false positive, that is a bug:
please open an issue with the snippet and the finding code (see [`CONTRIBUTING.md`](../CONTRIBUTING.md)).

## Is "fail explicitly when unsupported" a placeholder?

No — the opposite. OBS-002 *requires* explicit failure for unsupported functionality. What it forbids
is advertising a feature that silently returns nothing, returns a hardcoded demo value, or throws a
bare "not implemented". A documented error (a named error class, an error code, a message explaining
the limitation) is honest. The rule is tuned to ignore such errors; see the table in
[`docs/RULES.md`](RULES.md#placeholder-production-code).

## Can I disable a rule?

Only advisory rules: `repository/readme` and `repository/ignore-and-secrets`. Everything that defines
OSL is locked; attempts to change them are ignored and reported (the CLI then exits non-zero rather
than pretending the configuration applied). If you disagree with a locked rule, that is a standards
discussion — open an issue.

## Does the checker execute my code?

No. It only reads files. No `child_process`, no `eval`, no `new Function`, no `import()` of your
project, no `npm install`, no network. It does not follow symlinks out of the project and refuses
paths that escape the root. See [`SECURITY.md`](../SECURITY.md).

## Why do exports have to point to existing files?

A package whose `exports` reference `dist/index.js` that does not exist installs successfully and
then fails at runtime — a real, common "published but broken" failure. Requiring the targets to
exist means the check should run after `npm run build` (the supplied workflows do exactly that).

## I'm a private app / workspace root. Do npm packaging rules still apply?

No. If `package.json` has `"private": true` or is missing, `package/exports-and-types` and
`package/dependency-hygiene` are `NOT_APPLICABLE` instead of suspicious passes or failures. You are
still checked on source quality, licensing and CI.

## I'm a monorepo with several packages. How do I run it?

`osl check --root packages/foo` per publishable package, plus `osl check` at the workspace root for
repository-level rules. The root is typically `"private": true`, so packaging rules are correctly
`NOT_APPLICABLE` there. You can also configure `include`/`exclude` per run.

## Is the package published on npm?

**Not yet, as of 2026-12-09.** The name `open-standard-license` is unregistered (`registry.npmjs.org`
returns `404`), so publication is possible but has not happened. The package builds, packs and tests
locally, and [`publish.yml`](../.github/workflows/publish.yml) performs publication when a maintainer
publishes a GitHub Release (with npm trusted publishing or an `NPM_TOKEN` secret). Until then, install
from GitHub: `npm install --save-dev github:xpoorib/open-standard-license`.

## Does the checker need network access?

At check time, no. `npx` needs the network to download the package once; after that, or when installed
as a devDependency, the check itself is fully offline.

## What is the difference between FAIL and WARNING?

FAIL blocks compliance (exit code 1). WARNING does not, unless `--strict` is used (then exit code 3).
`NOT_APPLICABLE` means the rule does not apply to this project shape — never a disguised pass.

## How do I report a compliance violation in someone else's project?

See [`docs/REPORTING.md`](REPORTING.md). In short: verify it yourself by running the checker, be
specific (rule id, finding code, file), open a courteous issue, and do not claim to act for the
standard or threaten legal action — OSL has no enforcement mechanism and the Unlicense gives the
project wide freedom.

## How stable is the rule set?

Rule ids and semantics are versioned. Additive rules are minor releases; a verdict change on an
unchanged repository is a major release with migration notes. The JSON report includes
`tool.version`, `tool.standardVersion` and `schemaVersion` so you can pin behaviour.

## Can I use OSL for a project that is not on GitHub?

The Unlicense and the checker work anywhere. `ci/workflow-present` and `ci/workflow-safety`
specifically check GitHub Actions; on another platform those rules will FAIL because OBS-004 names
GitHub Actions. That is a deliberate scope decision for 1.x, not an accident.

## How can I contribute?

See [`CONTRIBUTING.md`](../CONTRIBUTING.md): issues first, tests for every rule change, no new
dependencies without justification, and the checker must pass on this repository itself.
