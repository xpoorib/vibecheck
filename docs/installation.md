# Installation

Requirements: Node.js ≥ 18 (LTS recommended), npm/pnpm/yarn.

## From npm (recommended)

VibeCheck is published on npm as the scoped package [`@xpoorib/vibecheck`](https://www.npmjs.com/package/@xpoorib/vibecheck) (the unscoped name `vibecheck` belongs to an unrelated older project; the installed command is still `vibecheck`).

```bash
npm install -g @xpoorib/vibecheck
vibecheck scan .
```

## From source

```bash
git clone https://github.com/xpoorib/vibecheck.git
cd vibecheck
npm install
npm run build
node dist/cli/index.js --help
```

Link the binary locally if you want `vibecheck` on your PATH:

```bash
npm link   # exposes the "vibecheck" bin from package.json
```

## Verify the installation

```bash
vibecheck --version
vibecheck doctor
```

`doctor` checks Node version, manifest/config presence, source discoverability, project detection, lockfile and git availability.
