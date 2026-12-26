# Plugin Architecture (Design)

Status: **interfaces defined, loader not shipped in v0.1.**

The analyzer contract in `src/types/index.ts` is the plugin seam:

```ts
interface Analyzer {
  id: string;
  name: string;
  description: string;
  run(ctx: ScanContext): Promise<AnalyzerResult> | AnalyzerResult;
}
```

`runScan({ root, analyzers })` already accepts a custom analyzer list (used by the test-suite and embeddable by library consumers), and rule severity overrides + `disabledAnalyzers` give configuration-level control without code changes.

Planned (see PROJECT_STATUS.md): a `.vibecheck/rules/` directory of declarative JSON matchers (regex + message + severity) — no arbitrary code execution — plus an opt-in, explicitly-trusted JS plugin loader guarded by an `allowExecution`-style permission flag. Untrusted executable plugins are deliberately **not** auto-loaded.
