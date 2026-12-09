# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| `1.x` | ✅ security fixes and rule corrections |
| `< 1.0` | ❌ never released |

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

- Preferred: GitHub → **Security** → **Report a vulnerability** on
  <https://github.com/xpoorib/open-standard-license/security/advisories/new>
- Alternative: contact the maintainer privately on GitHub (`@xpoorib`).

Include:

- affected version (`npx open-standard-license version`, or the `tool.version` in a report);
- the threat and its impact;
- a minimal reproduction — ideally a file tree or a repository URL;
- the environment (OS, Node.js version).

You will receive an acknowledgement within 7 days and a decision on severity and remediation
timeline within 14 days. Credit is given in the advisory unless you ask otherwise.

## Threat model

The checker inspects **untrusted repositories**. Its security promise is:

> Running the checker on a hostile repository must not execute code, read outside the target
> directory, exhaust memory/CPU unboundedly, or produce misleading PASS results.

### Guarantees implemented

| Threat | Control | Location |
| --- | --- | --- |
| Arbitrary code execution from the inspected project | no `child_process`, `eval`, `new Function`, no `import()`/`require()` of project files, no package-manager invocation | whole library; asserted by `tests/fsutil.test.ts` |
| Install-script execution | repository scripts are never run; CI recipes use `npm ci --ignore-scripts` before invoking the checker | workflows, docs |
| Path traversal (`../../etc/passwd`, absolute paths, NUL bytes) | `resolveInsideRoot` refuses any path outside the root, including at config-glob and export-target boundaries | `src/fsutil.ts` |
| Symlink escape | every component is `lstat`-ed and real paths are compared with the real root; links are skipped during scans and refused for reads | `src/fsutil.ts` |
| Memory exhaustion via huge files | 2 MiB read cap, explicit `SOURCE_TOO_LARGE` finding | `src/fsutil.ts` |
| Unbounded traversal | 25 000-file cap with explicit truncation, ignored directories, deterministic order | `src/fsutil.ts` |
| Malformed JSON crash | `parseJsonSafe` with a purpose-built offset finder; never throws | `src/fsutil.ts` |
| JSONC/comment parsing bugs | string-aware scanner, no `eval`; trailing-comma handling unit-tested | `src/jsonc.ts` |
| ReDoS | globs compile to linear patterns; no user-supplied regex; bounded input sizes | `src/fsutil.ts` |
| Secret disclosure in reports | findings reference file paths and never the matched credential; excerpts capped at 160 chars | `src/rules.ts` |
| Terminal escape injection in console output | excerpts are whitespace-collapsed and truncated; no raw control characters are re-emitted | `src/reporter.ts` |
| Malicious workflow YAML execution | workflows are only read as text and pattern-matched, never parsed into actions | `src/rules.ts` |
| Config disabling the standard | only advisory rules are overridable; locked-rule overrides are ignored and reported | `src/validator.ts` |
| Engine crash producing a false PASS | a throwing rule becomes a FAILed rule; reports are built only after all rules run | `src/validator.ts` |

### Non-goals

- The checker does not sandbox or analyse the runtime behaviour of inspected code. It does not run
  it at all.
- It cannot detect a deliberately deceptive implementation that contains no textual placeholder
  pattern (for example, a "compute" function that returns a plausible but wrong constant with no
  comment). Static analysis cannot prove intent; OSL's standard is explicit about this limitation.
- It does not verify git history, npm tarball contents, or the output of a CI run. Those require
  tooling outside this package.
- Denial of service against CI by pathological inputs is bounded (caps above) but not eliminated;
  treat reports from untrusted repositories with the same care as any other artefact.

## Supply chain

- Two runtime dependencies only: `yaml` (for future YAML-aware checks; currently used only where
  needed) — see `package.json`. Dev dependencies are pinned exactly.
- GitHub Actions are pinned to commit SHAs with version comments; Dependabot keeps them current.
- Publishing uses npm provenance / trusted publishing where available, so the published tarball is
  verifiably built by this repository's workflow.
- `npm ci --ignore-scripts` is used in CI before the checker runs.

## Secrets

Never commit tokens. `.gitignore` excludes `.env`, `.npmrc`, `*.pem` and keys, and the
`repository/ignore-and-secrets` rule reports (without printing) credential-looking files in inspected
projects. If you believe a secret of yours was exposed through a report, rotate it first, then report.
