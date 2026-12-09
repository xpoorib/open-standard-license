# Adopting OSL in an existing project

A practical migration guide. Budget 30–60 minutes for a typical JavaScript/TypeScript library.

## 0. Decide what you are adopting

- **The Unlicense** — the legal license. If you currently use MIT/Apache-2.0/BSD, relicensing to the
  Unlicense is a real legal act: every copyright holder must agree. For a project with outside
  contributors, collect consent (an issue asking for a "+1" from each contributor with a commit in
  the history, or a CLA/relaxed permission they have already signed). **When in doubt, consult a
  lawyer.** OSL cannot do this for you.
- **The compliance standard** — the technical layer. It is optional and self-imposed; you can adopt
  it without changing your license, but then you are not an OSL project (OBS-003 requires the
  Unlicense).

This guide assumes both.

## 1. License and metadata

```sh
# Copy the verbatim Unlicense (do not retype it)
curl -fsSL https://raw.githubusercontent.com/xpoorib/open-standard-license/main/LICENSE -o LICENSE
```

Or copy [`LICENSE`](../LICENSE) from this repository. Then:

```jsonc
// package.json
{
  "license": "Unlicense",
  "description": "…",   // required for publishable packages
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "require": "./dist/index.cjs"
    }
  }
}
```

Checklist:

- [ ] `LICENSE` contains the complete Unlicense, with no extra conditions appended.
- [ ] `package.json#license` is exactly `"Unlicense"`.
- [ ] Any `LICENSE` headers in source files that say another license are removed or changed to
      `SPDX-License-Identifier: Unlicense`.
- [ ] `README` mentions the public-domain dedication.
- [ ] If you had a `NOTICE` file with attribution requirements, it is removed (the Unlicense has no
      attribution condition — keeping it as a courtesy is fine, but do not present it as required).

## 2. Remove placeholders

Run the checker to get a list:

```sh
npx -y open-standard-license@^1 check --format text
```

Typical fixes:

| Finding | Fix |
| --- | --- |
| `PLACEHOLDER_NOT_IMPLEMENTED_ERROR` | implement it; or remove the exported API; or throw a specific, documented error and document the limitation (honest refusal) |
| `PLACEHOLDER_EMPTY_FUNCTION` | implement it, or delete the export |
| `PLACEHOLDER_TODO_RETURN` | implement it, or remove the code path and the TODO |
| `PLACEHOLDER_TODO_DIRECTIVE` | either do the work, or move the note to an issue and delete the comment from shipped code |
| `PLACEHOLDER_MOCK_ONLY_EXPORT` | move mocks to tests/fixtures, or rename clearly and mark as an example |
| `SOURCE_EMPTY` | delete the file or add the implementation |

Honest refusal looks like this:

```ts
export class UnsupportedServiceError extends Error {
  public readonly code = 'UNSUPPORTED_SERVICE';
}

export function translate(text: string, provider: string): string {
  if (provider !== 'libre') {
    // Documented limitation, explicit failure — not a placeholder.
    throw new UnsupportedServiceError(`Provider "${provider}" is not supported; see README#providers.`);
  }
  return libreTranslate(text);
}
```

## 3. Make the package installable and typed

- Build before checking: `npm run build` must produce every file referenced by `exports`.
- Ship declarations (`"types"` + `"declaration": true`).
- If you use TypeScript, ensure `tsconfig.json` has `include`/`files` and `module`/`moduleResolution`.
- Dependencies: replace `file:../x` and `http://` specifiers with registry versions (use
  `workspace:` in a monorepo — the checker treats it as remote).
- Review lifecycle scripts: `postinstall` that runs arbitrary code on consumers is a finding.

## 4. Add configuration (optional)

```json
// osl.config.json
{
  "$schema": "https://raw.githubusercontent.com/xpoorib/open-standard-license/main/schema/oslrc.schema.json",
  "rules": {
    "repository/readme": "warn"
  }
}
```

Only `repository/readme` and `repository/ignore-and-secrets` can be changed. If you need to disable a
core rule, OSL is not the right fit — the rule is part of the definition.

## 5. Wire up CI

Add the workflow from [`docs/WORKFLOWS.md`](WORKFLOWS.md#2-full-job-json-report-artefact-upload-tests)
or call the reusable workflow. For libraries, build before checking so `exports` targets exist.

```yaml
      - run: npm ci --ignore-scripts
      - run: npm run build
      - run: npx -y open-standard-license@^1 check --strict --format json --output osl-report.json
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        if: always()
        with: { name: osl-report, path: osl-report.json }
```

Pin the checker to a major version (`@^1`) for stability, or to an exact version for reproducibility.

## 6. Announce compliance honestly

You may state:

> This project complies with the Open Standard License (OSL) v1.0, verified with
> `open-standard-license@1.0.0` on <commit/date>. The software is released into the public domain
> under the Unlicense; OSL compliance is a technical statement and adds no terms to the license.

Do not claim certification, endorsement or legal review. Include the commit and tool version so the
claim is reproducible.

## 7. For a monorepo

```sh
# Repository-level rules (license, CI, hygiene)
npx osl check

# Each publishable package
for pkg in packages/*; do npx osl check --root "$pkg" || exit 1; done
```

The root `package.json` should be `"private": true`; packaging rules then correctly return
`NOT_APPLICABLE` there.

## 8. Keeping it green

- Add the check to your pre-push hook or a local `npm run verify`.
- Enable Dependabot for action pins.
- When OSL adds a rule (minor release), review the changelog and run the new version explicitly
  (`npx -y open-standard-license@1.1.0 check`) before bumping `@^1` in CI.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `PACKAGE_EXPORT_TARGET_MISSING` in CI but not locally | CI did not build; add `npm run build` before the check |
| `PACKAGE_TYPES_MISSING` | `types` points to a file that is only produced by the build, or declarations are not enabled |
| `TSCONFIG_NO_INPUTS` | `tsconfig.json` relies on defaults; add `"include": ["src/**/*.ts"]` |
| `TSCONFIG_MODULE_UNSET` | add `"module": "NodeNext", "moduleResolution": "NodeNext"` |
| `LICENSE_NOT_UNLICENSE` | you reformatted the text; copy it verbatim instead |
| `LICENSE_EXTRA_TERMS` | you appended your own conditions; move optional expectations to `README`/`CONTRIBUTING` |
| `CI_UNPINNED_ACTION` | pin with a SHA and a `# vX.Y.Z` comment |
| `DEPENDENCY_LOCAL_PATH` | use a registry version or `workspace:` |
| A false positive | open an issue with the file and finding code; that is a bug |
