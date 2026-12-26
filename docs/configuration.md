# Configuration

VibeCheck reads configuration from the first of:

1. `.vibecheckrc.json`
2. `vibecheck.config.json`
3. the `"vibecheck"` key in `package.json`

Run `vibecheck init` to create a default `.vibecheckrc.json`, and `vibecheck config` to print the effective configuration and its source. Invalid configuration fails the scan with exit code `2` and a descriptive message — it never silently falls back.

## Options

| Field               | Type         | Default  | Meaning                                                                                                                                                                           |
| ------------------- | ------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ignore`            | string[]     | `[]`     | Glob-ish patterns (`*`, `**`) for paths to skip during scanning.                                                                                                                  |
| `disabledAnalyzers` | string[]     | `[]`     | Analyzer ids to skip: `project`, `imports`, `dependencies`, `environment`, `security`, `quality`, `configuration`, `architecture`, `performance`, `typescript`, `build`, `tests`. |
| `failOn`            | severity     | `"high"` | Minimum finding severity that makes a scan exit `1`. One of `critical                                                                                                             | high | medium | low | info`. |
| `allowExecution`    | boolean      | `false`  | Permit running `tsc`/build/test scripts without the `--execute` flag. Leave off unless you trust the scanned project's scripts.                                                   |
| `timeoutMs`         | number       | `120000` | Per-command timeout for executed validators.                                                                                                                                      |
| `maxFileLines`      | number       | `1000`   | Architecture analyzer threshold for "oversized file".                                                                                                                             |
| `maxFanIn`          | number       | `25`     | Architecture analyzer threshold for "imported by too many files".                                                                                                                 |
| `rules`             | map severity | `{}`     | Per-rule severity overrides, e.g. `{ "quality/console-log": "info" }`.                                                                                                            |

## Inline suppressions

```ts
// vibecheck-disable-next-line security/eval
const x = eval(y);
```

A rule-id prefix also works (`vibecheck-disable-next-line quality/`), as does a trailing `// vibecheck-disable <rule>` on the finding's own line. In the security analyzer, `// vibecheck-allow` on a line suppresses secret-pattern findings for that line (use sparingly — prefer removing the secret).

## Baselines

Adopting VibeCheck on an existing codebase:

```bash
vibecheck scan . --write-baseline vibecheck-baseline.json   # snapshot current findings
vibecheck scan . --baseline vibecheck-baseline.json          # fail only on NEW findings
```

Baselines key on stable finding signatures (rule + file + normalized message), so line-number shifts don't resurrect findings.
