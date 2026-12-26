# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

## [0.1.0] - 2026-12-26

The first public release: a local, dependency-free quality gate for AI-generated
JavaScript and TypeScript projects.

### Added

- `vibecheck scan [path]` with terminal, JSON and standalone HTML reports, plus
  `--ci`, `--fail-on`, `--checks`, `--skip`, `--ignore`, `--ignore-rule` and
  report output controls.
- Project detection for JavaScript, TypeScript, React, Next.js, Vue, Nuxt,
  Svelte, Astro, Node.js, Express, Fastify and NestJS, with npm, pnpm, Yarn and
  Bun lockfile detection and workspace support.
- Import analyzer: unresolved relative and alias imports, case mismatches,
  missing ESM extensions, undeclared and uninstalled packages, circular
  dependencies and unused files.
- Dependency analyzer: invalid semver ranges, missing installations, missing
  lockfiles and `npm audit` integration that never invents results, including an
  explicit note when the audit cannot run.
- Environment checker: referenced variables versus `.env`/`.env.example`,
  client-exposed secret prefixes, committed env files, and `.env` values that
  are never read into reports.
- Security analyzer with verified credential formats and heuristic code
  anti-patterns, separating confirmed findings from clues.
- Code quality analyzer for empty implementations, swallowed errors,
  assignment-in-condition bugs, unfinished-work comments, disabled type checks
  and unimported files.
- TypeScript and ESLint integration (`tsc --noEmit`, `eslint --format json`)
  with automatic detection and safe fallbacks.
- Build validator that runs only the declared build command, with explicit
  consent, timeouts, process-tree cancellation and human-readable failure
  explanations.
- Configuration via `vibecheck.config.json`, `.vibecheckrc.json`,
  `.vibecheckrc` or `package.json#vibecheck`, with lenient validation, per-rule
  severity overrides, ignores and score tuning. JSON Schema included.
- `vibecheck doctor` environment diagnostics, `vibecheck init` GitHub Actions
  workflow generation and `vibecheck rules` reference output.
- GitHub Actions annotations in CI mode and an upload-artifact workflow
  template for npm, pnpm, Yarn and Bun projects.
- Programmatic API (`vibecheck()` and typed report objects) exported from the
  package root.
- 200+ tests using the Node.js test runner, covering parsers, CLI behaviour,
  configuration, scoring, reporters and full scans of seven fixtures (healthy
  JavaScript, broken TypeScript imports, invalid `package.json`, dependency
  problems, environment gaps, security anti-patterns and a failing build).
- Documentation: README, CLI reference, configuration reference, rules
  reference generated from the rule registry, architecture notes and CI guide.
- Two runnable examples: a healthy zero-dependency CLI and a deliberately
  broken Express service that demonstrates the report.

### Security

- Scans are read-only and never modify, move or delete project files.
- Credential matches are replaced with a placeholder before findings are
  created; environment values are discarded after extracting names.
- Project scripts run only with `--build` or `build.enabled`, the command is
  printed and recorded, and dependencies are never installed.
- All external commands have timeouts and kill their process trees; Ctrl+C exits
  with code `130`.

[Unreleased]: https://github.com/xpoorib/vibecheck/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/xpoorib/vibecheck/releases/tag/v0.1.0
