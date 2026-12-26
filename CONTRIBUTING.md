# Contributing

Thanks for helping make AI-generated code more trustworthy.

## Setup

```bash
npm install
npm run build
npm test        # vitest — must be green
npm run lint    # eslint — must be green
npm run typecheck
```

## Guidelines

- **Strict TypeScript**, no `any` without justification; keep functions focused and modules small.
- **Evidence-based findings.** New rules need: a fixture that triggers them, a test asserting the finding (and ideally a negative case), redacted evidence, and a confidence level. When in doubt about false positives, lower confidence or narrow the pattern — self-scan noise is a bug (run `node dist/cli/index.js scan .` on this repo).
- **No execution by default.** Anything that runs project code must sit behind `--execute`/`allowExecution` and use `execFile` without a shell.
- **No secrets in reports/tests.** Fixtures must use obviously fake values, and tests assert redaction.
- Keep docs in sync: new rules → `docs/analyzers.md`; new options → `docs/configuration.md` + `docs/cli-reference.md`; behavior changes → `CHANGELOG.md`.
- Conventional-ish commits: `feat:`, `fix:`, `test:`, `docs:`, `chore:`.

## Pull requests

Include: summary, test evidence (command output), known limitations. Don't weaken tests to make CI pass — fix the code or the test's premise, and say which.
