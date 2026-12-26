# Decisions

## 2026-12-26 — Bootstrap from empty repo; minimal dependency surface

- **Context:** Repository contained only a README. Product spec suggested Commander, Zod, Vitest, ESLint, Prettier, TypeScript.
- **Decision:** Use exactly those (runtime deps: `commander`, `zod` only). File walking, glob matching, import resolution and reporting are hand-rolled on `node:fs`/`node:path` instead of adding `fast-glob`/`chalk`/`ora`/`execa`. Rationale: fewer supply-chain and cross-platform surprises; terminal color is a few ANSI codes gated by TTY/`NO_COLOR`. TypeScript itself is a devDependency (the published package ships compiled `dist/`).
- **Consequence:** Import resolution is bespoke — it handles NodeNext `.js`→`.ts` mapping, directory indexes and tsconfig aliases, and deliberately under-reports (no finding) when resolution is ambiguous for bare specifiers.

## 2026-12-26 — No script execution by default

- Validators (`tsc`, `build`, `test`) run only with `--execute` or `allowExecution: true`, via shell-free `execFile` with timeouts. Scanned projects are untrusted (AI-generated); implicit execution would be the product's biggest footgun.

## 2026-12-26 — Security findings are heuristics with confidence levels

- Pattern-based checks (not taint analysis) → every rule carries confidence, redacted evidence, and docs state plainly that a clean report is not a security guarantee. Quote-context guards reduce "the rule table mentions eval()" false positives.

## 2026-12-26 — Baselines keyed on normalized message signatures

- Line numbers shift as code evolves; signatures use rule + file + normalized message so baselines survive refactors that don't change the finding itself.

## 2026-12-26 — Plugin loader deferred; analyzer interface is the seam

- `runScan({ analyzers })` is public API now; a declarative-rules directory (`.vibecheck/rules/`) is designed but inert until the loader ships. No auto-loading of executable plugins — trust model documented in `docs/plugins.md`.
