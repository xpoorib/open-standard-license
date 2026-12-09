## What changed

<!-- One or two sentences. Link the issue. -->

Fixes #

## Why

<!-- The failure mode this prevents. For a new rule: what could go wrong without it? -->

## How it was verified

<!-- Real commands and their real output. Do not claim results that did not happen. -->

```sh
npm run verify
npm run compliance
```

- [ ] `npm run verify` passes (lint, typecheck, tests, build)
- [ ] `npm run compliance` passes on this repository
- [ ] Tests cover pass, fail, every new finding code, and a false-positive guard
- [ ] `docs/RULES.md` documents any new/changed rule (the test suite enforces this)
- [ ] `docs/STANDARD.md` / `schema/` updated if the requirement or report changed
- [ ] `CHANGELOG.md` has an entry under `Unreleased`
- [ ] No placeholder, mock or TODO-as-implementation was introduced (OBS-002 applies to us too)
