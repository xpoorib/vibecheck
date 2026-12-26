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

/** Simple glob match: double-star-slash = zero or more directories, trailing slash-double-star = everything below, single star = within a segment, `?` = one non-separator char. */
export function globMatch(pattern: string, path: string): boolean {
  const pat = pattern.replace(/\\/g, '/');
  if (!pat.includes('*') && !pat.includes('?')) {
    return path === pat || path.startsWith(pat.endsWith('/') ? pat : pat + '/') || path.includes(pat);
  }
  let re = '';
  let i = 0;
  while (i < pat.length) {
    if (pat.startsWith('**/', i)) {
      re += '(?:.*/)?';
      i += 3;
    } else if (pat.startsWith('/**', i) && i + 3 === pat.length) {
      re += '(?:/.*)?';
      i += 3;
    } else if (pat.startsWith('**', i)) {
      re += '.*';
      i += 2;
    } else if (pat[i] === '*') {
      re += '[^/]*';
      i++;
    } else if (pat[i] === '?') {
      re += '[^/]';
      i++;
    } else {
      re += (pat[i] ?? '').replace(/[.+^${}()|[\]\\]/g, '\\$&');
      i++;
    }
  }
  return new RegExp('^' + re + '$').test(path);
}


export function isIgnored(relPath: string, patterns: string[]): boolean {
  return patterns.some((p) => globMatch(p, relPath));
}
