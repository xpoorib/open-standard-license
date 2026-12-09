# OSL Specification v1.0 (Normative)

**Open Standard License (OSL)** — a technical compliance standard for JavaScript/TypeScript projects
released into the public domain under the Unlicense.

- Standard version: **1.0.0**
- Reference implementation: `open-standard-license@1.x`
- Status: **stable**
- Related documents (non-normative): [`docs/STANDARD.md`](docs/STANDARD.md),
  [`docs/RULES.md`](docs/RULES.md), [`docs/COMPLIANCE.md`](docs/COMPLIANCE.md)

The key words **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, **MAY** are used as described in
RFC 2119. This document is not legal advice.

---

## 1. Legal basis

1. A project MUST be licensed under the Unlicense, reproduced verbatim, with no additional
   conditions.
2. A project MUST NOT impose terms that restrict, condition or contradict the Unlicense's grant to
   use, modify, copy, distribute and sell the software for any purpose, commercial or not.
3. Compliance with this specification MUST NOT be a condition of any licence granted by the project.

## 2. OBS-001 — JavaScript / TypeScript

A project MUST be implemented in JavaScript or TypeScript and, if distributed via npm, MUST be a
valid, installable, typed package.

- **2.1** The repository MUST contain at least one JavaScript or TypeScript implementation file
  (`.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`). Declaration-only projects do not
  satisfy this requirement.
- **2.2** `package.json` MUST exist, MUST be valid JSON, MUST declare a valid npm `name` and a
  semver `version`, and, for a publishable package, MUST declare `description` and
  `"license": "Unlicense"`.
- **2.3** A publishable package MUST declare an entry point whose targets exist in the published
  artefact, and MUST ship TypeScript declarations whose files exist.
- **2.4** If TypeScript sources are present, a valid `tsconfig.json` (JSONC) SHOULD declare inputs
  and a usable module setting.
- **2.5** Dependencies of a publishable package MUST NOT use local filesystem paths or non-HTTPS,
  non-git URLs.
- **2.6** Install-time lifecycle scripts SHOULD be absent unless justified; they MUST be visible as
  findings when present.

## 3. OBS-002 — No placeholders

A project MUST NOT ship unimplemented functionality that is presented as implemented.

- **3.1** Production sources MUST NOT throw or reject with a "not implemented" error in place of an
  implementation.
- **3.2** Exported functions and methods MUST NOT have empty bodies or return only `undefined`
  absent a deliberate, documented contract.
- **3.3** A placeholder return MUST NOT be gated by an incomplete-work comment.
- **3.4** A module MUST NOT export only hardcoded mock values as its implementation.
- **3.5** Source files with no executable code MUST NOT be shipped as implementation.
- **3.6** Unsupported functionality MUST fail explicitly (a named error or documented error code),
  not silently or with a demo result.
- **3.7** Incomplete-work markers in tests, examples and documentation SHOULD be surfaced as
  warnings but MUST NOT fail compliance on their own.

## 4. OBS-003 — Unlicense

A project MUST contain the complete, unmodified Unlicense and MUST NOT contradict it.

- **4.1** A license file MUST exist at the repository root (`LICENSE`, `LICENSE.md`,
  `LICENSE.txt`, `UNLICENSE`, `UNLICENSE.txt` or `COPYING`).
- **4.2** Its content MUST contain the complete canonical Unlicense. The two canonical
  distributions (differing only in the trailing URL and line wrapping) MUST be treated as
  equivalent.
- **4.3** Additional text surrounding the canonical block MUST be minimal and MUST NOT restrict the
  granted freedoms.
- **4.4** Where a `package.json` exists, it MUST declare `"license": "Unlicense"` (SPDX).
- **4.5** Source headers MUST NOT assert a conflicting licence or "All rights reserved"
  (advisory).

## 5. OBS-004 — Automated compliance

Compliance MUST be verified automatically, with machine-readable output and a failing exit code.

- **5.1** At least one GitHub Actions workflow MUST run an OSL-compliant verification.
- **5.2** Workflows MUST use least-privilege `permissions`.
- **5.3** Third-party actions MUST be pinned to an immutable commit SHA (optionally with a version
  comment) or an unambiguous version pin.
- **5.4** Workflows MUST NOT interpolate untrusted event data into shell commands and MUST NOT
  combine `pull_request_target` with a checkout of untrusted code.
- **5.5** The verification MUST produce a machine-readable report and MUST exit non-zero when a
  mandatory requirement fails.

## 6. Verification and statuses

6.1 Verification MUST evaluate each rule independently and report exactly one of: `PASS`, `FAIL`,
`WARNING`, `NOT_APPLICABLE`.

6.2 A project is compliant if and only if no rule reports `FAIL`.

6.3 A rule that cannot be evaluated MUST NOT report `PASS`. It MUST report `FAIL` (a verifier error)
or `NOT_APPLICABLE` with a stated reason.

6.4 A reference implementation MUST:
- never execute inspected project code;
- reject paths that escape the project root;
- bound file size and traversal;
- return exit code `1` when any mandatory rule fails, `0` otherwise, `2` for invalid invocation or
  configuration, and `3` when warnings are present under strict mode.

## 7. Versioning and change control

7.1 This specification is versioned with semantic versioning. Adding a rule is a minor release;
changing a verdict on an unchanged compliant repository, or removing a rule id, is a major release.

7.2 Every rule MUST be documented and MUST have machine-checkable tests covering pass, fail and
edge cases.

7.3 This document is normative for the standard; [`docs/RULES.md`](docs/RULES.md) is normative for
the reference implementation's rule identifiers and finding codes.

## 8. Conformance statement

A conforming project may state:

> This project complies with the Open Standard License (OSL) v1.0, verified with
> `open-standard-license@1.x`. The software is released into the public domain under the Unlicense;
> OSL compliance is a technical quality statement and adds no terms to the licence.

No other claim of certification is authorised. There is no certifying body.
