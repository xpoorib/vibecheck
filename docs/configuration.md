# Configuration

VibeCheck works without configuration. When a project needs exceptions, add a
configuration file and commit it so CI and every contributor behaves the same way.

## Where configuration is read from

The first of these that exists wins:

1. A path passed with `--config <path>` (an error if the file is missing).
2. `vibecheck.config.json`
3. `.vibecheckrc.json`
4. `.vibecheckrc` (JSON)
5. The `vibecheck` field in `package.json`

Pass `--no-config` to ignore all of them. Configuration is validated leniently:
unknown keys and invalid values produce warnings (shown by `vibecheck doctor` and
`--verbose`) and are ignored, so a typo never crashes a scan.

An editor-friendly JSON Schema lives at [`docs/config.schema.json`](./config.schema.json).
Add it to your config for autocomplete:

```json
{
  "$schema": "./node_modules/vibecheck/docs/config.schema.json"
}
```

## Reference

| Field                        | Type                                      | Default        | Purpose                                                       |
| ---------------------------- | ----------------------------------------- | -------------- | ------------------------------------------------------------- |
| `ignore`                     | `string[]`                                | `[]`           | Extra ignore patterns (gitignore semantics, `!` re-includes). |
| `ignoreRules`                | `string[]`                                | `[]`           | Rule ids reported as suppressed rather than active.           |
| `severity`                   | `Record<ruleId, severity>`                | `{}`           | Re-grade a rule, or set it to `"off"`.                        |
| `checks`                     | `Record<checkId, boolean>`                | `{}`           | Disable whole checks (`false`).                               |
| `failOn`                     | `critical\|high\|medium\|low\|info\|none` | `high`         | Exit-code threshold.                                          |
| `maxFileSizeKb`              | `number`                                  | `1024`         | Files larger than this are skipped.                           |
| `tools.typescript`           | `boolean`                                 | `true`         | Run `tsc --noEmit` when available.                            |
| `tools.eslint`               | `boolean`                                 | `true`         | Run ESLint when a config and install exist.                   |
| `tools.audit`                | `boolean`                                 | `true`         | Run `npm audit --json` when a lockfile exists.                |
| `tools.outdated`             | `boolean`                                 | `false`        | Run `npm outdated` (network, opt-in).                         |
| `build.enabled`              | `boolean`                                 | `false`        | Same as passing `--build`.                                    |
| `build.command`              | `string`                                  | —              | Explicit build command instead of a package script.           |
| `build.timeoutMs`            | `number`                                  | `300000`       | Build timeout.                                                |
| `commandTimeoutMs`           | `number`                                  | `120000`       | Timeout for `tsc`/`eslint`/`npm audit`.                       |
| `environment.ignore`         | `string[]`                                | `[]`           | Variables supplied by the host environment.                   |
| `environment.envFiles`       | `string[]`                                | `[]`           | Extra env files to read _names_ from.                         |
| `environment.publicPrefixes` | `string[]`                                | `[]`           | Extra client-safe prefixes.                                   |
| `quality.maxMarkersPerFile`  | `number`                                  | `3`            | Cap on unfinished-work comments per file.                     |
| `quality.detectUnusedFiles`  | `boolean`                                 | `true`         | Report source files nothing imports.                          |
| `score.weights`              | `Record<severity, number>`                | see below      | Points deducted per finding (before confidence scaling).      |
| `score.passThreshold`        | `number`                                  | `70`           | Below this score the run is marked `warn`.                    |
| `report.formats`             | `Array<"terminal"\|"json"\|"html">`       | `["terminal"]` | Formats written on every scan.                                |
| `report.outputDir`           | `string`                                  | project root   | Where generated reports are written.                          |

Default score weights: `critical: 24`, `high: 11`, `medium: 4`, `low: 1`, `info: 0`.
Each deduction is multiplied by the finding's confidence (`confirmed: 1`,
`likely: 0.75`, `heuristic: 0.45`), and low-severity findings that are already
heuristic barely move the score, so a handful of `info` findings cannot sink an
otherwise healthy project.

Built-in client-safe prefixes are `NEXT_PUBLIC_`, `VITE_`, `REACT_APP_`, `PUBLIC_`,
`NUXT_PUBLIC_`, `EXPO_PUBLIC_`, `GATSBY_` and `ASTRO_PUBLIC_`. `publicPrefixes`
adds to that list; it never removes a built-in prefix.

## Examples

### Silence a rule for this repository

```json
{
  "severity": {
    "quality/unused-file": "low",
    "security/generic-secret": "high"
  },
  "ignoreRules": ["quality/todo"]
}
```

Suppressed findings are still counted in the JSON report (`"suppressed": true`) so
nothing disappears silently.

### A repository whose CI gate should be stricter

```json
{
  "failOn": "medium",
  "score": { "passThreshold": 85 },
  "report": { "formats": ["terminal", "json"], "outputDir": "artifacts" }
}
```

### Ignore generated code and fixtures

```json
{
  "ignore": ["generated/**", "tests/fixtures/**", "!tests/fixtures/keep-me.ts"]
}
```

Ignoring a directory also ignores its contents; `!` patterns re-include paths, and
the last matching pattern wins.

### Monorepo and hosting environments

```json
{
  "environment": {
    "ignore": ["VERCEL_URL", "AWS_REGION"],
    "envFiles": [".env.local"],
    "publicPrefixes": ["EXPO_PUBLIC_"]
  }
}
```

### Custom build command

```json
{
  "build": {
    "enabled": true,
    "command": "pnpm run compile",
    "timeoutMs": 600000
  }
}
```

VibeCheck runs exactly that command, with no shell injection of user input, and
only when a scan is allowed to execute builds (`--build` or `build.enabled`).
