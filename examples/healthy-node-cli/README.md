# healthy-node-cli

A small, dependency-free Node.js CLI that turns text into a URL slug. It exists
as a reference project for [VibeCheck](../../README.md): the code is ordinary,
the tests use the built-in test runner, and the repository has the files a public
package needs.

## Usage

```bash
npm start -- "Hello World"
# hello-world

echo "Don't trust the code. Verify it." | npm start
# don-t-trust-the-code-verify-it
```

## Tests

```bash
npm test
```

## Layout

| Path                   | Purpose                   |
| ---------------------- | ------------------------- |
| `bin/slug.js`          | Executable entry point.   |
| `src/args.js`          | Argument parsing.         |
| `src/slugify.js`       | Pure text transformation. |
| `test/slugify.test.js` | Node test runner tests.   |

## License

MIT
