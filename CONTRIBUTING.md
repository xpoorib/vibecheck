# Contributing to VibeCheck

Thanks for taking the time to help. This guide covers the workflow, the code
conventions and what a good change looks like.

## Before you start

- For a bug, open an issue with the smallest project that reproduces it, the
  command you ran, the output of `vibecheck doctor`, and the version
  (`vibecheck --version`).
- For a new rule or a new check, open an issue first. Rules are part of the
  public contract: they need a stable id, a sensible default severity, a
  confidence level, tests and documentation.
- For anything security-related, follow [SECURITY.md](SECURITY.md) instead of
  opening a public issue.

## Development setup

```bash
git clone https://github.com/xpoorib/vibecheck.git
cd vibecheck
npm ci
npm run build
npm test
```

Requirements: Node.js 18.18 or newer and npm 9 or newer. There are no runtime
dependencies and no native modules.

### Useful commands

| Command                                   | What it does                                                    |
| ----------------------------------------- | --------------------------------------------------------------- |
| `npm run build`                           | Compile `src/` to `dist/`.                                      |
| `npm run dev`                             | Watch mode for the build.                                       |
| `npm run typecheck`                       | `tsc --noEmit` with the strict config.                          |
| `npm test`                                | Build, compile tests to `dist-test/`, run the Node test runner. |
| `npm run test:only`                       | Re-run tests without rebuilding.                                |
| `npm run lint` / `npm run lint:fix`       | ESLint over the repository.                                     |
| `npm run format` / `npm run format:check` | Prettier.                                                       |
| `npm run selfcheck`                       | Run VibeCheck on its own source.                                |
| `npm run docs:rules`                      | Regenerate `docs/rules.md` from the rule registry.              |
| `node bin/vibecheck.js <path>`            | Run the CLI from a build.                                       |

## Project layout

```
src/cli/          argument parsing, commands, terminal IO
src/core/         config, file index, engine, scoring, rule registry
src/scanners/     one directory per check
src/validators/   build validator
src/analyzers/    tsc and ESLint integrations
src/reporters/    terminal, JSON, HTML
src/integrations/ GitHub Actions workflow template
src/types/        shared types (findings, project, config, context)
src/utils/        fs, exec, glob, semver, text, git, colour
tests/unit/       pure functions and parsers
tests/integration/ full scans, CLI behaviour, fixtures
tests/fixtures/   small real projects, healthy and deliberately broken
docs/             user and maintainer documentation
examples/         runnable example projects
```

## Adding a rule

1. Add the rule to `src/core/rules.ts` with a stable id, default severity,
   confidence, category, title and a `docs` anchor.
2. Emit it with `createFinding()` from the scanner that owns the category.
   Include `file`, `line` (1-based), a message that explains _why_, a concrete
   suggestion and, where useful, short evidence.
3. Add a fixture or extend an existing one so the rule is exercised end to end.
4. Add unit coverage for the detector and an integration assertion for the rule
   id, severity and file.
5. Run `npm run docs:rules` to regenerate the rule reference.
6. If the rule can be confused with an existing one, explain in the docs how
   they differ.

Rules must never invent data. If something cannot be verified, say so in a note
or skip the check instead of guessing.

## Code conventions

- TypeScript in strict mode; no `any` without a comment explaining why.
- Keep modules small and single-purpose. Scanners expose a `Scanner` object and
  return a `CheckResult`; they do not print.
- Reporters are pure functions of a `ScanReport`.
- Use `node:` prefixed built-ins and `import type` for type-only imports.
- Never shell out through `exec` with a concatenated string: `CommandRunner`
  takes a command and an argument array.
- No new runtime dependencies. If something needs a library, discuss it first.
- Handle every promise and every failure path. An unexpected exception in a
  scanner must not crash the scan.
- Comments explain intent, not syntax; do not leave commented-out code.
- No emoji in source, logs or documentation.

## Tests

- Use the built-in `node:test` runner and `node:assert/strict`.
- Prefer testing behaviour over implementation details.
- Do not hit the network in tests. Audit and outdated checks must be exercised
  through their parsers, not by running npm.
- Fixtures live in `tests/fixtures/` and are excluded from Prettier, from the
  repository's own scan and from lint rules that assume valid input. Keep them
  small and give each one a README explaining what it demonstrates.
- If a fix changes a message that a test asserts, update the test deliberately —
  never loosen an assertion just to make it pass.

Run `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check`
before pushing. CI runs the same commands on Linux, macOS and Windows with
Node.js 18, 20 and 22.

## Documentation

- User-facing behaviour changes need a docs update: `README.md`, `docs/cli.md`,
  `docs/configuration.md`, `docs/ci.md` or `docs/rules.md`.
- Keep `CHANGELOG.md` up to date under the `Unreleased` heading. Use the
  categories already in the file.
- Examples must be runnable. If you add one, run VibeCheck against it and make
  sure the README describes the real output.

## Commit messages

Short, imperative, scoped when useful:

```
scanners(imports): report missing ESM extensions
docs: document the JSON report keys
fix(cli): do not colour JSON output
```

Explain the _why_ in the body when a change is not obvious.

## Pull requests

- One logical change per pull request.
- Describe the problem, the change and how you verified it. Include before/after
  output for user-visible changes.
- Link the issue it closes.
- Keep the diff focused; unrelated formatting changes make review harder.
- A maintainer will review and may ask for tests or documentation before merge.

## Releasing (maintainers)

1. Update `CHANGELOG.md` and `package.json` with the new version, keeping
   `src/version.ts` in sync (a test enforces this).
2. Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run selfcheck`.
3. Commit, tag `vX.Y.Z`, and push the tag.
4. The release workflow publishes to npm with provenance and creates a GitHub
   release from the changelog.

## License

By contributing you agree that your contributions are licensed under the MIT
License (see [LICENSE](LICENSE)).
