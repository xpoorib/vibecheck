# Security policy

VibeCheck is a static analysis tool. It reads project files, runs a small set of
read-only commands (`npm audit`, `tsc`, ESLint and, only with explicit consent,
the project's build script) and writes reports where you ask it to.

## Reporting a vulnerability

Please do not open a public issue for security problems.

Report privately through GitHub's [security advisory
form](https://github.com/xpoorib/vibecheck/security/advisories/new). Include:

- affected version (`vibecheck --version`),
- a description of the issue and its impact,
- a minimal reproduction (a small project or command sequence),
- any suggested fix.

You can expect an acknowledgement within a few days and a status update within
two weeks. Please give us a reasonable window to ship a fix before public
disclosure.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |

Pre-release versions are not supported.

## What VibeCheck does with your code

- It reads file contents in memory. It never uploads code, paths or findings.
- It never writes into the scanned project except for report files you request
  (`--output`, `--format all`, `report.outputDir`) and files created by
  `vibecheck init`.
- It never deletes, moves or edits source files.
- It never installs packages.
- The only network access is `npm audit` (default on when a lockfile exists) and
  `npm outdated` (opt-in). Both send package names and versions to the npm
  registry, as the npm CLI itself does. Disable them with `--no-audit` or by
  leaving `--outdated` off.
- Secret detection stops at the match: the matched value is replaced with a
  fixed placeholder before a finding is created, so reports cannot contain the
  credential. Environment files are parsed for variable names only; values are
  discarded.
- Project build scripts run only when `--build` or `build.enabled` is set. The
  exact command is printed and recorded in the report. If you would not run the
  script yourself, do not pass `--build`.

## Limitations you should know about

VibeCheck is not a security guarantee:

- It cannot prove the absence of vulnerabilities, and a clean report says so.
- Pattern-based secret detection is best-effort. It will miss credentials that
  do not look like credentials, and it can flag harmless placeholders.
- Heuristic findings are clues for review, not confirmed exploits.
- Dependency vulnerabilities are only reported when a supported audit tool
  returns them. If the audit cannot run, VibeCheck says it could not check
  instead of reporting zero vulnerabilities.

## Handling findings safely

If VibeCheck reports a credential, assume it is leaked: remove it from the
working tree, rotate it with the provider, and remove it from git history if it
was committed. Deleting the line alone is not enough.
