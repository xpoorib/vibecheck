import path from 'node:path';
import { promises as fsPromises, statSync } from 'node:fs';
import { CODE_EXTENSIONS, DEFAULT_IGNORE_PATTERNS } from './constants.js';
import { createMatcher, type Matcher } from '../utils/glob.js';
import { readTextFile, walkProject, type WalkResult } from '../utils/fs.js';

export interface FileIndexOptions {
  ignore?: readonly string[];
  maxFileSizeKb?: number;
  signal?: AbortSignal;
  maxFiles?: number;
}

/**
 * An immutable snapshot of the project's files.
 *
 * All scanners share one index: it keeps scans fast (a single directory walk)
 * and guarantees that every check sees the same view of the project. File
 * contents are read lazily and cached, and oversized or binary files are never
 * decoded.
 */
export class FileIndex {
  readonly root: string;
  readonly files: readonly string[];
  readonly directories: readonly string[];
  readonly skipped: WalkResult['skipped'];
  readonly maxBytes: number;

  private readonly fileSet: Set<string>;
  private readonly directorySet: Set<string>;
  private readonly sizes: Map<string, number>;
  private readonly cache = new Map<string, string | null>();
  private readonly matcher: Matcher;
  /** Files at the project root that exist but are excluded from scanning. */
  private readonly ignoredTopLevelFiles: Set<string>;
  private readonly topLevelDirectories: Set<string>;

  private constructor(
    root: string,
    walk: WalkResult,
    matcher: Matcher,
    maxBytes: number,
    topLevelFiles: string[],
    topLevelDirectories: string[],
  ) {
    this.root = root;
    this.files = walk.files.map((entry) => entry.path);
    this.directories = walk.directories;
    this.skipped = walk.skipped;
    this.maxBytes = maxBytes;
    this.fileSet = new Set(this.files);
    this.directorySet = new Set(this.directories);
    this.sizes = new Map(walk.files.map((entry) => [entry.path, entry.size]));
    this.matcher = matcher;
    this.ignoredTopLevelFiles = new Set(topLevelFiles.filter((file) => !this.fileSet.has(file)));
    this.topLevelDirectories = new Set(topLevelDirectories);
  }

  static async create(root: string, options: FileIndexOptions = {}): Promise<FileIndex> {
    const maxFileSizeKb = options.maxFileSizeKb ?? 1024;
    const maxBytes = maxFileSizeKb * 1024;
    const matcher = createMatcher([...DEFAULT_IGNORE_PATTERNS, ...(options.ignore ?? [])]);
    const walk = await walkProject(root, {
      ignore: matcher,
      maxBytes,
      maxFiles: options.maxFiles ?? 50_000,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const topLevel = await readTopLevel(root);
    return new FileIndex(root, walk, matcher, maxBytes, topLevel.files, topLevel.directories);
  }

  /** Number of files in the index. */
  get count(): number {
    return this.files.length;
  }

  /**
   * True when a project-relative path exists as a file.
   *
   * Files that are deliberately excluded from scanning (lockfiles, build
   * output) still count as existing, so configuration checks can inspect them.
   */
  has(relativePath: string): boolean {
    const normalised = normaliseRelative(relativePath);
    return this.fileSet.has(normalised) || this.ignoredTopLevelFiles.has(normalised);
  }

  /**
   * True when the path exists as a *file* on disk, even if it is excluded from
   * the index (for example compiled output in `dist/`). Import resolution uses
   * this so an import into ignored output is not reported as missing.
   */
  existsOnDisk(relativePath: string): boolean {
    const normalised = normaliseRelative(relativePath);
    if (normalised === '') return false;
    try {
      return statSync(path.join(this.root, normalised)).isFile();
    } catch {
      return false;
    }
  }

  hasDirectory(relativePath: string): boolean {
    const normalised = normaliseRelative(relativePath).replace(/\/$/, '');
    return this.directorySet.has(normalised) || this.topLevelDirectories.has(normalised);
  }

  isIgnored(relativePath: string, isDirectory = false): boolean {
    return this.matcher(relativePath, isDirectory);
  }

  sizeOf(relativePath: string): number | undefined {
    return this.sizes.get(normaliseRelative(relativePath));
  }

  absolute(relativePath: string): string {
    return path.join(this.root, ...normaliseRelative(relativePath).split('/'));
  }

  /**
   * Read a file as UTF-8 text. Returns `null` for binary, oversized or missing
   * files. Results are cached for the lifetime of the scan.
   */
  async read(relativePath: string): Promise<string | null> {
    const normalised = normaliseRelative(relativePath);
    if (this.cache.has(normalised)) return this.cache.get(normalised) ?? null;
    const text = await readTextFile(this.absolute(normalised), this.maxBytes);
    this.cache.set(normalised, text);
    return text;
  }

  /** Read and cache many files in a bounded-parallel manner. */
  async readMany(paths: readonly string[], concurrency = 16): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, Math.max(1, paths.length)) },
      async () => {
        for (;;) {
          const index = cursor;
          cursor += 1;
          if (index >= paths.length) return;
          const relativePath = paths[index]!;
          const text = await this.read(relativePath);
          if (text !== null) result.set(normaliseRelative(relativePath), text);
        }
      },
    );
    await Promise.all(workers);
    return result;
  }

  /** All source files (`.ts`, `.tsx`, `.js`, `.vue`, ...) in the index. */
  sourceFiles(): string[] {
    return this.files.filter((file) => CODE_EXTENSIONS.includes(extensionOf(file)));
  }

  /** Count files by lowercase extension, e.g. `{ '.ts': 12 }`. */
  extensionCounts(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const file of this.files) {
      const extension = extensionOf(file);
      counts.set(extension, (counts.get(extension) ?? 0) + 1);
    }
    return counts;
  }

  /** Top-level entries of the project root. */
  topLevelEntries(): string[] {
    const entries = new Set<string>();
    for (const file of this.files) entries.add(file.split('/')[0]!);
    for (const directory of this.directories) entries.add(directory.split('/')[0]!);
    return [...entries].sort();
  }

  /** All files matching a predicate on the relative path. */
  filter(predicate: (relativePath: string, size: number) => boolean): string[] {
    return this.files.filter((file) => predicate(file, this.sizes.get(file) ?? 0));
  }
}

async function readTopLevel(root: string): Promise<{ files: string[]; directories: string[] }> {
  try {
    const entries = await fsPromises.readdir(root, { withFileTypes: true });
    const files: string[] = [];
    const directories: string[] = [];
    for (const entry of entries) {
      if (entry.isFile()) files.push(entry.name);
      else if (entry.isDirectory()) directories.push(entry.name);
    }
    return { files, directories };
  } catch {
    return { files: [], directories: [] };
  }
}

export function extensionOf(relativePath: string): string {
  const base = relativePath.slice(relativePath.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

export function normaliseRelative(relativePath: string): string {
  return relativePath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
}
