# Tasks

Legend: ✅ verified · 🟡 implemented, partially verified · ⬜ not implemented · 🚫 blocked (needs external credential/action)

## Phase 1 — Foundation

- ✅ TypeScript strict project, lint (ESLint flat), Prettier, Vitest
- ✅ CLI bootstrap (commander), error handling with exit codes 0/1/2
- ✅ Zod configuration loading (`init`/`config` commands)
- ✅ Project discovery (frameworks, languages, package manager, aliases)

## Phase 2 — Analysis engine

- ✅ Analyzer interface + registry + sequential pipeline with per-analyzer status
- ✅ Cancellation signal plumbing, timeouts for executed validators, standardized findings

## Phase 3 — Core analyzers

- ✅ Project, imports, dependencies, environment, configuration, quality analyzers

## Phase 4 — Validation engine

- ✅ TypeScript validator, build validator, test discovery + execution (opt-in)
- ✅ Shell-free process management, failure classification

## Phase 5 — Security & advanced

- ✅ Secret detection with redaction, dangerous-pattern rules
- ✅ Architecture (fan-in, oversized, duplicates) & performance heuristics

## Phase 6 — Reporting

- ✅ Terminal, JSON, HTML (standalone), Markdown, GitHub annotations

## Phase 7 — Developer experience

- ✅ Config init, ignore patterns, per-rule overrides, inline suppressions
- ✅ Baselines, changed-file scanning

## Phase 8 — Integrations

- ✅ GitHub Actions: CI workflow, reusable `vibecheck.yml`, annotations, step-summary markdown
- 🟡 Cross-platform CI configured (ubuntu/windows/macos × node 20/22) — pending first green run on GitHub

## Phase 9 — Advanced platform

- ✅ Declarative custom-rules loader (`.vibecheck/rules/*.json`) — shipped + tested (see docs/plugins.md)
- ⬜ VS Code extension, GitHub App, web dashboard — future; engine API is ready
- ⬜ AI-assisted analysis (optional, future) — deliberately absent in v0.1

## Phase 10 — Release preparation

- ✅ Build, `npm pack` contents check (see PROJECT_STATUS.md verification log)
- ✅ Packed-tarball install smoke test
- ✅ Dependency audit clean (0 vulnerabilities) after zod 4 / vitest 5 / vite 8 upgrades
- 🚫 npm publish — requires NPM_TOKEN + maintainer authorization
- 🚫 GitHub Release publication — maintainer action after PR merge
