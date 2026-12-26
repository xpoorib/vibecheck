# Integrations

## GitHub Actions

Reusable workflow shipped in `.github/workflows/vibecheck.yml` — call it from any workflow:

```yaml
jobs:
  vibecheck:
    uses: xpoorib/vibecheck/.github/workflows/vibecheck.yml@main
    with:
      fail-on: high
```

Or inline:

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 20, cache: npm }
- run: npm ci && npm run build
- run: node dist/cli/index.js scan . --ci
```

Notes:

- `--ci` emits GitHub workflow annotations (`::error file=…,line=…::…`) so findings appear inline on pull requests without any credentials or extra setup.
- Use `--format markdown -o report.md` and append it to `$GITHUB_STEP_SUMMARY` for a shareable PR summary.
- `--changed` restricts findings to files changed vs `HEAD` — handy for large legacy repos.
- `--baseline` lets you fail only on _new_ findings (see [configuration.md](configuration.md)).

Exit codes are CI-friendly: `1` when findings meet the `failOn` threshold, `2` on scan/config errors.

## JSON for other tools

`--format json` emits the full `ScanReport` (project metadata, findings with signatures, per-analyzer status, executed commands), suitable for bots, dashboards or AI-agent harnesses. Findings include `suggestion` fields intended to be actionable by both humans and coding agents.

## Editors / agents / dashboards

The analysis engine is exposed as a library (`runScan`, `renderReport`, analyzer types) with no CLI coupling, so future VS Code extension, GitHub App or dashboard front-ends can reuse it directly. No such integration is shipped in v0.1 — see [PROJECT_STATUS.md](../PROJECT_STATUS.md).
