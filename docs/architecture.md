# Architecture

VibeCheck is a CLI (`src/cli`) driving a reusable analysis engine (`src/core`) over a set of analyzers (`src/analyzers`, `src/validators`), with pluggable reporters (`src/reporters`). The same `runScan()` entry point backs the CLI and the library API, so future interfaces (editor extension, GitHub App, dashboard) can reuse it.

## Pipeline

```
scan target ──► loadConfig (zod) ──► scanFiles (walk, skip node_modules/build dirs,
│                                     respect ignore globs, never read .env)
│              discoverProject (package.json, tsconfig+aliases, lockfiles,
│                               frameworks/build-tools/test-framework detection)
│              for each analyzer: run(ctx) -> findings (severity overrides applied)
│              changed-file filter (--changed) → inline suppression filter
│              baseline filter (--baseline)
└──► ScanReport ──► terminal | json | html | markdown | github reporters
```

## Modules

- `src/types` — `Finding`, `Severity`, `ScanContext`, `Analyzer`, `ScanReport`, config types. Every finding carries ruleId, severity, confidence, evidence, suggestion and a stable `signature` for baselines.
- `src/core/config.ts` — zod-validated configuration from `.vibecheckrc.json`, `vibecheck.config.json`, or `package.json#vibecheck`.
- `src/core/scanner.ts` — bounded file discovery (2 MB/file cap, skips `node_modules`, `.git`, `dist`, `build`, `.next`, …).
- `src/core/discovery.ts` — project detection: frameworks (React, Next, Vue, Nuxt, Angular, Svelte, Express, NestJS, Vite), build tools, test frameworks, package manager, tsconfig path aliases (including one `extends` hop).
- `src/core/imports.ts` — import extraction (static/dynamic/require/export-from) and resolution: relative paths, NodeNext `.js`→`.ts/.tsx/.d.ts` mapping, directory indexes, tsconfig aliases, bare-package detection.
- `src/core/engine.ts` — analyzer registry execution with per-analyzer status/duration/error capture, rule severity overrides, inline suppressions (`// vibecheck-disable-next-line <rule>`).
- `src/analyzers/*` — project, imports (+circular detection), dependencies, environment, security, quality, configuration, architecture, performance.
- `src/validators/*` — safe process execution (`execFile`, no shell) for `tsc --noEmit`, build and test scripts, gated behind `--execute` / `allowExecution`.
- `src/reporters/*` — terminal, JSON, standalone HTML, Markdown and GitHub-annotation renderers over the same `ScanReport`.
- `src/security/redact.ts` — secret redaction for evidence snippets.
- `src/core/baseline.ts` — baseline write/load/compare by finding signature.

## Design principles

1. **No execution by default.** Analyzers are static; validators run project scripts only on explicit opt-in.
2. **No secret egress.** Real `.env` files are never read; evidence is redacted; nothing leaves the machine.
3. **Evidence over opinion.** Findings include the offending snippet (redacted), a confidence level and a suggested fix; architectural/performance items are explicitly heuristic.
4. **Deterministic reports.** Findings are sorted by severity then location; signatures are stable for CI baselines.
5. **Zero required services.** No AI API, no account, no network beyond dependency installation.
