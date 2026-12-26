import { isPlainObject, parseJsonTolerant } from '../../utils/text.js';
import type { FileIndex } from '../../core/fileIndex.js';

export interface LockfileInfo {
  file: string;
  /** `npm` | `pnpm` | `yarn` | `bun` | `unknown` */
  format: string;
  /** Package names found in the lockfile. */
  packages: Set<string>;
  /** True when parsing was complete enough to trust for consistency checks. */
  reliable: boolean;
  /** Number of package entries parsed. */
  count: number;
  notes: string[];
}

function nameFromPath(path: string): string | null {
  const index = path.lastIndexOf('node_modules/');
  if (index === -1) return null;
  const rest = path.slice(index + 'node_modules/'.length);
  if (rest === '') return null;
  return rest;
}

function parsePackageLock(raw: string, file: string): LockfileInfo {
  const result: LockfileInfo = {
    file,
    format: 'npm',
    packages: new Set(),
    reliable: false,
    count: 0,
    notes: [],
  };
  const parsed = parseJsonTolerant<Record<string, unknown>>(raw);
  if (!parsed.ok || !isPlainObject(parsed.value)) {
    result.notes.push('Lockfile could not be parsed as JSON.');
    return result;
  }
  const json = parsed.value;

  // npm v2/v3: "packages": { "node_modules/foo": {...} }
  if (isPlainObject(json.packages)) {
    for (const key of Object.keys(json.packages)) {
      if (key === '') continue;
      const name = nameFromPath(key);
      if (name) {
        result.packages.add(name);
        result.count += 1;
      }
    }
    result.reliable = true;
  }

  // npm v1: nested "dependencies"
  const walkV1 = (dependencies: unknown): void => {
    if (!isPlainObject(dependencies)) return;
    for (const [name, value] of Object.entries(dependencies)) {
      result.packages.add(name);
      result.count += 1;
      if (isPlainObject(value) && value.dependencies) walkV1(value.dependencies);
    }
  };
  if (isPlainObject(json.dependencies)) {
    walkV1(json.dependencies);
    result.reliable = true;
  }

  if (!result.reliable) {
    result.notes.push('Lockfile has an unexpected structure.');
  }
  return result;
}

/** Extract package names from pnpm-lock.yaml without a YAML parser. */
function parsePnpmLock(raw: string, file: string): LockfileInfo {
  const result: LockfileInfo = {
    file,
    format: 'pnpm',
    packages: new Set(),
    reliable: false,
    count: 0,
    notes: [],
  };
  const lines = raw.split(/\r?\n/);
  let section: 'none' | 'packages' | 'importers' = 'none';
  let currentImporter = '';
  let importersSeen = 0;

  for (const line of lines) {
    if (/^\S/.test(line)) {
      if (/^packages:/.test(line)) section = 'packages';
      else if (/^importers:/.test(line)) section = 'importers';
      else if (!/^\s*(#|$)/.test(line)) section = 'none';
      continue;
    }
    if (section === 'packages') {
      const match = /^\s{2}'?\/?((?:@[^/@\s]+(?:\/[^@\s(]+)?|[^@\s(/:]+))@/.exec(line);
      if (match?.[1]) {
        result.packages.add(match[1]);
        result.count += 1;
      }
      continue;
    }
    if (section === 'importers') {
      const importerMatch = /^\s{2}(\S.*):\s*$/.exec(line);
      if (importerMatch?.[1]) {
        currentImporter = importerMatch[1];
        importersSeen += 1;
        continue;
      }
      const dependencyMatch = /^\s{6}'?((?:@[^/@\s]+(?:\/[^@\s:]+)?)|[^@\s:]+)'?:\s*$/.exec(line);
      if (currentImporter !== '' && dependencyMatch?.[1]) {
        result.packages.add(dependencyMatch[1]);
        result.count += 1;
      }
    }
  }

  const hasLockfileVersion = /lockfileVersion:\s*['"]?\d/.test(raw);
  result.reliable = hasLockfileVersion && (result.count > 0 || importersSeen === 0);
  if (!hasLockfileVersion) result.notes.push('Unrecognised pnpm lockfile format.');
  return result;
}

/** Extract package names from yarn.lock (classic and berry). */
function parseYarnLock(raw: string, file: string): LockfileInfo {
  const result: LockfileInfo = {
    file,
    format: 'yarn',
    packages: new Set(),
    reliable: false,
    count: 0,
    notes: [],
  };
  const headerPattern = /^(?!\s|#|$)(.+):\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = headerPattern.exec(raw)) !== null) {
    const header = (match[1] ?? '').trim();
    if (header === '__metadata') continue;
    for (const part of header.split(/,\s*/)) {
      const specifier = part.trim().replace(/^"|"$/g, '');
      if (specifier === '') continue;
      const at = specifier.lastIndexOf('@');
      if (at <= 0) continue;
      const name = specifier.slice(0, at);
      if (name === '' || name.startsWith('__')) continue;
      result.packages.add(name);
      result.count += 1;
    }
  }
  const hasMetadata = /__metadata:/.test(raw);
  result.reliable = hasMetadata || result.count > 0;
  return result;
}

/** Best-effort lockfile reader. Never throws. */
export async function readLockfile(index: FileIndex, file: string): Promise<LockfileInfo | null> {
  const raw = await index.read(file);
  if (raw === null) return null;
  const name = file.toLowerCase();
  if (name.endsWith('package-lock.json') || name.endsWith('npm-shrinkwrap.json')) {
    return parsePackageLock(raw, file);
  }
  if (name.endsWith('pnpm-lock.yaml')) return parsePnpmLock(raw, file);
  if (name.endsWith('yarn.lock')) return parseYarnLock(raw, file);
  if (name.endsWith('.lockb')) {
    return {
      file,
      format: 'bun',
      packages: new Set(),
      reliable: false,
      count: 0,
      notes: ['Binary bun lockfile cannot be inspected without Bun.'],
    };
  }
  return {
    file,
    format: 'unknown',
    packages: new Set(),
    reliable: false,
    count: 0,
    notes: [`Unrecognised lockfile format: ${file}`],
  };
}
