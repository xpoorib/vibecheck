# Rules reference

Every finding VibeCheck emits has a stable rule id, a default severity and a default
confidence. Use the rule id in `vibecheck.config.json` to silence it (`"off"`) or
re-grade it (for example `"low"`):

```json
{
  "severity": {
    "quality/unused-file": "low",
    "security/generic-secret": "high"
  },
  "ignoreRules": ["quality/todo"]
}
```

Severities are `critical`, `high`, `medium`, `low` and `info`. Confidence is
`confirmed` (directly verified on disk or by a tool), `likely` (strong signal) or
`heuristic` (worth reviewing, not proof). The score weighs each finding by severity
and confidence, so heuristic findings deduct less than confirmed ones.

> This page is generated from the rule registry with `npm run docs:rules`.

## Project

Project detection reads `package.json`, lockfiles and configuration files to work out what kind of project this is. These rules fire when the basic project definition is broken, because every later check depends on it.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `project/invalid-package-json` | critical | confirmed | package.json is not valid JSON |
| `project/missing-package-json` | high | confirmed | No package.json found |
| `project/no-source-files` | medium | confirmed | No source files found |

## Structure

Structure rules compare what the project declares (entry points, TypeScript configuration, ignore files) with what actually exists on disk. They never modify or create files.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `structure/missing-node-modules` | medium | confirmed | Dependencies are not installed |
| `structure/missing-entry-point` | high | confirmed | Declared entry point does not exist |
| `structure/missing-tsconfig` | medium | likely | TypeScript project without tsconfig.json |
| `structure/invalid-tsconfig` | medium | confirmed | tsconfig.json could not be parsed |
| `structure/ts-strict-disabled` | low | likely | TypeScript strict mode is disabled |
| `structure/missing-gitignore-entries` | low | likely | Important .gitignore entries are missing |
| `structure/missing-readme` | info | confirmed | No README found |
| `structure/missing-license` | info | confirmed | No license file found |
| `structure/no-tests` | low | likely | No test setup detected |
| `structure/missing-lockfile` | low | confirmed | No lockfile found |
| `structure/multiple-lockfiles` | low | confirmed | Multiple lockfiles found |
| `structure/node-engine-mismatch` | medium | confirmed | Current Node.js version is outside the declared range |
| `structure/duplicate-routers` | low | likely | Conflicting routing conventions detected |

## Imports

The import analyzer resolves every static `import`, `require()` and re-export against the filesystem and `package.json`. It understands tsconfig path aliases, workspace scopes and bundler conventions, and flags cycles in the module graph.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `imports/unresolved-relative` | high | confirmed | Import cannot be resolved |
| `imports/unresolved-alias` | medium | likely | Path alias import cannot be resolved |
| `imports/missing-package` | high | confirmed | Imported package is not declared |
| `imports/package-not-installed` | high | confirmed | Declared dependency is not installed |
| `imports/unresolved-package` | medium | likely | Package import could not be resolved |
| `imports/case-mismatch` | medium | confirmed | Import path case does not match the file on disk |
| `imports/outside-root` | medium | likely | Import points outside the project |
| `imports/circular` | medium | likely | Circular dependency detected |
| `imports/missing-esm-extension` | medium | likely | Relative ESM import is missing a file extension |
| `imports/scope-mismatch` | low | heuristic | Import crosses package boundaries |

## Dependencies

Dependency checks compare declared versions with installed packages and lockfiles, and relay results from `npm audit` when it is available. VibeCheck never invents vulnerability data: if the audit cannot run, it says so instead of guessing.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `deps/invalid-range` | medium | confirmed | Invalid dependency version range |
| `deps/missing-version` | medium | confirmed | Package has no version |
| `deps/missing-name` | low | confirmed | Package has no name |
| `deps/not-installed` | high | confirmed | Dependency directory is missing |
| `deps/lockfile-out-of-sync` | medium | confirmed | Lockfile does not include a declared dependency |
| `deps/wildcard-range` | low | likely | Dependency uses a wildcard version |
| `deps/local-path` | low | heuristic | Dependency points to a local path |
| `deps/vulnerability` | high | confirmed | Known vulnerability in a dependency |
| `deps/outdated` | low | confirmed | Dependency is behind the latest version |
| `deps/audit-unavailable` | info | confirmed | Vulnerability audit could not run |

## Environment

Environment checks compare the variables your code references with the variables defined in `.env` files and documented in `.env.example`. Variable values are read only to detect names — they are never stored, printed or uploaded.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `env/missing-variable` | medium | likely | Environment variable is never provided |
| `env/undocumented-variable` | low | likely | Environment variable is undocumented |
| `env/unused-variable` | info | likely | Environment variable is declared but unused |
| `env/env-file-committed` | high | confirmed | Environment file is tracked by git |
| `env/env-not-ignored` | medium | likely | Environment files are not ignored by git |
| `env/secret-exposed-to-client` | high | likely | Secret-looking value is exposed to the client bundle |
| `env/invalid-file-syntax` | low | confirmed | Malformed environment file |
| `env/missing-example-file` | low | likely | No .env.example file |

## Security

Security rules look for credential formats and risky code patterns. **Verified** findings match a well-known credential format or an exact API usage; **heuristic** findings are clues that deserve a look, not proof of a vulnerability. Secret values are always redacted before a finding is created.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `security/private-key` | critical | confirmed | Private key material found in source |
| `security/aws-access-key` | critical | confirmed | AWS access key ID found in source |
| `security/github-token` | critical | confirmed | GitHub token found in source |
| `security/stripe-key` | critical | confirmed | Stripe live secret key found in source |
| `security/slack-token` | high | confirmed | Slack token found in source |
| `security/google-api-key` | high | likely | Google API key found in source |
| `security/openai-key` | critical | confirmed | OpenAI API key found in source |
| `security/anthropic-key` | critical | confirmed | Anthropic API key found in source |
| `security/generic-secret` | high | heuristic | Hardcoded credential |
| `security/jwt-token` | medium | heuristic | JSON Web Token found in source |
| `security/dangerous-eval` | medium | likely | Dynamic code evaluation |
| `security/new-function` | medium | likely | Function constructor used to build code |
| `security/child-process-injection` | high | likely | Shell command built from dynamic input |
| `security/dangerous-html` | low | heuristic | HTML injected without sanitisation |
| `security/insecure-http` | low | heuristic | Remote resource loaded over plain HTTP |
| `security/tls-verification-disabled` | high | confirmed | TLS certificate verification disabled |
| `security/weak-hash` | low | heuristic | Weak cryptographic hash |
| `security/wildcard-cors` | low | heuristic | Permissive CORS configuration |
| `security/curl-pipe-shell` | high | heuristic | Script pipes a remote download into a shell |
| `security/aws-secret-key` | critical | heuristic | Possible AWS secret access key |

## Quality

Quality rules highlight the shortcuts that usually survive an AI-assisted rewrite: empty implementations, swallowed errors, unfinished markers, disabled type checking and files nobody imports.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `quality/todo-marker` | info | confirmed | TODO marker |
| `quality/fixme-marker` | low | confirmed | FIXME marker |
| `quality/empty-function` | medium | heuristic | Empty function body |
| `quality/not-implemented` | medium | confirmed | Implementation is missing |
| `quality/swallowed-error` | low | heuristic | Error is swallowed |
| `quality/assignment-in-condition` | medium | likely | Assignment used as a condition |
| `quality/debugger-statement` | low | confirmed | debugger statement left in code |
| `quality/focused-test` | high | confirmed | Focused test skips the rest of the suite |
| `quality/skipped-test` | low | confirmed | Test is disabled |
| `quality/ts-ignore` | low | likely | Type checking is suppressed |
| `quality/unused-file` | low | heuristic | File is not imported anywhere |

## Tooling

When the project has a TypeScript compiler or a local ESLint installation with a configuration, VibeCheck runs them read-only and maps their diagnostics onto the report. TypeScript runs with `--noEmit`; nothing is ever written to disk. These checks are skipped with `--no-tools`.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `typescript/type-error` | high | confirmed | TypeScript type error |
| `typescript/compile-failed` | high | confirmed | TypeScript compilation failed |
| `eslint/error` | medium | confirmed | ESLint error |
| `eslint/warning` | low | confirmed | ESLint warning |
| `eslint/config-error` | medium | confirmed | ESLint could not run |

## Build

The build validator only runs a command you explicitly allow: the declared `build` or `compile` npm script, or `build.command` from the VibeCheck configuration when `--build` is passed. It never installs dependencies and always enforces a timeout.

| Rule | Default severity | Confidence | What it detects |
| --- | --- | --- | --- |
| `build/failed` | critical | confirmed | Build failed |
| `build/timeout` | high | confirmed | Build timed out |

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Scan completed, no finding at or above `--fail-on`. |
| `1` | At least one finding reached the `--fail-on` threshold (default `high`). |
| `2` | Invalid usage, configuration error or internal failure. |
| `130` | Scan cancelled (Ctrl+C). |

## A note on guarantees

A clean report means the enabled checks found nothing to report. It does not mean
the project is secure, correct or ready to ship. VibeCheck deliberately reports
what it can verify locally and stays quiet about everything else.
