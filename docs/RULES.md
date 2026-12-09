# OSL Rules Reference

Every rule the checker runs. Rule ids and statuses are part of the public contract and change only
in a minor (additive) or major (breaking) release — see [`docs/COMPLIANCE.md`](COMPLIANCE.md#versioning).

Each rule belongs to one mandatory requirement ([`docs/STANDARD.md`](STANDARD.md#4-the-four-requirements)):

- **OBS-001** — JavaScript / TypeScript
- **OBS-002** — No placeholders
- **OBS-003** — Unlicense
- **OBS-004** — Automated compliance

**Severity** is `mandatory` (a FAIL blocks compliance) or `advisory` (findings are WARNINGs).
**Overridable** rules can be reconfigured with `"rules": { "<id>": "off" | "warn" | "fail" }`;
mandatory requirements that define OSL itself cannot be turned off.

---

## Summary table

| Rule id | OBS | Severity | Overridable | Default verdict on problems |
| --- | --- | --- | --- | --- |
| [`package/manifest-valid`](#package-manifest-valid) | OBS-001 | mandatory | no | FAIL |
| [`package/exports-and-types`](#package-exports-and-types) | OBS-001 | mandatory | no | FAIL |
| [`source/javascript-or-typescript`](#source-javascript-or-typescript) | OBS-001 | mandatory | no | FAIL (WARNING for config gaps) |
| [`package/dependency-hygiene`](#package-dependency-hygiene) | OBS-001 | mandatory | no | FAIL |
| [`placeholder/production-code`](#placeholder-production-code) | OBS-002 | mandatory | no | FAIL |
| [`placeholder/advisory-comments`](#placeholder-advisory-comments) | OBS-002 | advisory | no | WARNING |
| [`license/file-present`](#license-file-present) | OBS-003 | mandatory | no | FAIL |
| [`license/unlicense-text`](#license-unlicense-text) | OBS-003 | mandatory | no | FAIL |
| [`license/package-metadata`](#license-package-metadata) | OBS-003 | mandatory | no | FAIL |
| [`license/source-headers`](#license-source-headers) | OBS-003 | advisory | no | WARNING |
| [`repository/readme`](#repository-readme) | OBS-001 | advisory | **yes** | WARNING |
| [`repository/ignore-and-secrets`](#repository-ignore-and-secrets) | OBS-004 | advisory | **yes** | WARNING |
| [`ci/workflow-present`](#ci-workflow-present) | OBS-004 | mandatory | no | FAIL |
| [`ci/workflow-safety`](#ci-workflow-safety) | OBS-004 | mandatory | no | FAIL |

Advisory rules are overridable because they concern repository presentation rather than the
integrity of the standard. Every rule that enforces a mandatory requirement is locked, so a project
cannot define compliance down.

---

## OBS-001 — JavaScript / TypeScript

### package/manifest-valid

**Requires:** a parseable `package.json` with a valid npm `name`, a semver `version`, and — for a
publishable package — a `description` and `"license": "Unlicense"`.

| Finding code | Cause |
| --- | --- |
| `PACKAGE_MISSING` | no `package.json` in the root |
| `PACKAGE_INVALID_JSON` | JSON syntax error (line/column included) |
| `PACKAGE_NAME_INVALID` | missing/non-string/not a valid npm name (scoped names allowed) |
| `PACKAGE_VERSION_MISSING` / `PACKAGE_VERSION_INVALID` | absent or not semver |
| `PACKAGE_DESCRIPTION_MISSING` | publishable package without a description |
| `PACKAGE_LICENSE_FIELD` | publishable package whose `license` is not `"Unlicense"` |

A private project (`"private": true`) is exempt from the publishable-package checks, because it is
never distributed through npm. It is still checked for source quality — the project's own
repository is a workspace root and must pass with `private: true`.

```jsonc
// FAIL — invalid npm name
{ "name": "My Package!", "version": "1.0.0" }
// PASS
{ "name": "@scope/my-package", "version": "1.0.0", "description": "…", "license": "Unlicense" }
```

### package/exports-and-types

**Requires:** for a publishable package, an entry point (`exports`, `main` or `module`) whose
relative targets **exist**, and TypeScript declarations that **exist**.

| Finding code | Cause |
| --- | --- |
| `PACKAGE_EXPORTS_UNRESOLVED` | `exports` present but contains no `"./…"` target |
| `PACKAGE_ENTRYPOINT_MISSING` | no `exports`, `main` or `module` |
| `PACKAGE_EXPORT_TARGET_ESCAPES` | a target uses `../` to leave the package |
| `PACKAGE_EXPORT_TARGET_MISSING` | a target does not exist (usually: forgot to build) |
| `PACKAGE_TYPES_MISSING` | no `types`/`typings`/`types` condition, or the declared file is absent |

```jsonc
// FAIL — points at dist/ that was never built
{ "exports": { ".": { "import": "./dist/index.js" } } }
// PASS
{
  "types": "./dist/index.d.ts",
  "exports": { ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js", "require": "./dist/index.cjs" } }
}
```

**NOT_APPLICABLE** when the project is private or has no valid manifest: a CLI tool or website does
not publish an API surface.

### source/javascript-or-typescript

**Requires:** at least one JavaScript/TypeScript **implementation** file. Declaration-only projects
(`.d.ts` only) do not qualify: a type definition without an implementation is precisely the
"advertised feature that does not exist" OBS-002 forbids.

| Finding code | Cause |
| --- | --- |
| `SOURCE_MISSING` | no implementation sources at all |
| `TSCONFIG_INVALID` | `tsconfig.json` present but unparseable (WARNING when sources exist) |
| `TSCONFIG_NO_INPUTS` | neither `include` nor `files`, so TypeScript would not compile |
| `TSCONFIG_MODULE_UNSET` | no `module`/`moduleResolution`: ESM/CJS output ambiguous |
| `TSCONFIG_MISSING` | TypeScript sources but no `tsconfig.json` (WARNING) |

`tsconfig.json` is JSONC: comments, trailing commas and a BOM are accepted (TypeScript itself does).

### package/dependency-hygiene

**Requires:** for a publishable package, runtime dependency specifiers are portable and secure.

| Finding code | Cause |
| --- | --- |
| `DEPENDENCY_LOCAL_PATH` | `file:`, `link:`, `../`, `/abs`, `C:\…`, `~/…` — unresolvable for consumers |
| `DEPENDENCY_INSECURE` | `http:`, `ftp:` or bare `www.` URLs |
| `DEPENDENCY_SPEC_INVALID` | dependency value is not a string |
| `PACKAGE_INSTALL_SCRIPT` | `preinstall`/`install`/`postinstall` runs code on consumers' machines |

Allowed and **not** flagged: registry ranges (`^1.2.3`, `latest`), `npm:` aliases, `workspace:`
protocols, `https:` tarballs, and secure git transports (`git+https:`, `git+ssh:`, `ssh:`, `git:`,
`github:owner/repo`). Install scripts are still reported when they are not a recognised tooling
pattern (husky, lefthook, patch-package, node-gyp/prebuild) — the finding exists so reviewers see
arbitrary install-time execution, which is a supply-chain decision no static check can approve for
you.

---

## OBS-002 — No placeholders

Both rules exclude declaration files. Documentation, tests, examples and `scripts/` directories are
treated separately so that legitimate planning artefacts do not fail a project.

### placeholder/production-code

**Requires:** shipped implementation files contain no unimplemented functionality.

**Scanned:** `**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}` minus `.d.ts`, minus tests
(`tests/`, `*.test.*`, `*.spec.*`, `testdata/`, `fixtures/`), minus examples
(`examples/`, `samples/`, `demos/`, `scripts/`) and documentation directories.

| Finding code | Pattern | Why it fails |
| --- | --- | --- |
| `PLACEHOLDER_NOT_IMPLEMENTED_ERROR` | `throw new Error('not implemented')`, `Promise.reject(new Error('Not yet implemented'))`, `assert.fail('todo')` | the advertised feature has no implementation |
| `PLACEHOLDER_EMPTY_FUNCTION` | `export function f() {}`, `export const f = () => undefined` | a callable API exists but does nothing |
| `PLACEHOLDER_TODO_RETURN` | a TODO/FIXME comment immediately followed by `return undefined` | the placeholder is acknowledged and shipped anyway |
| `PLACEHOLDER_TODO_DIRECTIVE` | `// TODO: implement billing` on shipped code | an admitted gap in production code |
| `PLACEHOLDER_MOCK_ONLY_EXPORT` | `export const mockUser = …` with no behaviour in the module | a demo presented as an implementation |
| `SOURCE_EMPTY` | a source file with no executable code | an empty promise |
| `SOURCE_TOO_LARGE` | file exceeds the 2 MiB analysis limit | cannot be verified, so it is reported |

**What is deliberately *not* a placeholder:**

- `throw new Error('Invalid invoice number')` — a real error path with a real message;
- `throw new UnsupportedError()` for a documented, unsupported input — *honest refusal* is what
  OBS-002 asks for when something is unsupported ("fail explicitly when unsupported");
- the word TODO in prose, a bare `// TODO` with no description, or a marker in test/example/docs;
- an empty **interface** or type (`interface Props {}`) — no runtime behaviour is promised;
- an empty non-exported closure (`noop()` callbacks, event handlers, `catch {}`) — internal
  control-flow, not a public promise.

The scanner is comment- and string-aware (`//`, `/* */`, strings, template literals, regex
literals), so `const url = "https://x//y"` is not mistaken for a comment and a message containing
"not implemented" inside a data string is not mistaken for a throw.

```ts
// FAIL
export function computeTotal(items: Item[]): number {
  // TODO: implement
  return undefined as unknown as number;
}

// PASS — unsupported input fails loudly and honestly
export function computeTotal(items: Item[]): number {
  if (items.some((item) => item.price < 0)) {
    throw new RangeError('computeTotal: item prices must be non-negative');
  }
  return items.reduce((sum, item) => sum + item.price, 0);
}
```

### placeholder/advisory-comments

**Requires:** nothing mandatory. It surfaces `TODO`/`FIXME`/`XXX`/`HACK` markers in tests,
examples, scripts and documentation as WARNINGs so they are visible in review. A project may be
fully compliant with hundreds of these; they do not fail compliance.

| Finding code | Cause |
| --- | --- |
| `ADVISORY_MARKER` | a tracked incomplete-work note in a non-production file |
| `ADVISORY_MARKER_MENTION` | the marker appears quoted/inline-code as an example (e.g. this documentation) |

Both codes are WARNINGs only. They distinguish "we owe work here" from "we are talking about the
marker", so the report does not overstate what it found.

Rationale for the split: a roadmap item in a README ("TODO: support Node 20") is legitimate
planning, while the same marker on shipped code is a gap. Treating both identically would produce
misleading results, which OBS-002's spirit forbids.

---

## OBS-003 — Unlicense

### license/file-present

**Requires:** one of `LICENSE`, `LICENSE.md`, `LICENSE.txt`, `UNLICENSE`, `UNLICENSE.txt`,
`COPYING` in the repository root. Absence is `LICENSE_MISSING`.

### license/unlicense-text

**Requires:** the file contains the complete canonical Unlicense.

Comparison is normalisation-based, not byte-based:

- BOM and CRLF/CR line endings are normalised;
- `<https://unlicense.org>` and `<http://unlicense.org/>` are treated as equivalent (the two
  canonical distributions);
- intra-paragraph line wrapping and repeated spaces are ignored;
- everything is lower-cased.

A text is **compliant** when the whole canonical block is present **and** the text around it is
short (≤ 400 normalised characters) **and** free of restrictive language
(`may not`, `must not`, `prohibited`, `restricted`, `non-commercial use only`,
`without prior written permission`, `provided that`, `commercial use is prohibited`). This permits
an attribution line or `SPDX-License-Identifier: Unlicense`, rejects a "Unlicense + our own
conditions" hybrid, and rejects near-miss texts (for example one that silently drops
"commercial or non-commercial").

| Finding code | Cause |
| --- | --- |
| `LICENSE_NOT_UNLICENSE` | canonical block missing (a similarity diagnostic is printed) |
| `LICENSE_EXTRA_TERMS` | canonical block present but restrictive/substantial extra terms |
| `LICENSE_UNREADABLE` | read error or oversized file |

### license/package-metadata

**Requires:** when a `package.json` exists, `"license": "Unlicense"` (exact SPDX identifier).
The legacy object form (`{ "type": "Unlicense", "url": … }`) and every other identifier are
rejected: npm and Software Composition Analysis tools read this field, and a mismatch between
`LICENSE` and metadata is a real source of confusion.

| Finding code | Cause |
| --- | --- |
| `LICENSE_METADATA_MISSING` | no `license` field |
| `LICENSE_METADATA_MISMATCH` | a different identifier or the legacy object form |

**NOT_APPLICABLE** when there is no parseable manifest.

### license/source-headers

**Advisory.** Source files must not contradict the public-domain dedication.

| Finding code | Cause |
| --- | --- |
| `LICENSE_HEADER_CONFLICT` | `SPDX-License-Identifier: MIT` (or anything but `Unlicense`) |
| `LICENSE_HEADER_ALL_RIGHTS_RESERVED` | "All rights reserved" in a header |

Only the first 2 KiB of each file is inspected; tests and examples are skipped.

---

## Documentation and repository hygiene

### repository/readme

**Advisory, overridable.** A README (`README.md`, `.markdown`, `.rst`, `.txt`, or extensionless,
case-insensitive) must exist and mention usage/installation and a license.

| Finding code | Cause |
| --- | --- |
| `README_MISSING` | no README |
| `README_UNREADABLE` | read error |
| `README_NO_USAGE` | no installation/usage/getting-started section |
| `README_NO_LICENSE` | no license mention |

### repository/ignore-and-secrets

**Advisory, overridable.**

| Finding code | Cause |
| --- | --- |
| `GITIGNORE_MISSING` | no `.gitignore` |
| `GITIGNORE_NODE_MODULES` | `node_modules/` not ignored (and no tracked `dist/` exception) |
| `GITIGNORE_BUILD_OUTPUT` | a project with a `build` script neither ignores build output nor publishes a committed build via `files` |
| `SECRET_FILE_COMMITTED` | `.env`-like file (not `.env.example`), `*.pem`, `id_rsa`, or an `.npmrc` containing `_authToken` |

Credential-looking content is reported as a finding but **never printed**: the report shows the file
and finding code, not the secret. Nothing here is uploaded anywhere by the checker; CI uploads are
an explicit artefact upload configured by the project.

---

## OBS-004 — Automated compliance

### ci/workflow-present

**Requires:** at least one workflow in `.github/workflows/*.yml|yaml` that invokes OSL: it references
`osl`, `open-standard-license`, `scripts/compliance.ts`, or runs a `compliance` npm script.
Workflows that exist but only run tests are reported with `CI_WORKFLOW_NOT_COMPLIANCE`.

| Finding code | Cause |
| --- | --- |
| `CI_WORKFLOW_MISSING` | no workflow files |
| `CI_WORKFLOW_NOT_COMPLIANCE` | a workflow that does not run OSL (WARNING if another one does) |

### ci/workflow-safety

**Requires:** every workflow is hardened.

| Finding code | Cause |
| --- | --- |
| `CI_UNPINNED_ACTION` | `uses: actions/checkout@v4` with no SHA and no version comment; local `./` actions are exempt |
| `CI_PERMISSIONS_MISSING` | no top-level `permissions:` block |
| `CI_PERMISSIONS_WRITE_ALL` | `write-all` |
| `CI_SCRIPT_INJECTION` | untrusted data (`github.event.*`, `github.head_ref`, string `inputs.*`) interpolated into a `run:` command, including inside multi-line `run: \|` blocks |
| `CI_PULL_REQUEST_TARGET_CHECKOUT` | `pull_request_target` + `actions/checkout`, which exposes secrets to fork PRs |

A reference that is pinned to a SHA **together with** a `# vX.Y.Z` comment passes — that is exactly
the pattern OSL's own workflows use, and the comment is what Dependabot updates.

---

## Configuration

Configuration is read from `osl.config.json` (preferred) or the `osl` field of `package.json`:

```json
{
  "rules": {
    "repository/readme": "off",
    "repository/ignore-and-secrets": "warn"
  }
}
```

Semantics:

- `include` narrows **code** scans only. It never hides repository evidence (license, CI workflows,
  README, `.gitignore`, secrets), because doing so would make unrelated rules fail for reasons the
  user did not ask for. Excluding a directory from code analysis but still failing "no workflows
  found" would be a misleading result.
- `exclude` applies to every scan.
- `off` → the rule reports `NOT_APPLICABLE` (explicitly skipped, never silently);
- `warn` → a FAIL is downgraded to WARNING;
- `fail` → a WARNING is upgraded to FAIL.

Mandatory requirements that define OSL cannot be turned off: an override on a locked rule is
**ignored** and reported in `report.errors`, which makes the CLI exit non-zero rather than pretending
the configuration applied. Unknown keys and rule ids are reported as warnings; they never fail a run
silently.

---

## See also

- [`docs/STANDARD.md`](STANDARD.md) — specification and requirements
- [`docs/COMPLIANCE.md`](COMPLIANCE.md) — running the checker, report schema, exit codes
- [`docs/WORKFLOWS.md`](WORKFLOWS.md) — CI recipes
