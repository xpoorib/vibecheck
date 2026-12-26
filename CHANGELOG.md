# Changelog

All notable changes to VibeCheck are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-26

First working release candidate — bootstrapped from an empty repository.

### Added

- CLI (`vibecheck`): `scan`, `doctor`, `init`, `config`, `--version`, `--help`.
- Scan formats: terminal, JSON, standalone HTML, Markdown, GitHub Actions annotations (`--ci`).
- Project discovery: frameworks (React, Next.js, Vue, Nuxt, Angular, Svelte, Express, NestJS, Vite), build tools, test frameworks, languages, package manager, lockfiles, tsconfig path aliases.
- Analyzers: project, imports (unresolved/undeclared/circular, NodeNext `.js`→`.ts` resolution, tsconfig aliases), dependencies (ranges, duplicates, installed mismatch, lockfile), environment (env-var documentation; real `.env` never read), security (secret shapes + dangerous patterns with redacted evidence), quality (unused imports, console/debugger, empty catch, TODO/FIXME, suppressions), configuration (manifest/tsconfig/JSON validity), architecture & performance heuristics.
- Validators: opt-in (`--execute` / `allowExecution`) `tsc --noEmit`, build-script and test-script execution via shell-free `execFile` with timeouts.
- Configuration: `.vibecheckrc.json` / `vibecheck.config.json` / `package.json#vibecheck` (zod-validated), per-rule severity overrides, disabled analyzers, ignore globs, inline `vibecheck-disable-next-line` suppressions.
- Baselines (`--baseline` / `--write-baseline`), changed-file scanning (`--changed`), CI-friendly exit codes (0/1/2).
- Library API: `runScan`, `renderReport`, discovery/scanner/baseline exports.
- 31 automated tests (unit + integration + CLI e2e), GitHub Actions CI (lint/typecheck/test/build, security audit, CodeQL), Dependabot.
- Docs: architecture, installation, configuration, CLI reference, analyzers, security, plugins design, integrations, troubleshooting; examples; CONTRIBUTING/CODE_OF_CONDUCT/SECURITY.

### Known limitations

- Vue/Svelte and framework semantics: detection + text-level rules only; no template/hook analysis.
- Monorepos: scan per-package; no cross-package workspace resolution.
- Plugin _loader_ not shipped; custom analyzers via the library API only.
- Not yet published to npm; no signed GitHub release artifacts.
