# Security Model

VibeCheck scans untrusted, possibly AI-generated code. This page describes its security posture and limits. See also [SECURITY.md](../SECURITY.md).

## Guarantees

- **Local-first.** Scanning reads files and writes reports on your machine. Nothing is uploaded, and no credentials are required.
- **No default execution.** Project scripts (`build`, `test`, lifecycle hooks) and `tsc` are only run when you pass `--execute` or set `allowExecution: true`. Commands run via `execFile` with an argument array and **no shell**, with a configurable timeout and capped output.
- **Secrets stay secret.**
  - Real `.env` files are never read (only `.env.example`-style files, for key names).
  - Evidence snippets in findings are passed through redaction (assignment values, bearer tokens, well-known token shapes, long opaque literals).
  - A dedicated e2e/unit regression asserts fixture secret values never appear in reports.
- **No mutation.** Scans never modify the scanned project (except reports/baselines you explicitly ask to write, and whatever your own `--execute` scripts do).
- **Bounded work.** File count/size caps, skipped `node_modules`/build directories, per-command timeouts and output caps limit resource abuse from hostile or pathological repos.

## What the security analyzer is — and isn't

It is a set of evidence-based heuristics: known token shapes (AWS keys, GitHub tokens, PEM keys), hardcoded credential assignments, `eval`/`Function`, shell-interpolation, disabled TLS verification, `innerHTML`, plaintext HTTP and path-building patterns. Each finding states a confidence level and redacted evidence, and distinguishes detected patterns from confirmed vulnerabilities.

It is **not** a substitute for dependency vulnerability scanning (`npm audit`, Dependabot), SAST with taint tracking, or human review. A clean VibeCheck report does not mean a project is secure.

## Reporting vulnerabilities in VibeCheck itself

See [SECURITY.md](../SECURITY.md).
