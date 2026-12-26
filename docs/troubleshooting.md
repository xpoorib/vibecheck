# Troubleshooting

**`vibecheck: scan failed: Invalid VibeCheck configuration…`**
Your `.vibecheckrc.json` / `vibecheck.config.json` / `package.json#vibecheck` failed schema validation. Run `vibecheck config` — it prints the same error. Common culprits: misspelled severity in `failOn`, non-positive `timeoutMs`.

**Exit code 1 but "only" low-severity findings shown**
`failOn` is probably set to `low`/`info` in config, or you passed `--fail-on`. Check `vibecheck config`.

**My build/test scripts didn't run**
By design. Execution requires `--execute` (or `allowExecution: true`). VibeCheck never runs project scripts implicitly.

**Import reported unresolved, but it exists**
Check for: path aliases defined in a parent tsconfig (only one `extends` hop is followed), `.js` specifiers in a CommonJS project without the `.ts` sibling, directory imports without an `index.*` file, or files under an ignored/skipped directory (`node_modules`, `dist`, … are never scanned as sources but _are_ resolvable as import targets when they exist on disk via relative paths).

**Lots of findings in generated code**
Add globs to `ignore` in `.vibecheckrc.json`, or generate a baseline: `--write-baseline`.

**`--changed` reports nothing**
It diffs against `git HEAD`; ensure you're in a git repo with changes, or that the findings' files are among the changed set.

**Windows paths**
Reports always use forward-slash relative paths. Execution uses `execFile` without a shell, so `npm`/`pnpm`/`yarn` are resolved via PATH; if a package manager is missing, the validator reports the command failure as a finding rather than crashing the scan.
