# CLI reference

```
vibecheck [path] [options]
vibecheck scan [path] [options]
vibecheck doctor [path]
vibecheck init [options]
vibecheck rules
```

Running `vibecheck` with a path (or nothing, which means `.`) runs `scan`.

## Commands

### `vibecheck scan [path]`

Analyse a project and print a terminal report. The scan is read-only: it never
writes into the project except when you ask for a report file (`--output`,
`--format all`, or `report.outputDir`).

### `vibecheck doctor [path]`

Check the environment VibeCheck runs in: Node.js version, package managers,
git, whether the project configuration parses, the detected stack, whether a
VibeCheck workflow exists, and which external tools (`npm audit`, `tsc`,
`eslint`) are available. Doctor never scans the whole project, so it is fast enough to run
first when something looks wrong.

Exit code `1` means at least one diagnostic failed (for example an invalid
`package.json`). Warnings do not fail the command.

### `vibecheck init`

Adds `.github/workflows/vibecheck.yml` and a `vibecheck.config.json` tuned to the
detected package manager and Node version. Existing files are left untouched
unless you pass `--force`.

### `vibecheck rules`

Lists every rule id, default severity and confidence. Grouped output is sorted by
category, so it doubles as a quick reference in a terminal.

## Options

| Flag                        | Description                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `-f, --format <format>`     | `terminal`, `json`, `html` or `all`. `json` prints only JSON to stdout. `all` writes both JSON and HTML files.                  |
| `-o, --output <path>`       | Write the selected single format to this path instead of stdout.                                                                |
| `--fail-on <severity>`      | Exit `1` when a finding at or above this severity exists (`critical`, `high`, `medium`, `low`, `info`, `none`). Default `high`. |
| `--ci`                      | Deterministic output, no interactive prompts, and GitHub Actions annotations when `GITHUB_ACTIONS=true`.                        |
| `--color` / `--no-color`    | Force or disable ANSI colour. Auto-detected otherwise; `NO_COLOR` is respected.                                                 |
| `-q, --quiet`               | Print only the summary and score.                                                                                               |
| `--verbose`                 | Show check notes, evidence, docs links and the commands that were executed.                                                     |
| `--checks <list>`           | Run only these checks, comma separated (`imports,security`).                                                                    |
| `--skip <list>`             | Skip these checks.                                                                                                              |
| `--ignore <glob>`           | Add an ignore pattern. Repeatable and comma-tolerant.                                                                           |
| `--ignore-rule <rule>`      | Suppress a rule id. Repeatable.                                                                                                 |
| `--max-file-size <kb>`      | Skip files larger than this size in KiB.                                                                                        |
| `--timeout <seconds>`       | Timeout for external commands such as `tsc`, ESLint and `npm audit`.                                                            |
| `--build`                   | Allow VibeCheck to run the project's declared build script.                                                                     |
| `--build-timeout <seconds>` | Timeout for the build command.                                                                                                  |
| `--no-tools`                | Skip TypeScript and ESLint even if installed.                                                                                   |
| `--audit` / `--no-audit`    | Enable or disable `npm audit` (default on when a lockfile exists).                                                              |
| `--outdated`                | Run `npm outdated` (network, opt-in).                                                                                           |
| `--env-ignore <name>`       | Treat an environment variable as expected from the host.                                                                        |
| `-c, --config <path>`       | Use this configuration file.                                                                                                    |
| `--no-config`               | Ignore configuration files entirely.                                                                                            |
| `--force`                   | Overwrite existing files created by `init`.                                                                                     |
| `-h, --help`                | Print help.                                                                                                                     |
| `-v, --version`             | Print the version.                                                                                                              |

Lists (`--ignore`, `--checks`, `--skip`, ...) accept repeated flags and comma
separation. Unknown flags produce a helpful suggestion and exit code `2`.

## Output formats

### Terminal

Human-readable, coloured when supported, with a per-check summary and findings
grouped by severity. Long finding lists are truncated at 30 entries unless
`--verbose` is set; the footer always reminds you that a clean report is not a
guarantee.

### JSON

A stable, self-describing document. Stdout is pure JSON, so it pipes into `jq`:

```bash
vibecheck scan . --format json | jq '.summary.score, [.findings[].rule]'
```

Top-level keys: `tool`, `schemaVersion`, `generatedAt`, `durationMs`, `target`,
`project`, `checks`, `findings`, `summary`, `execution`, `environment` and
`disclaimer`. Every finding includes `rule`, `title`, `severity`, `confidence`,
`category`, `message`, `file`, `line` and `suggestion`, plus `docs`, `evidence`
and `suppressed` when they apply.

Schema changes are additive within `schemaVersion: 1`.

### HTML

A single self-contained file with no external CSS, JavaScript, fonts or images,
so it can be attached to a pull request or an issue. All project text is
HTML-escaped, and secret values are never present in the document.

## Exit codes

| Code  | Meaning                                                                             |
| ----- | ----------------------------------------------------------------------------------- |
| `0`   | Scan completed; nothing at or above `--fail-on`.                                    |
| `1`   | A finding reached the `--fail-on` threshold, or `doctor` found a failed diagnostic. |
| `2`   | Invalid usage, invalid configuration, missing path or internal error.               |
| `130` | Cancelled with Ctrl+C.                                                              |

## CI mode

`--ci` keeps behaviour deterministic and quiet where it matters:

- colours and progress spinners are disabled unless `--color` is passed,
- GitHub Actions annotation commands are printed when `GITHUB_ACTIONS=true`,
- the report is never written unless a format or `--output` asks for it.

See [ci.md](./ci.md) for complete workflow examples.
