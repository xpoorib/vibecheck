# Examples

Two small projects used to show what VibeCheck reports. Both are plain
JavaScript with no build step, so they run anywhere Node.js runs.

## `healthy-node-cli`

A zero-dependency CLI that turns text into a URL slug. It has tests, a licence,
a lockfile and a tidy `.gitignore`, and it imports only files that exist.

```bash
node bin/vibecheck.js examples/healthy-node-cli
```

It scans cleanly: every check passes, the build step is skipped because no build
script is declared, and the score is 100/100. That is the intended "no issues
found" experience — and the report still says a clean scan is not proof of
correctness or security.

You can run the example itself:

```bash
cd examples/healthy-node-cli
npm test
npm start -- "Hello World"
```

## `intentionally-broken`

A deliberately bad Express service. Nothing in it should be copied: it contains
an unresolved import, a case-mismatched import, an invalid dependency range, a
hardcoded credential fallback, `eval`, `innerHTML`, disabled TLS verification,
MD5 hashing, a `curl | sh` install script, plain HTTP and an undocumented
environment variable.

```bash
node bin/vibecheck.js examples/intentionally-broken
```

Expect a failing scan with findings across imports, dependencies, environment,
security and quality, and a score in the "risky" range. Add `--verbose` to see
the evidence for each finding, or `--format html` to open the full report in a
browser.

The directory is excluded from VibeCheck's own repository scan (see the root
`vibecheck.config.json`), because a quality gate that scans intentionally broken
fixtures would always fail. The test suite covers these same cases in
`tests/fixtures`.

## Running VibeCheck against the examples

From the repository root, after `npm run build`:

```bash
node bin/vibecheck.js examples/healthy-node-cli --no-tools --no-audit
node bin/vibecheck.js examples/intentionally-broken --format html --output /tmp/broken.html --fail-on none
```
