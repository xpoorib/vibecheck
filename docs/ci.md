# Using VibeCheck in CI

VibeCheck is designed to be the first job in a pull request: it is fast, it never
writes to your project, and it fails with a clear exit code.

## Generate a workflow

```bash
npx --yes @xpoorib/vibecheck init
```

This creates `.github/workflows/vibecheck.yml` and a `vibecheck.config.json`
matching the detected package manager and Node version. Existing files are kept
unless you add `--force`.

The generated workflow looks like this:

```yaml
name: VibeCheck

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: vibecheck-${{ github.ref }}
  cancel-in-progress: true

jobs:
  vibecheck:
    name: Quality gate
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - name: Checkout
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Run VibeCheck
        run: npx --yes @xpoorib/vibecheck@latest scan . --ci --format all --fail-on high

      - name: Upload reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: vibecheck-report
          path: |
            vibecheck-report.json
            vibecheck-report.html
          if-no-files-found: ignore
          retention-days: 14
```

`--ci` keeps the output deterministic and prints GitHub annotations, so findings
appear inline on the pull request diff.

> Until the first npm release is published, use the repository locally instead:
> `npm ci && npm run build`, then
> `node bin/vibecheck.js scan . --ci --format all` in the workflow.

## Pinning a version

`npx --yes @xpoorib/vibecheck@latest` always uses the newest release. For reproducible builds,
pin the version explicitly or install it as a dev dependency:

```bash
npm install --save-dev @xpoorib/vibecheck
npx --yes @xpoorib/vibecheck scan . --ci
```

## Recommended job order

1. `vibecheck scan . --ci` — catches broken imports, invalid config, missing
   dependencies and obvious security mistakes before the build starts.
2. `npm test` — your real test suite.
3. `vibecheck scan . --ci --build` — optional; validates the production build and
   explains build failures in the same report.

Keeping the VibeCheck job first means the expensive steps only run on code that
at least resolves.

## Exit codes as a gate

| Code  | Meaning in CI                                                                |
| ----- | ---------------------------------------------------------------------------- |
| `0`   | Nothing at or above `--fail-on`. Continue.                                   |
| `1`   | Findings reached the threshold. The step fails.                              |
| `2`   | Usage or configuration error. Fix the invocation or `vibecheck.config.json`. |
| `130` | Cancelled.                                                                   |

Tune the gate with `--fail-on` or `failOn` in the config file. During adoption,
`--fail-on critical` lets the team fix high-severity noise gradually, and
`--fail-on none` produces reports without failing the build.

## Common setups

### pnpm or Yarn

```yaml
- uses: pnpm/action-setup@v4
  with:
    version: 9
- uses: actions/setup-node@v4
  with:
    node-version: 20
    cache: pnpm
- run: pnpm install --frozen-lockfile
- run: pnpm exec vibecheck scan . --ci
```

The pnpm setup step must come before `actions/setup-node`; `vibecheck init`
generates them in that order when it detects a `pnpm-lock.yaml`.

Yarn (classic or Berry) works the same way with `cache: yarn` and
`yarn install --immutable`. VibeCheck detects the package manager from the
lockfile, so commands it runs will match.

### No network in CI

```bash
npx --yes @xpoorib/vibecheck scan . --ci --no-audit
```

This disables `npm audit`. Everything else, including the security checks, runs
locally.

### Multiple packages in a monorepo

```bash
npx --yes @xpoorib/vibecheck scan . --ci --ignore "packages/legacy/**"
```

Or scan each workspace package and keep the reports separate:

```bash
for pkg in packages/*; do npx --yes @xpoorib/vibecheck scan "$pkg" --ci --format json --output "$pkg/vibecheck-report.json"; done
```

### Only fail on secrets and imports

```bash
npx --yes @xpoorib/vibecheck scan . --ci --checks security,imports --fail-on high
```

## GitLab, Buildkite and other providers

The CLI has no GitHub dependency. Use the exit code:

```bash
npx --yes @xpoorib/vibecheck scan . --ci --format json --output artifacts/vibecheck-report.json
```

Any CI system that can run Node can publish that JSON file as an artifact. GitHub
Annotations are only emitted when `GITHUB_ACTIONS=true`.

## Troubleshooting

- **`doctor` first.** `npx --yes @xpoorib/vibecheck doctor` explains missing tools, invalid
  configuration and skipped checks without scanning.
- **Unresolved imports after checkout?** Dependencies are not installed yet.
  Run the package manager's install step first; VibeCheck reports
  `structure/missing-node-modules` rather than pretending imports are broken.
- **Different results locally and in CI?** Case sensitivity is the usual cause.
  VibeCheck flags case-only mismatches so Linux CI failures show up on macOS and
  Windows too.
- **The build step is skipped.** Builds require `--build` (or `build.enabled`).
  VibeCheck never runs project scripts implicitly.
