import path from 'node:path';
import type { Dirent } from 'node:fs';
import type { FileIndex } from '../../core/fileIndex.js';
import type { ProjectInfo } from '../../types/project.js';
import type { PackageManifest } from '../project/packageJson.js';
import type { TsConfigInfo } from '../project/tsconfig.js';
import type { PackageScopes } from './packageScopes.js';

/** Node.js built-in modules (without the `node:` prefix). */
export const NODE_BUILTINS: ReadonlySet<string> = new Set([
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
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
  'sqlite',
]);

const VIRTUAL_PREFIXES = [
  '#',
  'virtual:',
  'astro:',
  'nuxt:',
  'wxt:',
  'cloudflare:',
  'unplugin:',
  'svelte:',
  'raw:',
  'bun:',
  'deno:',
];

const ASSET_EXTENSIONS = new Set([
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.styl',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.ico',
  '.bmp',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.mp4',
  '.webm',
  '.mp3',
  '.wav',
  '.pdf',
  '.txt',
  '.md',
  '.mdx',
  '.graphql',
  '.gql',
  '.yaml',
  '.yml',
  '.wasm',
  '.glb',
  '.gltf',
]);

const RESOLVE_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.vue',
  '.svelte',
  '.astro',
  '.d.ts',
  ...ASSET_EXTENSIONS,
];

const TS_EXTENSION_SUBSTITUTIONS: Record<string, string[]> = {
  '.js': ['.ts', '.tsx', '.js', '.jsx'],
  '.jsx': ['.tsx', '.jsx'],
  '.mjs': ['.mts', '.mjs'],
  '.cjs': ['.cts', '.cjs'],
};

export interface AliasRule {
  pattern: string;
  replacements: string[];
  /** Directory the replacement paths are relative to ('' = project root). */
  baseDirectory: string;
  source: 'tsconfig' | 'framework';
}

export type UnresolvedReason =
  'relative' | 'alias' | 'package' | 'outside-root' | 'absolute' | 'invalid';

export type ResolutionOutcome =
  | { kind: 'builtin' }
  | { kind: 'virtual'; prefix: string }
  | { kind: 'local'; path: string; caseMismatch?: string; asset: boolean }
  | {
      kind: 'package';
      name: string;
      subpath: string;
      declared: boolean;
      /** `unknown` when node_modules is not installed. */
      installed: 'yes' | 'no' | 'unknown';
      workspace: boolean;
    }
  | {
      kind: 'unresolved';
      reason: UnresolvedReason;
      message: string;
      suggestion?: string;
      attempted: string[];
    };

function stripQuery(specifier: string): string {
  const index = specifier.search(/[?#]/);
  if (index === -1) return specifier;
  return specifier.slice(0, index);
}

function expectedExtension(specifier: string): string | null {
  const match = /(\.[A-Za-z0-9]+)$/.exec(specifier);
  if (!match) return null;
  const extension = match[1]!.toLowerCase();
  return ASSET_EXTENSIONS.has(extension) || RESOLVE_EXTENSIONS.includes(extension)
    ? extension
    : null;
}

export function packageNameOf(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split('/');
  if (specifier.startsWith('@')) {
    return { name: parts.slice(0, 2).join('/'), subpath: parts.slice(2).join('/') };
  }
  return { name: parts[0] ?? specifier, subpath: parts.slice(1).join('/') };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
    }
    previous = current;
  }
  return previous[b.length] ?? Math.max(a.length, b.length);
}

function dirnameOf(relativePath: string): string {
  const index = relativePath.lastIndexOf('/');
  return index === -1 ? '' : relativePath.slice(0, index);
}

function joinRelative(directory: string, relative: string): string {
  const joined = directory === '' ? relative : `${directory}/${relative}`;
  return path.posix.normalize(joined).replace(/^\.\//, '');
}

/** Build alias rules from tsconfig `paths`, `baseUrl` and framework defaults. */
export function buildAliases(tsconfig: TsConfigInfo, project: ProjectInfo): AliasRule[] {
  const aliases: AliasRule[] = [];
  const baseDirectory = '';
  const baseUrl = tsconfig.baseUrl?.replace(/^\.\//, '').replace(/\/$/, '') ?? '';

  if (tsconfig.paths) {
    for (const [pattern, replacements] of Object.entries(tsconfig.paths)) {
      if (replacements.length === 0) continue;
      aliases.push({
        pattern,
        replacements: replacements.map((replacement) =>
          replacement.replace(/^\.\//, '').replace(/^\/+/, ''),
        ),
        baseDirectory: baseUrl,
        source: 'tsconfig',
      });
    }
  }

  const hasFrameworkAlias = (prefix: string) =>
    aliases.some((alias) => alias.pattern.startsWith(prefix));

  const frameworkIds = new Set(project.frameworks.map((framework) => framework.id));

  if (frameworkIds.has('nuxt') || frameworkIds.has('vite') || frameworkIds.has('vue')) {
    if (!hasFrameworkAlias('@/')) {
      aliases.push({ pattern: '@/*', replacements: ['src/*'], baseDirectory, source: 'framework' });
      aliases.push({ pattern: '@/*', replacements: ['*'], baseDirectory, source: 'framework' });
    }
    if (!hasFrameworkAlias('~/')) {
      aliases.push({ pattern: '~/*', replacements: ['src/*'], baseDirectory, source: 'framework' });
      aliases.push({ pattern: '~/*', replacements: ['*'], baseDirectory, source: 'framework' });
    }
  }

  if (frameworkIds.has('sveltekit')) {
    aliases.push({
      pattern: '$lib/*',
      replacements: ['src/lib/*'],
      baseDirectory,
      source: 'framework',
    });
    aliases.push({
      pattern: '$lib',
      replacements: ['src/lib'],
      baseDirectory,
      source: 'framework',
    });
  }

  if (frameworkIds.has('nextjs') || frameworkIds.has('react') || frameworkIds.has('astro')) {
    if (!hasFrameworkAlias('@/')) {
      aliases.push({ pattern: '@/*', replacements: ['src/*'], baseDirectory, source: 'framework' });
      aliases.push({ pattern: '@/*', replacements: ['*'], baseDirectory, source: 'framework' });
    }
  }

  if (baseUrl !== '' && tsconfig.baseUrl !== undefined) {
    aliases.push({ pattern: '*', replacements: ['*'], baseDirectory: baseUrl, source: 'tsconfig' });
  }

  return aliases;
}

export interface ResolverOptions {
  index: FileIndex;
  project: ProjectInfo;
  manifest: PackageManifest;
  tsconfig: TsConfigInfo;
  scopes: PackageScopes;
}

/**
 * Resolves import specifiers against the project file index, tsconfig aliases
 * and installed packages. Pure and synchronous once constructed.
 */
export class ImportResolver {
  private readonly index: FileIndex;
  private readonly scopes: PackageScopes;
  private readonly aliases: AliasRule[];
  private readonly installed: Set<string>;
  private readonly nodeModulesState: 'present' | 'absent';
  private readonly lowercaseIndex: Map<string, string>;
  private readonly sourceFiles: string[];

  private constructor(options: {
    index: FileIndex;
    scopes: PackageScopes;
    aliases: AliasRule[];
    installed: Set<string>;
    nodeModulesState: 'present' | 'absent';
  }) {
    this.index = options.index;
    this.scopes = options.scopes;
    this.aliases = options.aliases;
    this.installed = options.installed;
    this.nodeModulesState = options.nodeModulesState;
    this.lowercaseIndex = new Map(options.index.files.map((file) => [file.toLowerCase(), file]));
    this.sourceFiles = options.index.sourceFiles();
  }

  static async create(options: ResolverOptions): Promise<ImportResolver> {
    const aliases = buildAliases(options.tsconfig, options.project);
    const installed = await listInstalledPackages(options.index, options.scopes);
    return new ImportResolver({
      index: options.index,
      scopes: options.scopes,
      aliases,
      installed,
      nodeModulesState: options.project.hasNodeModules ? 'present' : 'absent',
    });
  }

  get aliasRules(): readonly AliasRule[] {
    return this.aliases;
  }

  /** Resolve one import specifier relative to an importing file. */
  resolve(specifier: string, importer: string): ResolutionOutcome {
    const raw = specifier.trim();
    if (raw === '') {
      return {
        kind: 'unresolved',
        reason: 'invalid',
        message: 'Empty import specifier',
        attempted: [],
      };
    }

    if (
      raw.startsWith('virtual:') ||
      VIRTUAL_PREFIXES.some((prefix) => raw.startsWith(prefix) && prefix !== '#')
    ) {
      return { kind: 'virtual', prefix: raw.split(/[/:]/)[0] ?? raw };
    }

    if (raw.startsWith('node:')) return { kind: 'builtin' };

    const cleaned = stripQuery(raw);
    if (cleaned === '') {
      return {
        kind: 'unresolved',
        reason: 'invalid',
        message: 'Import specifier is empty after removing query parameters',
        attempted: [],
      };
    }

    if (cleaned.startsWith('#')) return { kind: 'virtual', prefix: '#' };

    // Bare Node.js built-ins, including subpaths such as `fs/promises`.
    const bareName = cleaned.split('/')[0] ?? '';
    if (
      NODE_BUILTINS.has(bareName) &&
      (cleaned === bareName || cleaned.startsWith(`${bareName}/`))
    ) {
      return { kind: 'builtin' };
    }

    if (
      cleaned.startsWith('./') ||
      cleaned.startsWith('../') ||
      cleaned === '.' ||
      cleaned === '..'
    ) {
      return this.resolveRelative(cleaned, importer);
    }

    if (cleaned.startsWith('/')) {
      return this.resolveAbsolute(cleaned);
    }

    const aliasOutcome = this.resolveAlias(cleaned, importer);
    if (aliasOutcome) return aliasOutcome;

    return this.resolvePackage(cleaned, importer);
  }

  private resolveRelative(specifier: string, importer: string): ResolutionOutcome {
    const base = joinRelative(dirnameOf(importer), specifier);
    if (base.startsWith('..') || path.posix.isAbsolute(base)) {
      return {
        kind: 'unresolved',
        reason: 'outside-root',
        message: `Import \`${specifier}\` resolves outside the project root.`,
        suggestion:
          'Keep imports inside the repository (or add the external path as a workspace dependency) so builds stay reproducible.',
        attempted: [base],
      };
    }
    const found = this.resolveLocal(base, specifier, importer);
    if (found.path) {
      return {
        kind: 'local',
        path: found.path,
        asset: ASSET_EXTENSIONS.has(path.posix.extname(found.path)),
        ...(found.caseMismatch ? { caseMismatch: found.caseMismatch } : {}),
      };
    }
    return {
      kind: 'unresolved',
      reason: 'relative',
      message: `Cannot resolve \`${specifier}\` from \`${importer}\` — the file does not exist.`,
      ...(found.suggestion ? { suggestion: found.suggestion } : {}),
      attempted: found.attempted,
    };
  }

  private resolveAbsolute(specifier: string): ResolutionOutcome {
    const publicPath = `public${specifier}`;
    if (this.index.has(publicPath)) {
      return { kind: 'local', path: publicPath, asset: true };
    }
    return {
      kind: 'unresolved',
      reason: 'absolute',
      message: `Import \`${specifier}\` is an absolute path and does not exist in \`public/\`.`,
      suggestion:
        'Use a relative path (`./asset.png`) or import from the configured public directory. Absolute filesystem imports break on other machines.',
      attempted: [publicPath],
    };
  }

  private resolveAlias(specifier: string, importer: string): ResolutionOutcome | null {
    let attemptedAlias = false;
    const attempts: string[] = [];
    for (const alias of this.aliases) {
      const patternParts = alias.pattern.split('*');
      const prefix = patternParts[0] ?? '';
      const suffix = patternParts[1] ?? '';
      if (patternParts.length === 2) {
        if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue;
        if (specifier.length < prefix.length + suffix.length) continue;
        const wildcard = specifier.slice(prefix.length, specifier.length - suffix.length);
        for (const replacement of alias.replacements) {
          const target = replacement.replace('*', wildcard);
          const base = joinRelative(alias.baseDirectory, target);
          attemptedAlias = true;
          attempts.push(base);
          const found = this.resolveLocal(base, specifier, importer);
          if (found.path) {
            return {
              kind: 'local',
              path: found.path,
              asset: ASSET_EXTENSIONS.has(path.posix.extname(found.path)),
              ...(found.caseMismatch ? { caseMismatch: found.caseMismatch } : {}),
            };
          }
        }
        continue;
      }
      // Exact alias (no wildcard).
      if (alias.pattern === specifier) {
        for (const replacement of alias.replacements) {
          const base = joinRelative(alias.baseDirectory, replacement);
          attemptedAlias = true;
          attempts.push(base);
          const found = this.resolveLocal(base, specifier, importer);
          if (found.path) {
            return {
              kind: 'local',
              path: found.path,
              asset: ASSET_EXTENSIONS.has(path.posix.extname(found.path)),
              ...(found.caseMismatch ? { caseMismatch: found.caseMismatch } : {}),
            };
          }
        }
      }
    }

    // Common framework conventions, even without tsconfig aliases.
    const conventions: Array<[string, string]> = [
      ['@/', 'src/'],
      ['~/', ''],
      ['~~/', ''],
      ['$lib/', 'src/lib/'],
      ['src/', 'src/'],
    ];
    for (const [prefix, replacement] of conventions) {
      if (!specifier.startsWith(prefix)) continue;
      // `src/...` is only treated as an alias when it actually exists, which
      // avoids shadowing real packages named like that.
      const base = joinRelative('', replacement + specifier.slice(prefix.length));
      attemptedAlias = true;
      attempts.push(base);
      const found = this.resolveLocal(base, specifier, importer);
      if (found.path) {
        return {
          kind: 'local',
          path: found.path,
          asset: ASSET_EXTENSIONS.has(path.posix.extname(found.path)),
          ...(found.caseMismatch ? { caseMismatch: found.caseMismatch } : {}),
        };
      }
      if (prefix === 'src/') {
        // Fall through to package resolution if nothing matched.
        continue;
      }
    }

    if (attemptedAlias || specifier.startsWith('@/') || specifier.startsWith('~/')) {
      const looksLikeAlias =
        specifier.startsWith('@/') ||
        specifier.startsWith('~/') ||
        specifier.startsWith('~~/') ||
        specifier.startsWith('$lib/') ||
        this.aliases.some((alias) => {
          const prefix = alias.pattern.split('*')[0] ?? '';
          return prefix !== '' && specifier.startsWith(prefix);
        });
      if (looksLikeAlias) {
        const suggestion = this.suggestForAlias(specifier, importer);
        return {
          kind: 'unresolved',
          reason: 'alias',
          message: `Alias import \`${specifier}\` does not match any file.`,
          suggestion:
            suggestion ??
            'Check the alias in tsconfig.json / vite.config.ts, or use a relative path. Aliases only work when the bundler and the editor agree on them.',
          attempted: attempts.slice(0, 6),
        };
      }
    }
    return null;
  }

  private resolvePackage(specifier: string, importer: string): ResolutionOutcome {
    const { name, subpath } = packageNameOf(specifier);
    if (name === '' || name === '.' || name === '..') {
      return {
        kind: 'unresolved',
        reason: 'invalid',
        message: `\`${specifier}\` is not a valid module specifier.`,
        attempted: [],
      };
    }
    let declared = this.scopes.dependenciesOf(importer).has(name);
    const workspace = this.scopes.isWorkspacePackage(name);
    if (workspace) declared = true;
    const installed: 'yes' | 'no' | 'unknown' =
      this.nodeModulesState === 'absent'
        ? workspace
          ? 'yes'
          : 'unknown'
        : this.installed.has(name) || workspace
          ? 'yes'
          : 'no';

    if (!declared) {
      const isScopedTypo = name.startsWith('@') && !name.includes('/');
      return {
        kind: 'package',
        name: isScopedTypo ? specifier : name,
        subpath: isScopedTypo ? '' : subpath,
        declared: false,
        installed,
        workspace,
      };
    }

    return { kind: 'package', name, subpath, declared, installed, workspace };
  }

  /**
   * Try a path with extension completion, index files and TS `.js` → `.ts`
   * substitution. Returns the resolved file (or a case-mismatch hint).
   */
  private resolveLocal(
    basePath: string,
    originalSpecifier: string,
    importer: string,
  ): { path?: string; caseMismatch?: string; suggestion?: string; attempted: string[] } {
    const base = basePath.replace(/\/+$/, '');
    const attempted: string[] = [];
    const assetOnly = ASSET_EXTENSIONS.has(expectedExtension(originalSpecifier) ?? '');

    const tryFile = (candidate: string): string | undefined => {
      attempted.push(candidate);
      return this.index.has(candidate) || this.index.existsOnDisk(candidate)
        ? candidate
        : undefined;
    };

    if (base === '' || base === '.') {
      for (const extension of RESOLVE_EXTENSIONS) {
        const candidate = tryFile(`index${extension}`);
        if (candidate) return { path: candidate, attempted };
      }
      return { attempted };
    }

    const extension = path.posix.extname(base).toLowerCase();
    if (
      extension !== '' &&
      (ASSET_EXTENSIONS.has(extension) || RESOLVE_EXTENSIONS.includes(extension))
    ) {
      const direct = tryFile(base);
      if (direct) return { path: direct, attempted };
      // TypeScript-style `.js` imports that actually live in `.ts` files.
      const substitutions = TS_EXTENSION_SUBSTITUTIONS[extension];
      if (substitutions) {
        const stem = base.slice(0, -extension.length);
        for (const alternative of substitutions) {
          const candidate = tryFile(`${stem}${alternative}`);
          if (candidate) return { path: candidate, attempted };
        }
      }
      const caseMatch = this.caseInsensitiveLookup(base);
      if (caseMatch) return { path: caseMatch, caseMismatch: caseMatch, attempted };
      return {
        attempted,
        suggestion: this.suggestForPath(base, importer),
      };
    }

    for (const candidate of RESOLVE_EXTENSIONS) {
      const found = tryFile(`${base}${candidate}`);
      if (found) return { path: found, attempted };
    }
    if (!assetOnly) {
      for (const candidate of RESOLVE_EXTENSIONS) {
        const found = tryFile(`${base}/index${candidate}`);
        if (found) return { path: found, attempted };
      }
    }

    const caseMatch =
      this.caseInsensitiveLookup(base) ??
      RESOLVE_EXTENSIONS.map((candidate) => this.caseInsensitiveLookup(`${base}${candidate}`)).find(
        (value): value is string => value !== undefined,
      );
    if (caseMatch) return { path: caseMatch, caseMismatch: caseMatch, attempted };

    return { attempted, suggestion: this.suggestForPath(base, importer) };
  }

  private caseInsensitiveLookup(relativePath: string): string | undefined {
    const match = this.lowercaseIndex.get(relativePath.toLowerCase());
    return match && match !== relativePath ? match : undefined;
  }

  /** Suggest the closest existing file, relative to the importer. */
  private suggestForPath(basePath: string, importer: string): string | undefined {
    const targetDirectory = dirnameOf(basePath);
    const target = path.posix
      .basename(basePath)
      .replace(/\.[^.]+$/, '')
      .toLowerCase();
    let best: { file: string; distance: number } | undefined;

    const sameDirectory = this.index.files.filter((file) => dirnameOf(file) === targetDirectory);
    const pool = sameDirectory.length >= 5 ? sameDirectory : this.sourceFiles;
    for (const file of pool) {
      const basename = path.posix
        .basename(file)
        .replace(/\.[^.]+$/, '')
        .toLowerCase();
      if (basename === target) {
        best = { file, distance: 0 };
        break;
      }
      const distance = levenshtein(target, basename);
      if (!best || distance < best.distance) best = { file, distance };
    }
    if (!best) return undefined;
    const threshold = Math.max(1, Math.floor(target.length / 2));
    if (best.distance > threshold) return undefined;
    const relative = path.posix.relative(dirnameOf(importer), best.file);
    const withDot = relative.startsWith('.') ? relative : `./${relative}`;
    return `Did you mean \`${withDot}\` (${best.file})?`;
  }

  private suggestForAlias(specifier: string, importer: string): string | undefined {
    const target = path.posix.basename(specifier).toLowerCase();
    let best: { file: string; distance: number } | undefined;
    for (const file of this.sourceFiles) {
      const basename = path.posix
        .basename(file)
        .replace(/\.[^.]+$/, '')
        .toLowerCase();
      const distance = levenshtein(target, basename);
      if (!best || distance < best.distance) best = { file, distance };
    }
    if (!best || best.distance > 3) return undefined;
    const relative = path.posix.relative(dirnameOf(importer), best.file);
    const withDot = relative.startsWith('.') ? relative : `./${relative}`;
    return `Did you mean \`${withDot}\` (${best.file})?`;
  }
}

/** List installed package names from node_modules (top level + scopes). */
async function listInstalledPackages(
  index: FileIndex,
  scopes: PackageScopes,
): Promise<Set<string>> {
  const installed = new Set<string>();
  const { promises: fs } = await import('node:fs');
  const roots = new Set<string>([path.join(index.root, 'node_modules')]);
  for (const { directory } of scopes.allManifests()) {
    roots.add(path.join(index.root, directory, 'node_modules'));
  }
  for (const nodeModules of roots) {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(nodeModules, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (entry.name.startsWith('.')) continue;
      if (entry.name.startsWith('@')) {
        try {
          const scoped = await fs.readdir(path.join(nodeModules, entry.name), {
            withFileTypes: true,
          });
          for (const child of scoped) {
            if (child.isDirectory() || child.isSymbolicLink()) {
              installed.add(`${entry.name}/${child.name}`);
            }
          }
        } catch {
          continue;
        }
        continue;
      }
      installed.add(entry.name);
    }
  }
  return installed;
}
