# The Open Standard License (OSL) — Standard Specification v1.0

**Status:** Stable · **Standard version:** 1.0.0 · **Reference implementation:** `open-standard-license@1.x`

> **This document is not legal advice.** OSL is a technical compliance standard built on top of the
> Unlicense. It does not replace legal counsel, it does not create new legal rights or obligations,
> and it cannot guarantee that a public-domain dedication is enforceable in every jurisdiction. Read
> [Limitations](#9-limitations-and-non-goals) before adopting it.

---

## 1. What OSL is

The Open Standard License (OSL) is two things that are deliberately kept separate:

| Layer | What it is | Where it lives |
| --- | --- | --- |
| **Legal layer** | The [Unlicense](https://unlicense.org/), verbatim, as the project's only license | `LICENSE` file, `"license": "Unlicense"` in `package.json` |
| **Technical layer** | A machine-checkable quality and transparency standard for JavaScript/TypeScript projects | the `open-standard-license` checker and this document |

OSL **adds no license terms.** It is not a new license text to paste into a project. "OSL-compliant"
is a factual statement about a repository's metadata and code quality at a point in time — the same
kind of statement as "passes `tsc --strict`" or "has 100% branch coverage". It carries no legal
meaning and grants no additional rights.

A project adopts OSL by:

1. dedicating itself to the public domain under the Unlicense, and
2. satisfying the four mandatory requirements below, as verified by the reference checker.

## 2. Why it exists

The Unlicense is one of the most permissive licenses in existence: it dedicates software to the
public domain and grants everyone the freedom to use, modify, copy, distribute and sell it. That
freedom is real, but it says nothing about whether the software **works**. In practice, "public
domain" JavaScript packages are sometimes:

- skeletons with `throw new Error('not implemented')` behind a polished README;
- demos that print hardcoded values and call it a feature;
- unbuildable because the published `exports` point at files that were never produced;
- missing the license file entirely, so users cannot confirm their rights;
- "verified" only by a workflow that echoes `ok` and exits zero.

OSL exists to make a promise that is easy to verify: **free software that is also real software.**
It gives maintainers a concrete, automatable definition of "no placeholders", and gives users a
single command that checks the claim.

## 3. Relationship with the Unlicense

- **OSL is based on the Unlicense.** The complete Unlicense text is reproduced in
  [`LICENSE`](../LICENSE) and shipped in the package as `UNLICENSE_TEXT`.
- **No additional restrictions.** OSL never conditions the right to use, modify, copy, distribute or
  sell software on compliance with OSL. Compliance is an optional, self-imposed quality standard.
  A non-compliant fork of an OSL project remains fully free under the Unlicense — it simply may not
  claim to be OSL-compliant.
- **No trademark overreach.** "OSL-compliant" is a verifiable technical claim. There is no
  certification body, no fee, and no license to revoke.
- **The Unlicense is the entire legal license.** If this document and the Unlicense ever appear to
  conflict, the Unlicense governs the rights and this document is wrong and will be fixed.

See [`docs/FAQ.md`](FAQ.md#relationship-with-the-unlicense) for jurisdiction-specific caveats.

## 4. The four requirements

Each requirement is mandatory. Each is enforced by one or more rules (see
[`docs/RULES.md`](RULES.md)). Rules produce one of four statuses: **PASS**, **FAIL**, **WARNING**
or **NOT_APPLICABLE**; only FAIL blocks compliance.

### OBS-001 — JavaScript / TypeScript projects only

> The project is implemented in JavaScript or TypeScript, is distributed as a standards-compliant
> npm package when it is meant to be consumed as a package, and exposes a stable, typed API.

Concretely:

- the repository contains JavaScript and/or TypeScript *implementation* files (`.js`, `.mjs`,
  `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`) — declaration-only projects do not qualify;
- `package.json` is valid JSON with a valid npm `name` and semver `version`, and publishes a
  `description` and `"license": "Unlicense"`;
- a publishable package declares `exports`/`main`/`module` whose targets **exist**, and ships
  TypeScript declarations that **exist**;
- if TypeScript is used, `tsconfig.json` is valid JSONC with inputs and a usable module setting;
- dependencies are registry versions or HTTPS/secure git URLs — not local `file:` paths or insecure
  `http:` URLs;
- install-time lifecycle scripts (`preinstall`/`install`/`postinstall`) are flagged unless they are
  a recognised, justified case, because they execute on every consumer's machine.

### OBS-002 — No placeholders

> Advertised functionality is real. Unimplemented behaviour is refused explicitly and visibly, never
> silently faked, mocked or stubbed in shipped code.

The checker scans production sources (excluding tests, examples and documentation) for:

| Signal | Example | Status |
| --- | --- | --- |
| Not-implemented throw/rejection | `throw new Error('not implemented')` | **FAIL** |
| Empty exported function | `export function pay(): void {}` | **FAIL** |
| Placeholder return gated by a TODO | `// TODO: real calculation` + `return undefined;` | **FAIL** |
| Source file with no executable code | a `.ts` file containing only comments | **FAIL** |
| Mock-only module | a module exporting only `mock*`/`fake*` values | **WARNING** |
| Incomplete-work marker in tests/examples/docs | `// TODO: add more cases` | **WARNING** |

Deliberately **not** failures:

- the word "TODO" in prose (a roadmap, a design note, this document);
- a bare `// TODO` with no description (bookkeeping);
- a legitimate domain error (`throw new Error('Invalid number')`);
- a string literal that merely contains "not implemented";
- incomplete-work markers inside test files, examples and documentation.

The exact patterns and the reasons behind each are specified in
[`docs/RULES.md`](RULES.md#obs-002--no-placeholders).

### OBS-003 — Unlicense

> The project is dedicated to the public domain under the complete, unmodified Unlicense, and adds no
> terms that contradict it.

Concretely:

- a license file exists (`LICENSE`, `LICENSE.md`, `LICENSE.txt`, `UNLICENSE`, `UNLICENSE.txt` or
  `COPYING`);
- its content contains the **complete, verbatim** Unlicense. Two universally distributed variants
  are accepted: they differ only in the trailing URL (`https://unlicense.org` vs
  `http://unlicense.org/`) and line wrapping, both of which are normalised before comparison;
- no restrictive extra terms surround the canonical text (a short attribution or
  `SPDX-License-Identifier` header is fine);
- `package.json` declares `"license": "Unlicense"` (SPDX identifier);
- source files carry no conflicting `SPDX-License-Identifier` or "All rights reserved" header
  (**WARNING**, not FAIL).

The freedoms the Unlicense grants — use, modify, copy, distribute, sell, for any purpose,
commercial or not, in source or binary form — are preserved exactly. OSL never narrows them.

### OBS-004 — Automated compliance

> Compliance is verified automatically in CI, with machine-readable results and a failing exit code
> when a mandatory requirement is violated.

Concretely:

- a GitHub Actions workflow under `.github/workflows/` runs OSL (directly via
  `npx open-standard-license`, the reusable workflow, or `scripts/compliance.ts`);
- workflows use least-privilege `permissions:`, pin third-party actions to a commit SHA (or an
  unambiguous version-comment pin), never interpolate untrusted event data into `run:` shell
  commands, and never combine `pull_request_target` with a checkout of untrusted code;
- the checker emits a machine-readable JSON report (schema [`schema/report.schema.json`](../schema/report.schema.json))
  and returns non-zero on failure.

## 5. Compliance semantics

| Status | Meaning | Blocks OSL compliance? |
| --- | --- | --- |
| **PASS** | The rule's requirement is met. | No |
| **FAIL** | A mandatory requirement is violated. | **Yes** |
| **WARNING** | An advisory concern; the project can still be compliant. | No (unless `--strict`) |
| **NOT_APPLICABLE** | The rule does not apply to this project shape (e.g. npm packaging for a private app). | No |

A project is **OSL-compliant** when a run of the reference checker reports
`summary.status === "PASS"` (or `"WARNING"` with no FAIL). `--strict` optionally treats warnings as
failures for teams that want them gone.

Statuses must never be manufactured: the reference checker reports `NOT_APPLICABLE` rather than a
misleading PASS, and fails the rule itself if it crashes.

## 6. Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Every mandatory rule passed. |
| `1` | At least one mandatory rule failed. |
| `2` | Invalid usage, missing/unreadable project root, or invalid configuration. |
| `3` | Warnings were reported while `--strict` was set. |

## 7. Adopting OSL — checklist

```text
[ ] Replace LICENSE with the verbatim Unlicense (copy it from this repository or unlicense.org).
[ ] Set "license": "Unlicense" in package.json (SPDX identifier).
[ ] Make sure package.json has a valid name, semver version and description.
[ ] If you publish the package: correct "exports"/"main"/"module" and a "types" entry that exist after build.
[ ] If you use TypeScript: a valid tsconfig.json with "include"/"files" and a module setting.
[ ] Remove placeholder code, or make unimplemented paths throw a real, documented error
    (that is not a placeholder — it is honest refusal; see RULES.md for the distinction).
[ ] Add a workflow that runs the checker on pull requests (see WORKFLOWS.md).
[ ] Run `npx open-standard-license@^1 check --strict` and fix every FAIL.
```

Copy the ready-made workflows from [`examples/compliant-project/.github/workflows/`](../examples/compliant-project/.github/workflows/)
or the reusable workflow in [`docs/WORKFLOWS.md`](WORKFLOWS.md).

## 8. Versioning

OSL and the checker are versioned together with semantic versioning:

- **Patch** — documentation, messages, bug fixes that do not change a verdict.
- **Minor** — new rules, new configuration options, new report fields (additive).
- **Major** — a changed rule verdict for an unchanged repository, a removed rule id, or a breaking
  API change. Major versions ship a migration note in [`CHANGELOG.md`](../CHANGELOG.md).

The machine-readable report contains `schemaVersion`, `tool.version` and `tool.standardVersion`, so
consumers can pin behaviour precisely.

## 9. Limitations and non-goals

OSL is honest about what it cannot do:

1. **It is not legal advice.** Public-domain dedications are interpreted differently across
   jurisdictions (notably where moral rights are inalienable). The Unlicense itself addresses this
   in its "In jurisdictions that recognize copyright laws…" paragraph. Consult a lawyer for
   commercial matters.
2. **It cannot make a dedication enforceable everywhere.** OSL does not warrant that the Unlicense
   achieves public-domain status in your jurisdiction; it only requires that the text is present and
   unmodified.
3. **Static analysis is not proof.** Placeholder detection is heuristic. It is designed to catch the
   common dishonest patterns with a low false-positive rate, not to prove an arbitrary function is
   correct. A line of code can be wrong without being a placeholder.
4. **It does not execute your project.** For security, the checker never runs repository scripts,
   never installs the inspected project's dependencies, and never loads its code. It therefore
   cannot verify runtime behaviour, test coverage, or whether `dist/` matches `src/`.
5. **It only checks what it can see.** Generated, vendored or ignored files, git history and
   published tarballs are out of scope.
6. **CI is the source of truth for CI.** The checker validates the *shape* of workflows statically
   (existence, pinning, permissions, injection patterns). It cannot prove a workflow was executed or
   that a report was not fabricated.
7. **OSL is not a certification or trademark program.** There is no registry, audit or authority
   granting the label.

Non-goals: replacing SPDX/OSI tooling, enforcing code quality beyond the stated rules, or ranking
projects.

## 10. Governance and changes

The standard lives in this repository. Changes to the rules follow the process in
[`CONTRIBUTING.md`](../CONTRIBUTING.md): an issue describing the gap, a pull request with tests that
demonstrate the new behaviour against both compliant and non-compliant fixtures, and a changelog
entry. A rule cannot be added, removed or re-scoped without a corresponding documentation change in
[`docs/RULES.md`](RULES.md); the test suite fails if a rule is undocumented.

## See also

- [`docs/RULES.md`](RULES.md) — every rule, with examples and rationale
- [`docs/COMPLIANCE.md`](COMPLIANCE.md) — installing, running, report schema, CI integration
- [`docs/WORKFLOWS.md`](WORKFLOWS.md) — copy-paste GitHub Actions setups
- [`docs/FAQ.md`](FAQ.md) — common questions and objections
- [`docs/ADOPTION.md`](ADOPTION.md) — adopting OSL in an existing project
- [`SPEC.md`](../SPEC.md) — the normative one-page specification
