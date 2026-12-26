# Plugins & Custom Rules

## Declarative custom rules (shipped)

Drop JSON files into `.vibecheck/rules/` at the project root. Every `*.json` file is loaded on each scan; files may contain an array of rules or an object with a `rules` array.

```json
{
  "rules": [
    {
      "id": "no-var",
      "severity": "low",
      "title": "Avoid 'var' declarations",
      "message": "A 'var' declaration was found; prefer 'const' or 'let'.",
      "pattern": "\\bvar\\s+[A-Za-z_$][A-Za-z0-9_$]*\\s*=",
      "flags": "",
      "files": ["src/**/*.ts"],
      "suggestion": "Replace 'var' with 'const' (or 'let' when reassignment is needed)."
    }
  ]
}
```

| Field        | Required                      | Meaning                                                           |
| ------------ | ----------------------------- | ----------------------------------------------------------------- |
| `id`         | yes                           | Kebab-case rule id; findings appear as `custom/<id>`.             |
| `severity`   | no (`medium`)                 | `critical\|high\|medium\|low\|info`                               |
| `title`      | yes                           | Finding title.                                                    |
| `message`    | no                            | Finding message (defaults to a generic matched-line text).        |
| `pattern`    | yes                           | Regex source, max 500 chars.                                      |
| `flags`      | no (`""`)                     | Only `i`, `m`, `s` allowed.                                       |
| `files`      | no (`[]` = all scanned files) | Glob patterns (`*`, `**`) matched against project-relative paths. |
| `suggestion` | no                            | Suggested fix shown in reports.                                   |

Safety rules:

- **No code execution.** Patterns are data (regexes), validated with zod and compiled with `new RegExp` — there is no `eval`, no `require` of rule files, nothing executable.
- **ReDoS guard.** Patterns with obvious nested quantifiers (`(a+)+`, `(.*)*`) are rejected, patterns are length-capped, and matches per file per rule are capped at 20.
- **Fail-soft.** An invalid rule file produces a `custom-rules/invalid-rule` finding (medium) describing the problem and skips that rule — the scan never crashes because of a bad rule.
- Evidence snippets go through the same secret redaction as every other analyzer.
- Disable the whole analyzer with `"disabledAnalyzers": ["custom-rules"]`, tune any rule's severity via `rules: { "custom/no-var": "info" }`, or suppress single lines with `// vibecheck-disable-next-line custom/no-var`.

This repository dogfoods the feature: `.vibecheck/rules/no-var.json` bans `var` declarations in `src/**/*.ts`.

## Programmatic plugins (library API)

For analyzers that need real logic, the library API accepts a custom analyzer list — this is the supported extension point for embedders (editor extensions, CI wrappers):

```ts
import { runScan } from '@xpoorib/vibecheck';
import type { Analyzer } from '@xpoorib/vibecheck';

const myAnalyzer: Analyzer = {
  id: 'mine',
  name: 'My Analyzer',
  description: '…',
  run(ctx) {
    return { findings: [] };
  },
};

const { report } = await runScan({ root: '.', analyzers: [myAnalyzer] });
```

Untrusted executable plugins are deliberately **not** auto-loaded from disk. If an executable-plugin loader is ever added, it will sit behind an explicit opt-in analogous to `allowExecution`, with the trust model documented here first.
