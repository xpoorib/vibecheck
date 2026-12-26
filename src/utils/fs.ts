import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export function toPosix(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/');
}
export function rel(root: string, abs: string): string {
  return toPosix(relative(root, abs));
}
export function exists(p: string): boolean {
  try {
    return existsSync(p);
  } catch {
    return false;
  }
}
export function isFile(p: string): boolean {
  try {
    return exists(p) && statSync(p).isFile();
  } catch {
    return false;
  }
}
export function readText(p: string): string {
  return readFileSync(p, 'utf8');
}
export function readJson<T>(p: string): T | null {
  try {
    return JSON.parse(readText(p)) as T;
  } catch {
    return null;
  }
}
export function listDir(p: string): string[] {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
}
export function joinRel(root: string, relPath: string): string {
  return join(root, ...relPath.split('/'));
}

/** Simple glob-ish match: supports `*`, `**`, `?` and literal substrings. */
export function globMatch(pattern: string, path: string): boolean {
  const pat = pattern.replace(/\\/g, '/');
  if (!pat.includes('*') && !pat.includes('?')) {
    return (
      path === pat || path.startsWith(pat.endsWith('/') ? pat : pat + '/') || path.includes(pat)
    );
  }
  const re = new RegExp(
    '^' +
      pat
        .split('**')
        .map((part) =>
          part
            .split('*')
            .map((seg) => seg.replace(/[.+^${}()|[\]\\]/g, '\\$&'))
            .join('[^/]*'),
        )
        .join('.*') +
      '$',
  );
  return re.test(path);
}

export function isIgnored(relPath: string, patterns: string[]): boolean {
  return patterns.some((p) => globMatch(p, relPath));
}
