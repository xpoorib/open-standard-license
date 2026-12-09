# Release Checklist

Everything that must be true before this repository becomes public, and before each npm release.
Items are deliberately explicit so that no step is silently skipped: a release that skips them is
not a release of this project.

## Status of this repository

| Item | State | Verified by |
| --- | --- | --- |
| Standard v1.0 written (`SPEC.md`, `docs/STANDARD.md`) | ✅ done | human review |
| Compliance engine, CLI, reporters | ✅ done | `npm test` |
| Package builds (ESM, CJS, `.d.ts`) | ✅ done | `npm run build`, `postinstall` verification |
| Test suite | ✅ done | `npm test` (count reported by the suite; do not trust a hardcoded number here) |
| Repository passes its own standard | ✅ done | `npm run compliance` |
| Example projects (compliant passes / non-compliant fails) | ✅ done | `tests/integration.test.ts` |
| Workflows authored and schema-validated | ✅ done | `@action-validator/cli`, `tests/workflows.test.ts` |
| Workflows executed on GitHub | ❌ **not yet** | first push to this repository |
| npm publication | ❌ **not yet** | `publish.yml` after a GitHub Release |
| GitHub Release | ❌ **not yet** | maintainer action |

## Before the first public release

- [ ] **Choose whether the code of conduct mailbox exists.** Either provision
      `conduct@open-standard-license.org` and remove the maintainer note in
      [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), or replace the address with the actual contact
      channel. An unmonitored address is a release blocker.
- [ ] Push this branch, let `tests.yml` and `compliance.yml` run green on GitHub, and link the runs
      in the release notes. Do not describe workflow results before they exist.
- [ ] Enable GitHub branch protection on `main`: required checks `tests.yml`, `compliance.yml`,
      linear history, no force pushes.
- [ ] Enable GitHub private vulnerability reporting (Security → Advisories) so `SECURITY.md` works.
- [ ] Confirm the repository license is detected as "Unlicense" by GitHub.
- [ ] Review `docs/COMPLIANCE.md#publication-status` and make sure it still says "not published".
- [ ] Tag `v1.0.0` and draft the GitHub Release (do **not** publish it yet).

## Publishing to npm (first time)

The package name `open-standard-license` was unregistered on npm as of 2026-12-09. Publication
requires an npm organisation/user with rights to the name.

1. **Bootstrap with a token** (trusted publishing cannot be configured before the package exists):
   - create a granular access token scoped to this package with *publish* permission;
   - store it as the `NPM_TOKEN` secret in the `npm` environment;
   - publish the GitHub Release, which triggers [`publish.yml`](.github/workflows/publish.yml).
2. **Switch to trusted publishing.**
   - npmjs.com → package → Settings → Trusted publishing → GitHub Actions:
     repository `xpoorib/open-standard-license`, workflow `publish.yml`, environment `npm`;
   - delete the `NPM_TOKEN` secret. Subsequent releases use OIDC and no stored secret.
3. **Verify the publication independently:**
   - `npm view open-standard-license version` matches the tag;
   - `npm view open-standard-license dist.integrity` matches the workflow artefact;
   - install it into a scratch project and run `npx osl check` (see
     [`docs/COMPLIANCE.md`](docs/COMPLIANCE.md#installation));
   - only then update `docs/COMPLIANCE.md#publication-status` and the README status block.

## Every subsequent release

- [ ] `package.json#version`, `src/constants.ts#VERSION` and `STANDARD_VERSION` agree
      (`tests/integration.test.ts` fails otherwise).
- [ ] `CHANGELOG.md` has a section for the version, and `Unreleased` is empty.
- [ ] `npm run verify` and `npm run compliance` pass locally on the release commit.
- [ ] The GitHub Release tag is `vX.Y.Z` and matches `package.json` (`publish.yml` refuses
      otherwise).
- [ ] After publishing, verify with `npm view` and update the documentation.

## Things that must never appear in a release claim

- "published" before `npm view` returns a version;
- workflow run links that do not exist;
- test counts other than the number the suite actually reports;
- a claim of legal review or enforceability guarantees.
