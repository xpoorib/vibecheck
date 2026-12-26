# Architecture

VibeCheck is a small, boring TypeScript program: read files, run a few checks,
build one report. There is no server, no database and no network requirement.

## Design goals

- **Local first.** Everything works offline. The only optional network use is
  `npm audit` and `npm outdated`, both of which can be disabled.
- **Read-only by default.** Scans never write to the project, never install
  packages, never modify source files and never delete anything.
- **Honest findings.** Every finding is either verified on disk or by a tool, or
  clearly labelled as a heuristic. Nothing is guessed.
- **Small modules.** Each scanner is a self-contained unit with a narrow
  interface, which makes behaviour easy to test and reason about.

## Directory layout

```
src/
  cli/            argument parsing, commands, terminal IO
  core/           config, file index, registry, engine, scoring, rule registry
  scanners/       project, imports, dependencies, environment, security, quality
  validators/     build validator
  analyzers/      TypeScript and ESLint integration
  reporters/      terminal, JSON and HTML renderers
  integrations/   GitHub Actions workflow template
  types/          shared report and configuration types
  utils/          fs, exec, glob, semver, text, colour, git helpers
  index.ts        programmatic API
tests/
  fixtures/       intentionally healthy and intentionally broken projects
  unit/           pure functions and parsers
  integration/    complete scans through the engine and CLI
```

## Pipeline

```
argv ─▶ cli/args ─▶ core/config ─▶ core/engine
                                    │
            ┌───────────────────────┼───────────────────────┐
            ▼                       ▼                       ▼
     project scanner        imports → dependencies     quality → security
                                     │                       │
                                     └─────────┬─────────────┘
                                               ▼
                                     validators/build ─▶ analyzers (tsc, eslint)
                                               ▼
                                     core/scoring ─▶ reporters
```

1. **Arguments and configuration.** `cli/args.ts` is a hand-written parser (no
   dependency) that validates flags and produces overrides. `core/config.ts`
   loads and leniently validates the configuration file, then merges
   CLI > config > defaults. Unknown options fail loudly; unknown config keys
   warn.
2. **File index.** `core/fileIndex.ts` walks the project once, applies ignore
   rules and size limits, and caches file contents on demand. Ignored files are
   still known by path so `--ignore` cannot make an import look broken by
   accident.
3. **Project detection.** `scanners/project` detects the language, package
   manager, framework, workspaces, tsconfig and structure, and builds the shared
   `manifest`/`shared` state later checks reuse.
4. **Scanners.** The engine runs the registered scanners in order, passing a
   `ScanContext` with the file index, resolved options, a `CommandRunner` and a
   `Progress` reporter. Each scanner returns a `CheckResult`: status, summary,
   notes, findings and the commands it ran. A scanner that throws becomes an
   `error` result — the run continues.
5. **Scoring.** `core/scoring.ts` converts findings into a 0–100 score with
   severity and confidence weighting, and derives `pass`, `warn`, `fail`.
6. **Reporting.** Reporters are pure functions of a `ScanReport`, so they can be
   tested without touching the filesystem. The CLI decides where output goes.

## Interfaces

```ts
interface Scanner {
  id: string;
  title: string;
  category: Category;
  shouldRun?(ctx: ScanContext): boolean;
  run(ctx: ScanContext): Promise<CheckResult>;
}
```

Scanners are registered in `core/registry.ts`. Adding a scanner means writing one
module, registering it and adding its rules to `core/rules.ts`; the documentation
is generated from that registry (`npm run docs:rules`), so it cannot drift.

## Safety model

| Risk                             | Mitigation                                                                                                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deleting or editing user files   | The codebase only reads files. The only write paths are `--output`/`report.outputDir` and `init`, both explicit.                                                                        |
| Running project scripts silently | Builds run only with `--build` or `build.enabled`; the exact command is printed before it runs and recorded in `execution.commands`.                                                    |
| Installing packages              | Never. There is no install path in the code.                                                                                                                                            |
| Leaking secrets                  | Secret detection operates on matches; the value is replaced with a fixed placeholder before a finding exists. Env files are parsed for keys only. Reports never contain raw env values. |
| Uploading code                   | No upload code. `npm audit` sends package names and versions to the registry, not source.                                                                                               |
| False confidence                 | Every report ends with a disclaimer, and `--format json` includes it as a field. Finding confidence is explicit.                                                                        |
| Hung child processes             | All external commands have a timeout and a kill-tree step (process group on POSIX, `taskkill /T` on Windows). Ctrl+C cancels cleanly with exit code `130`.                              |
| Malformed input                  | Invalid JSON, invalid config and unreadable files produce findings or notes instead of crashes.                                                                                         |

## Cross-platform notes

- Paths are normalised to POSIX before matching and reported relative to the
  scan root.
- Case-insensitive filesystem lookups are simulated so case-mismatched imports
  are caught on macOS/Windows and flagged as confirmed Linux breakage.
- No shell is used for child processes; commands and arguments are passed as an
  array. Windows `.cmd` shims are resolved explicitly.

## Testing strategy

- Unit tests cover the pure pieces: argument parsing, configuration merging,
  glob matching, semver checks, tokenisers, parsers for `tsc`/ESLint/`npm audit`
  output, scoring and reporters.
- Integration tests scan the fixtures in `tests/fixtures`, which cover healthy
  JavaScript, broken TypeScript imports, invalid `package.json`, dependency
  problems, environment gaps, security anti-patterns and a failing build.
- Tests run the compiled output (`dist-test`) with Node's built-in test runner,
  so there is no test framework dependency and the shipped build is what is
  tested.

## Non-goals

VibeCheck is not a runtime security scanner, a dependency firewall, a penetration
test, a linter replacement or an AI code generator. It does not promise that a
clean scan means the code is safe.
