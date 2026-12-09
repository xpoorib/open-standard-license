# GitHub Actions Recipes

Copy-paste workflows for running OSL compliance in CI. Every snippet here is hardened: pinned
actions (SHA + version comment), least-privilege `permissions:`, no shell interpolation of untrusted
event data, and no credentials in files.

The reusable workflow shipped by this repository is
[`.github/workflows/reusable-compliance.yml`](../.github/workflows/reusable-compliance.yml). All
workflows in this repository pass the checker's own `ci/workflow-safety` rule.

## Why pinning matters and how it looks here

```yaml
# ❌ mutable tag: the action's maintainer (or an attacker) can move it
- uses: actions/checkout@v7

# ✅ commit SHA, with the version in a comment so Dependabot can update it
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

The checker accepts either a 40-character SHA or a SHA-with-version-comment; a floating tag is a
`CI_UNPINNED_ACTION` failure. Enable Dependabot (`.github/dependabot.yml` is included in this
repository) so pins stay current automatically.

## 1. Minimal compliance job

```yaml
name: OSL compliance
on:
  push:
    branches: [main]
  pull_request:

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
      # No `npm ci` needed: npx fetches the checker into a temporary cache.
      - name: OSL compliance
        run: npx -y open-standard-license@^1 check --strict --format markdown >> "$GITHUB_STEP_SUMMARY"
```

Notes:

- Installing with `npx -y open-standard-license@^1` avoids running the inspected project's install
  scripts. If you prefer a pinned devDependency, use `npm ci --ignore-scripts` before `npx osl`.
- Redirecting the Markdown report to `$GITHUB_STEP_SUMMARY` produces a rich job summary with no
  extra permissions.

## 2. Full job: JSON report, artefact upload, tests

```yaml
name: Compliance

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: compliance-${{ github.ref }}
  cancel-in-progress: true

jobs:
  compliance:
    name: OSL compliance (Node ${{ matrix.node }})
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        node: [22, 24, 26]
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: ${{ matrix.node }}
      - name: Build (so exports/types resolve)
        run: |
          npm ci --ignore-scripts
          npm run build
      - name: OSL compliance (JSON)
        run: npx osl check --strict --format json --output osl-report.json
      - name: OSL compliance (job summary)
        if: always()
        run: npx osl check --format markdown >> "$GITHUB_STEP_SUMMARY" || true
      - name: Upload compliance report
        if: always()
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: osl-report-node${{ matrix.node }}
          path: osl-report.json
          if-no-files-found: error
          retention-days: 30
```

The build step matters for libraries: `package/exports-and-types` checks that declared targets exist,
so build before checking. This is intentional — a package whose `exports` point at unbuilt files is
exactly the "published but broken" failure OSL targets.

## 3. Reusable workflow (recommended for organisations)

Call the workflow shipped in this repository:

```yaml
name: Compliance
on: [push, pull_request]

permissions:
  contents: read

jobs:
  osl:
    uses: xpoorib/open-standard-license/.github/workflows/reusable-compliance.yml@main
    with:
      node-version: '24'
      strict: true
      build-command: 'npm run build'
```

Pin `@main` to a tag (`@v1`) or a commit SHA in production. Inputs and outputs are documented at the
top of [`reusable-compliance.yml`](../.github/workflows/reusable-compliance.yml).

> Cross-repository `uses:` requires the OSL repository to be public. Until it is published, copy the
> workflow into your own repository instead.

## 4. PR comment with the report

Commenting requires `pull-requests: write`. Only do this on `pull_request` (never
`pull_request_target` with a checkout of the PR head).

```yaml
name: Compliance comment
on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  comment:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - name: OSL compliance
        id: osl
        continue-on-error: true
        run: |
          npx -y open-standard-license@^1 check --format markdown > osl-report.md
          echo "status=$?" >> "$GITHUB_OUTPUT"
      - name: Post or update comment
        uses: actions/github-script@3a2844b7e9c422d3c10d287c895573f7108da1b3 # v9.0.0
        with:
          script: |
            const fs = require('node:fs');
            const body = fs.readFileSync('osl-report.md', 'utf8');
            const marker = '<!-- osl-compliance-report -->';
            const { owner, repo } = context.repo;
            const issue_number = context.issue.number;
            const comments = await github.rest.issues.listComments({ owner, repo, issue_number, per_page: 100 });
            const existing = comments.data.find((c) => c.body && c.body.includes(marker));
            const payload = `${marker}\n${body}`;
            if (existing) {
              await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body: payload });
            } else {
              await github.rest.issues.createComment({ owner, repo, issue_number, body: payload });
            }
      - name: Fail if non-compliant
        if: steps.osl.outputs.status != '0'
        run: exit 1
```

## 5. Publishing (npm)

Publishing must be an explicit, deliberate act. The workflow in
[`.github/workflows/publish.yml`](../.github/workflows/publish.yml) triggers **only** on a published
GitHub Release (or manual dispatch), verifies the package, and publishes with npm provenance.

Two supported, credential-free-in-repo mechanisms:

1. **Trusted publishing (OIDC, preferred).** Configure the package on npmjs.com under
   *Settings → Trusted publishing* with repository `xpoorib/open-standard-license`, workflow
   `publish.yml`, environment `npm`. Then no token exists at all; the job requests a short-lived
   token with `id-token: write`. This requires the package to exist once on the registry (first
   publish uses a bootstrap token).
2. **`NPM_TOKEN` secret (bootstrap / fallback).** Create a granular access token limited to this
   package with publish rights, store it as a repository or `npm` environment secret, and set
   `NPM_TOKEN`. The workflow maps it to `NODE_AUTH_TOKEN` only for the publish step.

The workflow never prints the token, never writes it to a file, and uses
`permissions: { contents: read, id-token: write }`.

## 6. Dependabot

[`.github/dependabot.yml`](../.github/dependabot.yml) keeps npm dependencies and pinned actions
current. Because every `uses:` has a `# vX.Y.Z` comment, Dependabot updates both the SHA and the
comment.

## Rules the checker enforces on workflow files

| Rule | What it checks |
| --- | --- |
| `ci/workflow-present` | at least one workflow runs OSL (or `scripts/compliance.ts` / `npm run compliance`) |
| `ci/workflow-safety` | pinned actions, `permissions:`, no `write-all`, no script injection of untrusted event or string-input data (including inside multi-line `run:` blocks), no `pull_request_target` + checkout |

These are **static** checks. They prove the configuration is sound, not that a workflow ran; the
Actions run page is the source of truth for execution. This repository's workflows were validated
locally with `actionlint` where available and are exercised by the project's own compliance run once
pushed.
