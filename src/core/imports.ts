import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { toPosix } from '../utils/fs.js';

export interface ImportRef {
  specifier: string;
  line: number;
  column: number;
  importedNames: string[];
  kind: 'static' | 'dynamic' | 'require' | 'export-from';
}

const IMPORT_RE = /\bimport\s+(?:type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
const SIDE_EFFECT_RE = /\bimport\s+['"]([^'"]+)['"]/g;
const EXPORT_FROM_RE =
  /\bexport\s+(?:type\s+)?(?:\*(\s+as\s+\w+)?|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g;
const DYNAMIC_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const REQUIRE_RE = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function lineCol(content: string, index: number): { line: number; column: number } {
  const before = content.slice(0, index);
  const lines = before.split('\n');
  return { line: lines.length, column: (lines[lines.length - 1]?.length ?? 0) + 1 };
}

function parseNames(clause: string): string[] {
  const names: string[] = [];
  const brace = clause.match(/\{([^}]*)\}/);
  if (brace?.[1]) {
    for (const part of brace[1].split(',')) {
      const p = part.trim().replace(/^type\s+/, '');
      if (!p) continue;
      const asMatch = p.match(/^(\w+)\s+as\s+(\w+)$/);
      names.push(asMatch?.[2] ?? p);
    }
  }
  const def = clause
    .replace(/\{[^}]*\}/, '')
    .trim()
    .replace(/,$/, '')
    .trim();
  if (/^\w+$/.test(def)) names.unshift(def);
  const ns = clause.match(/\*\s+as\s+(\w+)/);
  if (ns?.[1]) names.push(ns[1]);
  return names;
}

/**
 * Replace comment characters with spaces (preserving newlines/offsets) so words
 * like "import" inside comments don't produce phantom imports. String contents
 * are kept (specifiers live there); this is a heuristic, not a full lexer.
 */
export function stripComments(src: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const ch = src[i] ?? '';
    const next = src[i + 1] ?? '';
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < src.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export function extractImports(rawContent: string): ImportRef[] {
  const content = stripComments(rawContent);
  const refs: ImportRef[] = [];
  for (const m of content.matchAll(IMPORT_RE)) {
    const pos = lineCol(content, m.index ?? 0);
    refs.push({
      specifier: m[2] ?? '',
      line: pos.line,
      column: pos.column,
      importedNames: parseNames(m[1] ?? ''),
      kind: 'static',
    });
  }
  for (const m of content.matchAll(SIDE_EFFECT_RE)) {
    const pos = lineCol(content, m.index ?? 0);
    refs.push({
      specifier: m[1] ?? '',
      line: pos.line,
      column: pos.column,
      importedNames: [],
      kind: 'static',
    });
  }
  for (const m of content.matchAll(EXPORT_FROM_RE)) {
    const pos = lineCol(content, m.index ?? 0);
    refs.push({
      specifier: m[2] ?? '',
      line: pos.line,
      column: pos.column,
      importedNames: [],
      kind: 'export-from',
    });
  }
  for (const m of content.matchAll(DYNAMIC_RE)) {
    const pos = lineCol(content, m.index ?? 0);
    refs.push({
      specifier: m[1] ?? '',
      line: pos.line,
      column: pos.column,
      importedNames: [],
      kind: 'dynamic',
    });
  }
  for (const m of content.matchAll(REQUIRE_RE)) {
    const pos = lineCol(content, m.index ?? 0);
    refs.push({
      specifier: m[1] ?? '',
      line: pos.line,
      column: pos.column,
      importedNames: [],
      kind: 'require',
    });
  }
  refs.sort((a, b) => a.line - b.line);
  return refs;
}

const RESOLVE_EXTS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mts',
  '.cts',
  '.mjs',
  '.cjs',
  '.json',
  '.vue',
  '.svelte',
];

function tryFile(base: string): string | null {
  // NodeNext/TypeScript convention: './foo.js' refers to foo.ts (or foo.tsx / foo.d.ts) on disk.
  const jsMap: Record<string, string[]> = {
    '.js': ['.ts', '.tsx', '.d.ts', '.js'],
    '.mjs': ['.mts', '.mjs'],
    '.cjs': ['.cts', '.cjs'],
  };
  for (const [ext, replacements] of Object.entries(jsMap)) {
    if (base.endsWith(ext)) {
      const stem = base.slice(0, -ext.length);
      for (const r of replacements) {
        const candidate = stem + r;
        try {
          if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
        } catch {
          /* noop */
        }
      }
      // also allow directory index under the stem
      for (const r of replacements) {
        const candidate = join(stem, 'index' + r);
        try {
          if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
        } catch {
          /* noop */
        }
      }
    }
  }
  for (const ext of RESOLVE_EXTS) {
    const candidate = base + ext;
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    } catch {
      /* noop */
    }
  }
  for (const ext of RESOLVE_EXTS.slice(1)) {
    const candidate = join(base, 'index' + ext);
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    } catch {
      /* noop */
    }
  }
  return null;
}

/**
 * Resolve a relative or aliased specifier to an absolute file path, or null.
 * Returns 'external' for bare specifiers, 'alias-unresolved' handled by caller via null + isAlias.
 */
export function resolveSpecifier(
  specifier: string,
  fromFileAbs: string,
  root: string,
  aliases: Record<string, string[]>,
): string | null {
  if (
    specifier.startsWith('./') ||
    specifier.startsWith('../') ||
    specifier === '.' ||
    specifier === '..'
  ) {
    return tryFile(resolve(dirname(fromFileAbs), specifier));
  }
  if (specifier.startsWith('/')) {
    return tryFile(join(root, specifier.slice(1)));
  }
  // alias matching: longest prefix pattern, support single *
  let bestKey: string | null = null;
  for (const key of Object.keys(aliases)) {
    if (matchesAlias(key, specifier) && (!bestKey || key.length > bestKey.length)) bestKey = key;
  }
  if (bestKey) {
    const capture = aliasCapture(bestKey, specifier);
    const targets = aliases[bestKey] ?? [];
    for (const t of targets) {
      const replaced = t.replace('*', capture);
      const found = tryFile(join(root, replaced));
      if (found) return found;
    }
    return null;
  }
  // baseUrl-style: try relative to root
  const fromRoot = tryFile(join(root, specifier));
  return fromRoot;
}

function matchesAlias(pattern: string, spec: string): boolean {
  if (pattern.includes('*')) {
    const [pre, post] = pattern.split('*');
    return spec.startsWith(pre ?? '') && spec.endsWith(post ?? '');
  }
  return spec === pattern || spec.startsWith(pattern + '/');
}
function aliasCapture(pattern: string, spec: string): string {
  if (pattern.includes('*')) {
    const [pre, post] = pattern.split('*');
    return spec.slice((pre ?? '').length, spec.length - (post ?? '').length);
  }
  return spec.slice(pattern.length).replace(/^\//, '');
}

export function isBareSpecifier(spec: string): boolean {
  return !(spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/'));
}

export function packageNameOf(spec: string): string {
  if (spec.startsWith('@')) {
    const parts = spec.split('/');
    return (parts[0] ?? '') + '/' + (parts[1] ?? '');
  }
  return spec.split('/')[0] ?? spec;
}

export function relativePosix(root: string, abs: string): string {
  return toPosix(abs.startsWith(root) ? abs.slice(root.length).replace(/^[/\\]/, '') : abs);
}

export const NODE_BUILTINS = new Set([
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'stream',
  'string_decoder',
  'sys',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
  'test',
  'sea',
]);
