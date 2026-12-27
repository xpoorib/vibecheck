# Changelog

All notable changes to VibeCheck are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

## [0.1.2] - 2026-12-27

### Fixed

- `vibecheck --version` now derives the version from `package.json` at runtime. In 0.1.0–0.1.1 it printed a hardcoded constant (`0.1.0`) that drifted from the published manifest version after the 0.1.1 bump. Added a regression test asserting `VERSION` always equals the manifest version.

## [0.1.1] - 2026-12-27

### Added

- README now leads with the real installation command (`npm install -g @xpoorib/vibecheck`); installation docs updated to match the published state.

### Fixed

- Package manifest now declares `repository`, `bugs`, and `homepage`, so the GitHub repository page can link to the npm package (previously missing from the published manifest).

### Changed

- Dev toolchain refresh (all verified locally and in CI): `eslint` 9→10, `typescript-eslint` →8.77, `@types/node` 22→26. TypeScript intentionally stays on 5.9: `typescript-eslint` currently declares peer `typescript <6.1.0`, and TypeScript 7.1 fails this codebase's build today (evaluated and rejected with evidence; Dependabot PR for TS7 closed as blocked).

## [0.1.0] - 2026-12-26

First working release: bootstrapped from an empty repository, published as the scoped npm package `@xpoorib/vibecheck` (unscoped `vibecheck` is owned by an unrelated project; CLI binary remains `vibecheck`).

### Changed

- npm package name is now scoped (`@xpoorib/vibecheck`): the unscoped name `vibecheck` is already owned on npm by an unrelated project, so the first publish uses the owner's scope. The CLI binary remains `vibecheck`. `publishConfig.access` is set to `public` (required for scoped packages).

### Added

- Declarative custom rules: JSON rule files in `.vibecheck/rules/*.json` (schema-validated, regex-only, ReDoS-guarded) run as the `custom-rules` analyzer; invalid rules surface as findings instead of crashing scans. Ships with a dogfooded `no-var` example rule.
- Repository self-scan config (`.vibecheckrc.json`) ignoring `examples/**` and `tests/**`.

### Fixed

- Security workflow failure: upgraded production dep `zod` 3→4 (high-severity advisory) and dev stack `vitest` 2→5 / `vite` 8 (critical transitive advisories). `npm audit` now reports 0 vulnerabilities.
- GitHub Actions: bumped `actions/checkout`→v7, `actions/setup-node`→v7, `codeql-action`→v4; added per-job timeouts and CI concurrency cancellation (a macOS runner cancellation previously burned ~37 minutes).

- `commander` 12→14, `typescript` →5.9, `tsx` latest (within-major tooling refresh; no API changes for library consumers).

### Added

- CLI (`vibecheck`): `scan`, `doctor`, `init`, `config`, `--version`, `--help`.
- Scan formats: terminal, JSON, standalone HTML, Markdown, GitHub Actions annotations (`--ci`).
- Project discovery: frameworks (React, Next.js, Vue, Nuxt, Angular, Svelte, Express, NestJS, Vite), build tools, test frameworks, languages, package manager, lockfiles, tsconfig path aliases.
- Analyzers: project, imports (unresolved/undeclared/circular, NodeNext `.js`→`.ts` resolution, tsconfig aliases), dependencies (ranges, duplicates, installed mismatch, lockfile), environment (env-var documentation; real `.env` never read), security (secret shapes + dangerous patterns with redacted evidence), quality (unused imports, console/debugger, empty catch, TODO/FIXME, suppressions), configuration (manifest/tsconfig/JSON validity), architecture & performance heuristics.
- Validators: opt-in (`--execute` / `allowExecution`) `tsc --noEmit`, build-script and test-script execution via shell-free `execFile` with timeouts.
- Configuration: `.vibecheckrc.json` / `vibecheck.config.json` / `package.json#vibecheck` (zod-validated), per-rule severity overrides, disabled analyzers, ignore globs, inline `vibecheck-disable-next-line` suppressions.
- Baselines (`--baseline` / `--write-baseline`), changed-file scanning (`--changed`), CI-friendly exit codes (0/1/2).
- Library API: `runScan`, `renderReport`, discovery/scanner/baseline exports.
- 37 automated tests (unit + integration + CLI e2e, incl. secret-redaction and packed-bin regression tests), GitHub Actions CI (lint/typecheck/test/build, security audit, CodeQL), Dependabot.
- Docs: architecture, installation, configuration, CLI reference, analyzers, security, plugins design, integrations, troubleshooting; examples; CONTRIBUTING/CODE_OF_CONDUCT/SECURITY.

### Known limitations

- Vue/Svelte and framework semantics: detection + text-level rules only; no template/hook analysis.
- Monorepos: scan per-package; no cross-package workspace resolution.
- Plugin _loader_ not shipped; custom analyzers via the library API only.
- Not yet published to npm; no signed GitHub release artifacts.
