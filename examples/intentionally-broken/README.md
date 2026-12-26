# intentionally-broken

**Do not copy anything from this directory.** Every file here is deliberately
broken so [VibeCheck](../../README.md) has something honest to report.

Use it to see what a failed scan looks like:

```bash
npx --yes @xpoorib/vibecheck scan examples/intentionally-broken
```

## What is wrong with it?

| Problem                                                     | Why it matters                                     |
| ----------------------------------------------------------- | -------------------------------------------------- |
| `./Helpers` is imported, but the file is `src/helpers.js`   | Fails on Linux CI, works on macOS.                 |
| `./lib/format` does not exist                               | The build will fail.                               |
| `lodash` has the range `latest-ish`                         | Not a valid semver range.                          |
| `express` is declared but not installed                     | `npm install` was never run here.                  |
| High-entropy secret fallback in `src/index.js`              | A credential in source is a leak.                  |
| `eval()` and `innerHTML`                                    | Untrusted input becomes executable code or markup. |
| `rejectUnauthorized: false`                                 | TLS verification is disabled.                      |
| `md5` used to fingerprint values                            | Cryptographically broken.                          |
| `curl ...                                                   | sh`in`postinstall`                                 | Executes unreviewed remote code on install. |
| `fetch('http://...')`                                       | Plain HTTP leaks traffic.                          |
| `TODO` marker and an unused file                            | Incomplete work left in the tree.                  |
| `STRIPE_SECRET_KEY` is used but missing from `.env.example` | Deployments fail at runtime.                       |

The scan is read-only: nothing in this directory is executed unless you pass
`--build` (the build script itself just prints an error and exits 1).
