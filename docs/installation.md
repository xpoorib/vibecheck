# Installation

Requirements: Node.js ≥ 18 (LTS recommended), npm/pnpm/yarn.

## From source (current release path)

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

## From npm

Not yet published (see PROJECT_STATUS.md). Once published:

```bash
npm install -g @xpoorib/vibecheck
vibecheck scan .
```

## Verify the installation

```bash
vibecheck --version
vibecheck doctor
```

`doctor` checks Node version, manifest/config presence, source discoverability, project detection, lockfile and git availability.
