# VibeCheck

**The quality gate for AI-generated code.**

> Don't trust the code. Verify it.

VibeCheck is a local CLI that checks whether a JavaScript or TypeScript project
actually works: imports resolve, dependencies are installed and declared,
environment variables exist, builds pass, nothing looks like a leaked
credential, and the code is not full of the quiet shortcuts that AI-assisted
projects tend to leave behind.

It runs entirely on your machine. No account, no API key, no code upload, no
telemetry.

## The problem

AI-generated projects often _look_ finished. The files are there, the README is
confident and the landing page renders. What is missing shows up later:

- imports pointing at files that do not exist, or at the wrong capitalisation,
  so the app only breaks on Linux CI,
- packages used but never declared, or declared with invalid version ranges,
- `.env` variables referenced but never documented, so deploys fail at runtime,
- `TODO`, empty catch blocks and placeholder functions that were never filled in,
- credentials pasted straight into source, `eval`, `innerHTML`, disabled TLS,
- build scripts that were never run once.

Reviewers cannot catch all of that by reading a diff, and a green build does not
prove the project is wired together. VibeCheck checks what can be checked
locally, then reports exactly what it found — including when it found nothing.

## What it checks

| Check                 | What it does                                                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Project detection** | Detects language, package manager, framework, workspaces, tsconfig and structure.                                                                                                                                                                        |
| **Imports**           | Resolves every static import, `require` and re-export; reports missing files, case mismatches, unresolvable path aliases, missing ESM extensions and dependency cycles.                                                                                  |
| **Dependencies**      | Compares `package.json`, lockfiles and installed packages; validates version ranges; reports missing installs and unused declarations; relays `npm audit` results without inventing any.                                                                 |
| **Environment**       | Finds referenced environment variables, compares them with `.env`/`.env.example`, and flags secrets exposed to client bundles. Values are never printed or stored.                                                                                       |
| **Security**          | Detects credential formats (AWS, GitHub, Stripe, private keys, generic secrets), `eval`, unsanitised HTML, disabled TLS verification, weak hashes, `curl \| sh` install scripts and plain HTTP. Verified and heuristic findings are labelled separately. |
| **Code quality**      | Empty functions and catch blocks, unfinished-work comments, disabled type checking, assignment-in-condition bugs, files nothing imports.                                                                                                                 |
| **Tooling**           | Runs `tsc --noEmit` and ESLint when the project has them, and maps their output into the same report.                                                                                                                                                    |
| **Build**             | Runs the declared build script only with explicit consent (`--build`), captures the exit code and explains the failure.                                                                                                                                  |
| **Reporting**         | Terminal, JSON and standalone HTML reports; every finding has severity, file, line, explanation, suggested fix and confidence.                                                                                                                           |
| **CI**                | GitHub Actions workflow generation, inline annotations, deterministic output and stable exit codes.                                                                                                                                                      |

VibeCheck does **not** claim a project is secure because it found nothing. Every
report says so explicitly.

## Install

Requires Node.js 18.18 or newer. VibeCheck has **zero runtime dependencies**.

```bash
# From this repository (works today)
git clone https://github.com/xpoorib/vibecheck.git
cd vibecheck
npm ci
npm run build
npm link          # makes the `vibecheck` command available

# From npm, once the release is published
npm install --global @xpoorib/vibecheck
```

Once the release is on npm you can also run it without installing:

```bash
npx --yes @xpoorib/vibecheck .
```

> **Why a scoped package name?** The unscoped npm name `vibecheck` is already
> used by an unrelated package, so this project publishes as
> `@xpoorib/vibecheck`. The installed command is still `vibecheck`.

## Quick start

```bash
cd your-project

vibecheck .                     # scan the current directory
vibecheck scan . --format json  # machine-readable report on stdout
vibecheck scan . --format html  # write a standalone HTML report
vibecheck scan . --ci           # deterministic output for CI
vibecheck doctor                # diagnose tools and configuration
vibecheck init                  # add a GitHub Actions workflow
vibecheck rules                 # list every rule
```

A scan is read-only. It does not install anything, modify files or run project
scripts unless you pass `--build`.

## Example output

Real output from the deliberately broken example in
[`examples/intentionally-broken`](examples/intentionally-broken), trimmed here:

```
VIBECHECK v0.1.0
Don't trust the code. Verify it.

Project     intentionally-broken
Path        examples/intentionally-broken
Stack       Express · JavaScript · npm
Files       11 files (7 source)
Mode        discovery · dependencies not installed

Checks
  [PASS] Project detection       Express · JavaScript · npm
  [WARN] Project structure       3 issues: 1 medium, 2 low
  [FAIL] Imports                 5 imports checked · 1 unresolved · 0 package problems
  [WARN] Dependencies            2 dependencies · 1 advisory note
  [WARN] Environment             1 variable referenced
  [FAIL] Security                7 potential issues (2 verified, 5 heuristic)
  [WARN] Code quality            5 actionable issues · 2 markers

Issues (21)
  HIGH     Script pipes a remote download into a shell (heuristic)
           package.json
           Remote code is downloaded and piped into a shell:
           `curl -sSL https://example.com/install.sh | sh`.

  HIGH     Import cannot be resolved
           src/index.js:3
           Cannot resolve `./lib/format` from `src/index.js` — the file does not exist.
           fix: Create the imported module, or correct the path and file extension.

  HIGH     Hardcoded credential (heuristic)
           src/index.js:7
           Hardcoded credential found in source code. The value is redacted and never written to
           this report.

Quality score  46/100 risky
  █████████░░░░░░░░░░░  4 high · 5 medium · 10 low · 2 info
```

The same scan as JSON:

```bash
$ vibecheck scan . --format json | jq '.summary.score, .summary.status'
46
"fail"
```

The HTML report is a single self-contained file with no external assets, safe to
attach to a pull request. See [docs/cli.md](docs/cli.md#html) for details.

## Supported projects

| Area              | Support                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Languages         | JavaScript, TypeScript, JSX/TSX, Vue and Svelte single-file components                             |
| Runtimes          | Node.js (ESM and CommonJS), browser bundlers, Deno-style `npm:` imports                            |
| Frameworks        | React, Next.js, Vue, Nuxt, Svelte, Astro, Express, Fastify, NestJS and plain Node                  |
| Package managers  | npm, pnpm, Yarn, Bun (lockfile detection and matching commands)                                    |
| Module resolution | Relative imports, tsconfig `paths`/`baseUrl`, workspace packages, `public/` assets, ESM extensions |
| Structure         | Single packages and workspaces/monorepos                                                           |
| Platforms         | Linux, macOS and Windows; Node.js 18, 20 and 22                                                    |

Anything VibeCheck cannot verify is reported as a note or skipped check, never
as a guess.

## Exit codes

| Code  | Meaning                                              |
| ----- | ---------------------------------------------------- |
| `0`   | No finding at or above `--fail-on` (default `high`). |
| `1`   | A finding reached the threshold.                     |
| `2`   | Invalid usage, configuration or project.             |
| `130` | Cancelled.                                           |

## Configuration

Optional. Add `vibecheck.config.json` (or a `vibecheck` field in
`package.json`) to ignore paths, re-grade rules or enable the build check:

```json
{
  "ignore": ["generated/**", "tests/fixtures/**"],
  "failOn": "medium",
  "severity": { "quality/unused-file": "low" },
  "report": { "formats": ["terminal", "json"], "outputDir": "artifacts" }
}
```

Configuration is validated leniently: unknown keys produce warnings instead of
crashes. See [docs/configuration.md](docs/configuration.md) for every field and
[docs/config.schema.json](docs/config.schema.json) for editor autocomplete.

## CI

```bash
vibecheck init
```

writes a GitHub Actions workflow that installs dependencies with the detected
package manager, runs `vibecheck scan . --ci --format all`, uploads both reports
and fails the job on high-severity findings. With `--ci`, findings also appear
as inline annotations on the pull request.

See [docs/ci.md](docs/ci.md) for pnpm/Yarn setups, offline runs, monorepos and
GitLab-style usage.

## Safety and privacy

- **Read-only.** Scans never modify, move or delete project files. The only
  writes are report files you ask for and files created by `vibecheck init`.
- **No uploads.** No code, paths, environment values or findings leave your
  machine. The optional `npm audit` sends package names and versions to the
  registry, exactly as `npm audit` does; disable it with `--no-audit`.
- **No secret exposure.** Credential matches are replaced with a fixed
  placeholder before a finding exists. `.env` files are parsed for keys only.
- **No silent script execution.** Builds run only with `--build` or
  `build.enabled`, the exact command is printed, and it is recorded in the
  report. VibeCheck never installs packages.
- **Timeouts and cancellation.** Every external command has a timeout, child
  processes are killed as a group, and Ctrl+C exits with code `130`.
- **Honest confidence.** Findings are `confirmed`, `likely` or `heuristic`, and
  the scoring reflects that.

## How it works

VibeCheck is a small TypeScript program with one job per module:

```
src/
  cli/          argument parsing and commands
  core/         file index, config, engine, scoring, rule registry
  scanners/     project, imports, dependencies, environment, security, quality
  validators/   build validation
  analyzers/    TypeScript and ESLint integration
  reporters/    terminal, JSON, HTML
  integrations/ GitHub Actions template
tests/          unit and integration tests against real fixtures
```

Read [docs/architecture.md](docs/architecture.md) for the pipeline, safety model
and testing strategy, and [docs/rules.md](docs/rules.md) for the full rule
catalogue (generated from the rule registry).

## Development

```bash
npm ci
npm run build       # compile to dist/
npm run typecheck   # tsc --noEmit
npm test            # build, compile tests, run the Node test runner
npm run lint        # ESLint on the repository
npm run format:check
npm run selfcheck   # run VibeCheck against itself
```

The test suite is 200+ tests covering the parsers, CLI, configuration, reporters
and full scans of healthy and deliberately broken fixtures. See
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Roadmap

Planned after the first release — listed because they are wanted, not because
they exist:

- SARIF output for GitHub code scanning.
- Optional ESLint flat-config detection improvements and Biome support.
- Import graph visualisation in the HTML report.
- Per-directory configuration for monorepos.
- Additional package managers and runtime detection.

Ideas and issues are welcome. VibeCheck will not add cloud features that upload
source code.

## Project status

Version 0.1.0 is the first public release: the CLI, scanners, reporters, tests
and CI integration described above are implemented and covered by tests.
VibeCheck is intentionally conservative about what it claims; if a check cannot
run, it says so.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports with a minimal reproduction
and the output of `vibecheck doctor` are the most useful contributions.

Please read the [Code of Conduct](CODE_OF_CONDUCT.md) and report security issues
privately as described in [SECURITY.md](SECURITY.md).

## License

MIT © VibeCheck contributors. See [LICENSE](LICENSE).
