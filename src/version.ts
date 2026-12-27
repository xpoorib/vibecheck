import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function readPackageVersion(): string {
  try {
    // dist/version.js (built) and src/version.ts (tsx dev) both sit one level
    // below the package root containing package.json.
    const here = dirname(fileURLToPath(import.meta.url));
    const pkgPath = join(here, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: unknown };
    if (typeof pkg.version === 'string' && /^\d+\.\d+\.\d+(?:[-+].*)?$/.test(pkg.version)) {
      return pkg.version;
    }
  } catch {
    /* fall through to the safe default below */
  }
  return '0.0.0';
}

/**
 * Single source of truth is package.json's "version" field. (v0.1.0–v0.1.1
 * shipped a hardcoded constant that drifted from the manifest; deriving it
 * at runtime prevents --version from ever lying again.)
 */
export const VERSION = readPackageVersion();
