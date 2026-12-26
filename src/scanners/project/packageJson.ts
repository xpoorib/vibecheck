import { isPlainObject, parseJsonTolerant } from '../../utils/text.js';

export interface ManifestEntryPoint {
  /** package.json field that declared it, e.g. `main` or `exports["."]`. */
  field: string;
  /** Normalised path relative to the package root. */
  path: string;
}

export interface PackageManifest {
  exists: boolean;
  valid: boolean;
  raw: string | null;
  json: Record<string, unknown> | null;
  error?: { message: string; line?: number; column?: number };
  name?: string;
  version?: string;
  description?: string;
  private: boolean;
  moduleType?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  workspaces: string[];
  engines: { node?: string; npm?: string };
  packageManager?: string;
  entryPoints: ManifestEntryPoint[];
  bin: Record<string, string>;
  /** Raw `files` field (used for info only). */
  files: string[];
}

function stringRecord(value: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isPlainObject(value)) return result;
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') result[key] = entry;
  }
  return result;
}

function stringArray(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

function normalisePath(value: string): string | null {
  let path = value.trim();
  if (path === '' || path === '.' || path === './') return null;
  if (path.includes('*')) return null;
  if (/^[a-z]+:/i.test(path) && !path.startsWith('./')) return null;
  path = path.replace(/^\.\//, '').replace(/^\/+/, '');
  if (path.startsWith('#')) return null;
  return path;
}

function collectExports(value: unknown, trail: string, output: ManifestEntryPoint[]): void {
  if (typeof value === 'string') {
    const normalised = normalisePath(value);
    if (normalised) output.push({ field: trail, path: normalised });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectExports(entry, `${trail}[${index}]`, output));
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, entry] of Object.entries(value)) {
      collectExports(entry, key.startsWith('.') ? `exports["${key}"]` : `${trail}.${key}`, output);
    }
  }
}

function collectBin(value: unknown): Record<string, string> {
  if (typeof value === 'string') return { default: value };
  return stringRecord(value);
}

/** Parse a package.json file (tolerant of comments, BOM and trailing commas). */
export function parseManifest(raw: string | null): PackageManifest {
  if (raw === null) {
    return {
      exists: false,
      valid: false,
      raw: null,
      json: null,
      private: false,
      scripts: {},
      dependencies: {},
      devDependencies: {},
      peerDependencies: {},
      optionalDependencies: {},
      workspaces: [],
      engines: {},
      entryPoints: [],
      bin: {},
      files: [],
      error: { message: 'package.json is missing' },
    };
  }

  const parsed = parseJsonTolerant<unknown>(raw);
  if (!parsed.ok || !isPlainObject(parsed.value)) {
    return {
      exists: true,
      valid: false,
      raw,
      json: null,
      private: false,
      scripts: {},
      dependencies: {},
      devDependencies: {},
      peerDependencies: {},
      optionalDependencies: {},
      workspaces: [],
      engines: {},
      entryPoints: [],
      bin: {},
      files: [],
      error: parsed.ok
        ? { message: 'package.json must contain a JSON object' }
        : (parsed.error ?? { message: 'package.json could not be parsed' }),
    };
  }

  const json = parsed.value;
  const entryPoints: ManifestEntryPoint[] = [];
  for (const field of ['main', 'module', 'browser', 'types', 'typings'] as const) {
    const value = json[field];
    if (typeof value === 'string') {
      const normalised = normalisePath(value);
      if (normalised) entryPoints.push({ field, path: normalised });
    }
  }
  const bin = collectBin(json.bin);
  for (const [name, value] of Object.entries(bin)) {
    const normalised = normalisePath(value);
    if (normalised) entryPoints.push({ field: `bin["${name}"]`, path: normalised });
  }
  if (json.exports !== undefined) collectExports(json.exports, 'exports', entryPoints);

  const workspaces = stringArray(json.workspaces);
  if (isPlainObject(json.workspaces)) {
    workspaces.push(...stringArray(json.workspaces.packages));
  }

  const engines = isPlainObject(json.engines) ? json.engines : {};
  const uniqueEntryPoints = new Map<string, ManifestEntryPoint>();
  for (const entry of entryPoints) {
    if (!uniqueEntryPoints.has(entry.path)) uniqueEntryPoints.set(entry.path, entry);
  }

  return {
    exists: true,
    valid: true,
    raw,
    json,
    private: json.private === true,
    ...(typeof json.name === 'string' ? { name: json.name } : {}),
    ...(typeof json.version === 'string' ? { version: json.version } : {}),
    ...(typeof json.description === 'string' ? { description: json.description } : {}),
    ...(typeof json.type === 'string' ? { moduleType: json.type } : {}),
    ...(typeof json.packageManager === 'string' ? { packageManager: json.packageManager } : {}),
    scripts: stringRecord(json.scripts),
    dependencies: stringRecord(json.dependencies),
    devDependencies: stringRecord(json.devDependencies),
    peerDependencies: stringRecord(json.peerDependencies),
    optionalDependencies: stringRecord(json.optionalDependencies),
    workspaces: [...new Set(workspaces)],
    engines: {
      ...(typeof engines.node === 'string' ? { node: engines.node } : {}),
      ...(typeof engines.npm === 'string' ? { npm: engines.npm } : {}),
    },
    entryPoints: [...uniqueEntryPoints.values()],
    bin,
    files: stringArray(json.files),
  };
}

/** Convenience: all declared runtime + development dependencies. */
export function allDeclaredDependencies(manifest: PackageManifest): Record<string, string> {
  return {
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
    ...manifest.devDependencies,
    ...manifest.dependencies,
  };
}

export function dependencyCount(manifest: PackageManifest): number {
  return Object.keys(allDeclaredDependencies(manifest)).length;
}
