import { promises as fs } from 'node:fs';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import type { Matcher } from './glob.js';
import { parseJsonTolerant, type ParseResult } from './text.js';

export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function isDirectory(target: string): Promise<boolean> {
  try {
    const stats = await fs.stat(target);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

export async function isFile(target: string): Promise<boolean> {
  try {
    const stats = await fs.stat(target);
    return stats.isFile();
  } catch {
    return false;
  }
}

export async function fileSize(target: string): Promise<number | null> {
  try {
    const stats = await fs.stat(target);
    return stats.isFile() ? stats.size : null;
  } catch {
    return null;
  }
}

export async function readTextFile(
  target: string,
  maxBytes = 2 * 1024 * 1024,
): Promise<string | null> {
  try {
    const stats = await fs.stat(target);
    if (!stats.isFile() || stats.size > maxBytes) return null;
    const buffer = await fs.readFile(target);
    // Very small heuristic to avoid decoding binaries.
    const probe = buffer.subarray(0, Math.min(buffer.length, 8192));
    if (probe.includes(0)) return null;
    return buffer.toString('utf8').replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

export interface JsonFileResult<T> extends ParseResult<T> {
  exists: boolean;
  raw?: string;
}

export async function readJsonFile<T = unknown>(
  target: string,
  maxBytes = 4 * 1024 * 1024,
): Promise<JsonFileResult<T>> {
  const raw = await readTextFile(target, maxBytes);
  if (raw === null) {
    return { ok: false, exists: false, error: { message: 'File is missing or unreadable' } };
  }
  const parsed = parseJsonTolerant<T>(raw);
  return { ...parsed, exists: true, raw };
}

export async function listDirectory(target: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(target, { withFileTypes: true });
  } catch {
    return [];
  }
}

export interface WalkOptions {
  ignore: Matcher;
  /** Hard cap on the number of files collected, as a safety valve. */
  maxFiles?: number;
  maxBytes?: number;
  signal?: AbortSignal;
}

export interface WalkEntry {
  /** Project-relative path using forward slashes. */
  path: string;
  size: number;
  extension: string;
}

export interface WalkResult {
  files: WalkEntry[];
  directories: string[];
  skipped: {
    ignored: number;
    symlinks: number;
    oversized: number;
    limitReached: boolean;
    errors: number;
  };
}

function extensionOf(file: string): string {
  const base = path.posix.basename(file);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

/**
 * Walk a project directory without following symlinks. Paths that match the
 * ignore matcher are pruned to keep scans fast on large repositories.
 *
 * The walker never writes to disk and never throws on unreadable directories.
 */
export async function walkProject(root: string, options: WalkOptions): Promise<WalkResult> {
  const { ignore, maxFiles = 50_000, maxBytes = 8 * 1024 * 1024, signal } = options;
  const files: WalkEntry[] = [];
  const directories: string[] = [];
  const skipped = { ignored: 0, symlinks: 0, oversized: 0, limitReached: false, errors: 0 };

  const queue: string[] = [''];
  while (queue.length > 0) {
    if (signal?.aborted) break;
    const relativeDir = queue.shift()!;
    const absoluteDir = relativeDir === '' ? root : path.join(root, relativeDir);
    let entries: Dirent[];
    try {
      entries = await fs.readdir(absoluteDir, { withFileTypes: true });
    } catch {
      skipped.errors += 1;
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const relativePath =
        relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`.replaceAll('\\', '/');

      if (entry.isSymbolicLink()) {
        skipped.symlinks += 1;
        continue;
      }
      if (entry.isDirectory()) {
        if (ignore(relativePath, true)) {
          skipped.ignored += 1;
          continue;
        }
        directories.push(relativePath);
        queue.push(relativePath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (ignore(relativePath, false)) {
        skipped.ignored += 1;
        continue;
      }
      if (files.length >= maxFiles) {
        skipped.limitReached = true;
        break;
      }
      let size = 0;
      try {
        const stats = await fs.stat(path.join(root, relativePath));
        size = stats.size;
      } catch {
        skipped.errors += 1;
        continue;
      }
      if (size > maxBytes) {
        skipped.oversized += 1;
        continue;
      }
      files.push({ path: relativePath, size, extension: extensionOf(relativePath) });
    }
    if (skipped.limitReached) break;
  }

  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  directories.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { files, directories, skipped };
}

/** Resolve a path inside the project root, rejecting path traversal. */
export function resolveInside(root: string, relativePath: string): string | null {
  const resolved = path.resolve(root, relativePath);
  const normalisedRoot = path.resolve(root);
  const relative = path.relative(normalisedRoot, resolved);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return resolved;
}

/** Find the closest file from a list of candidate names, walking upwards. */
export async function findUp(
  start: string,
  names: readonly string[],
  stop?: string,
): Promise<string | null> {
  let current = path.resolve(start);
  const stopAt = stop ? path.resolve(stop) : path.parse(current).root;
  for (;;) {
    for (const name of names) {
      const candidate = path.join(current, name);
      if (await pathExists(candidate)) return candidate;
    }
    if (current === stopAt) return null;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export async function ensureDirectory(target: string): Promise<void> {
  await fs.mkdir(target, { recursive: true });
}

export async function writeTextFile(target: string, content: string): Promise<void> {
  await ensureDirectory(path.dirname(target));
  await fs.writeFile(target, content, 'utf8');
}
