#!/usr/bin/env node
/**
 * VibeCheck CLI entry point.
 *
 * This file is intentionally tiny: it only loads the compiled CLI and reports
 * a helpful message when the package has not been built yet (for example when
 * the repository is used directly from a git checkout).
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, '..', 'dist', 'cli', 'index.js');

if (!existsSync(entry)) {
  process.stderr.write(
    'VibeCheck is not built yet.\n\n' +
      'If you are running from a git checkout, build it first:\n' +
      '  npm install\n  npm run build\n\n' +
      'If you installed from npm, please reinstall the package.\n',
  );
  process.exit(2);
}

const { main } = await import(entry);
process.exitCode = await main(process.argv.slice(2));
