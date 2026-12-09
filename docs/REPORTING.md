# Reporting Compliance Violations and Security Issues

There are two different kinds of report. Read the right section.

## A. A project claims OSL compliance but does not comply

OSL has **no enforcement mechanism** and no authority to police anything. "OSL-compliant" is a claim,
not a certification, and the Unlicense grants every project the freedom to be non-compliant. Please
be proportionate.

### 1. Verify first

Reproduce the claim before reporting it — false accusations waste maintainers' time:

```sh
git clone https://github.com/OWNER/REPO --depth 1
cd REPO
npx -y open-standard-license@^1 check --strict --format json --output osl-report.json
```

Record the tool version (`npx -y open-standard-license@^1 version`), the rule ids that FAIL, and the
finding codes. A report is reproducible if someone else runs the same command against the same
commit.

### 2. Contact the project

Open an issue (or use their security/policy contact if the finding involves leaked secrets) with:

- the commit SHA you tested;
- the exact command and the tool version;
- the failing rule ids and finding codes, and the files they point at;
- a link to [`docs/RULES.md`](RULES.md) for the relevant rule.

Suggested wording:

> Running `npx open-standard-license@1.0.0 check` at commit `abc1234` reports
> `placeholder/production-code` FAIL with `PLACEHOLDER_NOT_IMPLEMENTED_ERROR` in
> `src/billing.ts:14`. The README documents billing as supported. Could you confirm whether this is
> intended to ship, or whether the README or the code should change?

Do **not** describe a finding as fraud, misrepresentation, or a legal violation. A placeholder is
usually an oversight.

### 3. If the secret case applies

If `repository/ignore-and-secrets` reports `SECRET_FILE_COMMITTED`, contact the maintainers privately
and do not paste the secret anywhere — including in the issue. If it is a live credential, they need
to rotate it, not just delete the file.

### 4. If the claim is in this repository

This repository's own `npm run compliance` must pass. Report inaccuracies in the standard by opening
an issue. False *tool output* (a wrong PASS or FAIL) is a bug — include a minimal reproduction.

## B. A vulnerability in this package (`open-standard-license`)

Please report privately, not in a public issue.

- Use GitHub's **Security → Report a vulnerability** tab on
  <https://github.com/xpoorib/open-standard-license/security/advisories/new>.
- Or email the maintainers listed in [`SECURITY.md`](../SECURITY.md).

Include the version, a description, the impact (for example a path-traversal read, a denial of
service on a hostile repository, a false PASS) and a reproduction repository if possible. See
[`SECURITY.md`](../SECURITY.md) for the scope, the threat model and what is explicitly out of scope
(the checker does not sandbox arbitrary code; it never executes project code in the first place).

### What counts as a vulnerability

- a path that escapes `--root` when reading a file;
- reading oversized or special files in a way that exhausts memory;
- a crafted repository that makes a mandatory rule report PASS when it should FAIL;
- a crafted `osl.config.json` that disables a locked rule;
- ReDoS in pattern matching;
- malicious content being copied into a report without sanitisation (for example terminal escape
  sequences in a findings excerpt).

### What is out of scope

- the checker "missing" a placeholder through semantics it cannot see statically (it is heuristic and
  documented as such);
- rules that fail on projects that are not GitHub-hosted (`ci/*` is GitHub-specific by design);
- disagreements about the standard's scope (use a normal issue).

## C. Code of conduct issues

See [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md).
