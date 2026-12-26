# CLI Reference

```
vibecheck [options] [command]
```

Global: `-v, --version`, `-h, --help`.

## `vibecheck scan [path]`

Scan a project (default path `.`).

| Option                    | Description                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--format <fmt>`          | `terminal` (default) \| `json` \| `html` \| `markdown` \| `github` (Actions annotations).                                                                   |
| `--ci`                    | CI mode: GitHub annotation output when no `--format` is given.                                                                                              |
| `-o, --output <file>`     | Write the report to a file instead of stdout (status goes to stderr).                                                                                       |
| `--execute`               | Explicit opt-in to run the project's `tsc --noEmit`, `build`, and `test` scripts via the validators. Without it, scripts are discovered but never executed. |
| `--fail-on <severity>`    | Minimum severity that exits `1`: `critical\|high\|medium\|low\|info` (default from config, `high`).                                                         |
| `--changed`               | Only report findings in files changed vs `git HEAD` (includes staged/untracked).                                                                            |
| `--baseline <file>`       | Hide findings recorded in a baseline file.                                                                                                                  |
| `--write-baseline <file>` | Write current findings as a new baseline.                                                                                                                   |

Exit codes: `0` pass · `1` findings at/above `failOn` · `2` scan/config error.

## `vibecheck doctor [path]`

Checks Node ≥ 18, `package.json` presence, configuration validity, source discoverability, project detection, lockfile presence and git availability. Exit `0` only if all checks pass.

## `vibecheck init [path]`

Creates `.vibecheckrc.json` with defaults. Refuses to overwrite an existing config.

## `vibecheck config [path]`

Prints the effective configuration (JSON) and where it was loaded from.

## Library API

```ts
import { runScan, renderReport } from '@xpoorib/vibecheck';
const { report } = await runScan({ root: '.', execute: false });
const text = renderReport(report, 'json', false);
```
