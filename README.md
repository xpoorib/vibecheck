# VibeCheck

**The quality gate for AI-generated code. Scan, test, and validate your AI-built projects before shipping.**

> Don't Trust the Code. Verify It.

AI coding tools make it easy to generate a lot of code, fast. What they don't do is guarantee that the code imports what it thinks it imports, declares the packages it uses, documents its environment, or avoids leaking secrets. **VibeCheck** is an independent, open-source QA layer that examines a project and produces actionable, evidence-based findings — completely locally, with no AI API and no account required.

## Installation

```bash
npm install -g @xpoorib/vibecheck
```

Then scan any project:

```bash
vibecheck scan .
```

> The package is scoped (`@xpoorib/vibecheck`) because the unscoped name `vibecheck` is owned by an unrelated older project on npm. The installed command is still `vibecheck`.

## Quick start

```bash
vibecheck scan .
vibecheck scan --format json          # machine-readable report
vibecheck scan --format html -o report.html
vibecheck scan --ci                   # GitHub Actions annotations + exit code
vibecheck doctor                      # environment sanity checks
vibecheck init                        # create .vibecheckrc.json
```

Exit codes: `0` = no findings at/above the configured threshold (`failOn`, default `high`), `1` = threshold met, `2` = the scan itself failed (bad config, unreadable baseline, …).

## What it checks

| Analyzer                       | Checks                                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **project**                    | Empty/unrecognizable projects, missing manifest                                                                                                                                                                                                              |
| **imports**                    | Unresolved relative imports (incl. NodeNext `.js`→`.ts` mapping), tsconfig path aliases, undeclared bare package imports, circular dependencies                                                                                                              |
| **dependencies**               | Invalid version ranges, duplicate declarations, non-registry sources, installed-vs-declared mismatch, missing lockfile                                                                                                                                       |
| **environment**                | `process.env.*` / `import.meta.env.*` references vs `.env.example` documentation, `.env` not gitignored. **Real `.env` values are never read.**                                                                                                              |
| **security**                   | Hardcoded secrets (AWS keys, private keys, tokens, passwords), `eval`, `Function` constructor, interpolated shell commands, disabled TLS verification, `innerHTML`, plaintext HTTP, path-traversal heuristics. Secret values are redacted from every report. |
| **quality**                    | Unused imports, `console.log`, `debugger`, empty catch blocks, TODO/FIXME, `@ts-ignore` suppressions, broad `eslint-disable`                                                                                                                                 |
| **configuration**              | Malformed `package.json`/JSON, `strict: false`, missing tsconfig, path-alias targets that don't exist                                                                                                                                                        |
| **architecture**               | Oversized files, high fan-in coupling, exact duplicate files                                                                                                                                                                                                 |
| **performance**                | Large files, `await` inside loops, catastrophic-regex heuristics (static only — not benchmarks)                                                                                                                                                              |
| **typescript / build / tests** | Optional execution of `tsc --noEmit`, the `build` script and the `test` script — **only with explicit `--execute`** (or `allowExecution: true`). Scripts are never run implicitly.                                                                           |

## Supported projects

JavaScript / TypeScript (ESM and CommonJS), JSX/TSX, JSON, Vue and Svelte single-file components (discovery + basic scanning). Project detection recognizes React, Next.js, Vue, Nuxt, Vite, Angular, Svelte, Express and NestJS from dependencies and config files. Detection ≠ deep framework-aware analysis: VibeCheck currently does static analysis at the module/config level, not framework-semantics level.

## Configuration

Run `vibecheck init` or create `.vibecheckrc.json` (also `vibecheck.config.json`, or a `"vibecheck"` key in `package.json`):

```json
{
  "ignore": ["generated/**"],
  "disabledAnalyzers": ["performance"],
  "failOn": "high",
  "allowExecution": false,
  "timeoutMs": 120000,
  "maxFileLines": 1000,
  "maxFanIn": 25,
  "rules": { "quality/console-log": "info" }
}
```

See [docs/configuration.md](docs/configuration.md).

## CI usage

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 20 }
- run: npm ci
- run: npm run build
- run: node dist/cli/index.js scan . --ci --format github
```

Or use the reusable workflow in `.github/workflows/vibecheck.yml` — see [docs/integrations.md](docs/integrations.md). Add `--format markdown` output to your step summary for PR-friendly reports, and `--baseline vibecheck-baseline.json` (+ `--write-baseline`) to adopt VibeCheck on a legacy codebase without failing on pre-existing findings.

## Library API

```ts
import { runScan, renderReport } from '@xpoorib/vibecheck';

const { report } = await runScan({ root: '.' });
console.log(renderReport(report, 'markdown', false));
```

## Security & privacy

VibeCheck is local-first: it reads your project files and writes reports; it never uploads code, never prints secret values (evidence snippets are redacted), never reads real `.env` files, and never executes project scripts without explicit opt-in. See [SECURITY.md](SECURITY.md) and [docs/security.md](docs/security.md). A clean VibeCheck report is **not** a security guarantee.

## Development

```bash
npm install
npm run build        # tsc -> dist/
npm run typecheck
npm run lint
npm test             # vitest: unit + integration + e2e CLI tests
npm run dev -- scan .   # run via tsx without building
```

## Status

v0.1.0 — first working release candidate. See [PROJECT_STATUS.md](PROJECT_STATUS.md) for verified acceptance criteria and [CHANGELOG.md](CHANGELOG.md).

## License

MIT — see [LICENSE](LICENSE).
