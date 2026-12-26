import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { isIgnored, rel } from '../utils/fs.js';
import type { SourceFile } from '../types/index.js';

export const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.output',
  'coverage',
  '.turbo',
  '.cache',
  'vendor',
  '.venv',
  '__pycache__',
  'target',
  '.svelte-kit',
]);

export const SOURCE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
  '.json',
  '.vue',
  '.svelte',
]);

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function scanFiles(root: string, ignore: string[]): SourceFile[] {
  const out: SourceFile[] = [];
  const walk = (dir: string): void => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      const abs = join(dir, name);
      let st;
      try {
        st = statSync(abs);
      } catch {
        continue;
      }
      const rp = rel(root, abs);
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(name) || isIgnored(rp, ignore) || isIgnored(rp + '/', ignore)) continue;
        walk(abs);
      } else if (st.isFile()) {
        const ext = extname(name).toLowerCase();
        if (!SOURCE_EXTS.has(ext)) continue;
        // never read real .env content (not in ext list anyway); skip huge files
        if (st.size > MAX_FILE_BYTES) continue;
        if (isIgnored(rp, ignore)) continue;
        let content: string;
        try {
          content = readFileSync(abs, 'utf8');
        } catch {
          continue;
        }
        out.push({ absPath: abs, relPath: rp, content, lines: content.split(/\r?\n/), ext });
      }
    }
  };
  walk(root);
  out.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return out;
}
