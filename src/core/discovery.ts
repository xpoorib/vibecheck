import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PackageJson, ProjectInfo, SourceFile } from '../types/index.js';
import { exists, listDir, readJson, readText } from '../utils/fs.js';

const FRAMEWORK_DEPS: Array<[string, string[]]> = [
  ['React', ['react']],
  ['Next.js', ['next']],
  ['Vue', ['vue']],
  ['Nuxt', ['nuxt']],
  ['Angular', ['@angular/core']],
  ['Svelte', ['svelte']],
  ['Express', ['express']],
  ['NestJS', ['@nestjs/core']],
  ['Vite', ['vite']],
];

const BUILD_TOOLS: Array<[string, string[]]> = [
  ['Vite', ['vite']],
  ['Webpack', ['webpack']],
  ['esbuild', ['esbuild']],
  ['rollup', ['rollup']],
  ['Parcel', ['parcel']],
  ['Turbo', ['turbo']],
  ['TypeScript', ['typescript']],
];

const TEST_FRAMEWORKS: Array<[string, string[]]> = [
  ['Vitest', ['vitest']],
  ['Jest', ['jest', '@jest/core', 'ts-jest', 'babel-jest']],
  ['Mocha', ['mocha']],
  ['Playwright', ['@playwright/test', 'playwright']],
  ['Cypress', ['cypress']],
];

const CONFIG_HINTS: Array<[string, (files: Set<string>) => string[]]> = [
  ['Next.js', (f) => [...f].filter((x) => /^next\.config\./.test(x))],
  ['Vite', (f) => [...f].filter((x) => /^vite\.config\./.test(x))],
  ['Vitest', (f) => [...f].filter((x) => /^vitest\.config\./.test(x))],
  ['Jest', (f) => [...f].filter((x) => /^jest\.config\./.test(x))],
  ['Angular', (f) => [...f].filter((x) => x === 'angular.json')],
  ['Nuxt', (f) => [...f].filter((x) => /^nuxt\.config\./.test(x))],
];

function stripJsonComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1');
}

export function parseTsConfig(root: string): {
  config: Record<string, unknown> | null;
  aliases: Record<string, string[]>;
  extendsPath: string | null;
} {
  const candidates = ['tsconfig.json', 'tsconfig.base.json'];
  for (const name of candidates) {
    const p = join(root, name);
    if (!exists(p)) continue;
    let raw: unknown = null;
    try {
      raw = JSON.parse(stripJsonComments(readText(p))) as unknown;
    } catch {
      raw = null;
    }
    if (raw && typeof raw === 'object') {
      const cfg = raw as Record<string, unknown>;
      const co = (cfg['compilerOptions'] ?? {}) as Record<string, unknown>;
      const paths = co['paths'];
      const aliases: Record<string, string[]> = {};
      if (paths && typeof paths === 'object') {
        for (const [k, v] of Object.entries(paths as Record<string, unknown>)) {
          if (Array.isArray(v)) aliases[k] = v.filter((x): x is string => typeof x === 'string');
        }
      }
      const ext = typeof cfg['extends'] === 'string' ? (cfg['extends'] as string) : null;
      return { config: cfg, aliases, extendsPath: ext };
    }
  }
  return { config: null, aliases: {}, extendsPath: null };
}

export function discoverProject(root: string, files: SourceFile[]): ProjectInfo {
  const pkg = readJson<PackageJson>(join(root, 'package.json'));
  const rootEntries = new Set(listDir(root));

  const lockfiles: string[] = [];
  let packageManager: ProjectInfo['packageManager'] = 'unknown';
  if (exists(join(root, 'package-lock.json'))) {
    lockfiles.push('package-lock.json');
    packageManager = 'npm';
  }
  if (exists(join(root, 'pnpm-lock.yaml'))) {
    lockfiles.push('pnpm-lock.yaml');
    packageManager = 'pnpm';
  }
  if (exists(join(root, 'yarn.lock')) && !lockfiles.includes('yarn.lock')) {
    lockfiles.push('yarn.lock');
    if (packageManager === 'unknown') packageManager = 'yarn';
  }
  if (exists(join(root, 'bun.lockb'))) lockfiles.push('bun.lockb');

  const deps: Record<string, string> = pkg?.dependencies ?? {};
  const devDeps: Record<string, string> = pkg?.devDependencies ?? {};
  const declared: Record<string, string> = { ...deps, ...devDeps };
  const depNames = new Set(Object.keys(declared));

  const frameworks = new Set<string>();
  for (const [name, keys] of FRAMEWORK_DEPS)
    if (keys.some((k) => depNames.has(k))) frameworks.add(name);
  for (const [name, fn] of CONFIG_HINTS) if (fn(rootEntries).length > 0) frameworks.add(name);
  if (
    rootEntries.has('next.config.ts') ||
    rootEntries.has('next.config.mjs') ||
    rootEntries.has('next.config.js')
  )
    frameworks.add('Next.js');

  const buildTools = new Set<string>();
  for (const [name, keys] of BUILD_TOOLS)
    if (keys.some((k) => depNames.has(k))) buildTools.add(name);
  if ([...rootEntries].some((x) => /^vite\.config\./.test(x))) buildTools.add('Vite');
  if ([...rootEntries].some((x) => /^webpack\.config\./.test(x))) buildTools.add('Webpack');
  if (rootEntries.has('tsconfig.json')) buildTools.add('TypeScript');

  const testFrameworks = new Set<string>();
  for (const [name, keys] of TEST_FRAMEWORKS)
    if (keys.some((k) => depNames.has(k))) testFrameworks.add(name);
  if (pkg?.scripts?.['test'] && /node --test|node:test/.test(pkg.scripts['test']))
    testFrameworks.add('Node.js test runner');
  if (files.some((f) => /(^|\/)(vitest|jest)\.config\./.test(f.relPath))) {
    if (files.some((f) => /vitest\.config\./.test(f.relPath))) testFrameworks.add('Vitest');
    if (files.some((f) => /jest\.config\./.test(f.relPath))) testFrameworks.add('Jest');
  }

  const langCounts = new Map<string, number>();
  const extToLang: Record<string, string> = {
    '.ts': 'TypeScript',
    '.tsx': 'TypeScript',
    '.mts': 'TypeScript',
    '.cts': 'TypeScript',
    '.js': 'JavaScript',
    '.jsx': 'JavaScript',
    '.mjs': 'JavaScript',
    '.cjs': 'JavaScript',
    '.json': 'JSON',
    '.vue': 'Vue SFC',
    '.svelte': 'Svelte',
  };
  for (const f of files) {
    const l = extToLang[f.ext];
    if (l) langCounts.set(l, (langCounts.get(l) ?? 0) + 1);
  }
  const languages = [...langCounts.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);

  const envExampleFiles: string[] = [];
  for (const n of ['.env.example', '.env.sample', '.env.template', '.env.example.local']) {
    if (exists(join(root, n))) envExampleFiles.push(n);
  }
  // also look one level in files? root only per convention
  const hasEnvFile = exists(join(root, '.env'));
  let gitignoreHasEnv = false;
  const gi = join(root, '.gitignore');
  if (exists(gi)) {
    const txt = readText(gi);
    gitignoreHasEnv = txt
      .split(/\r?\n/)
      .some((l) => /^\.env(\*|\..*)?$/.test(l.trim()) || l.trim() === '.env*');
  }

  let tsAliases: Record<string, string[]> = {};
  let tsConfig: Record<string, unknown> | null = null;
  const parsed = parseTsConfig(root);
  tsConfig = parsed.config;
  tsAliases = parsed.aliases;
  // follow one extends level if no aliases found locally
  if (parsed.extendsPath && Object.keys(tsAliases).length === 0) {
    const extRel = parsed.extendsPath.endsWith('.json')
      ? parsed.extendsPath
      : parsed.extendsPath + '.json';
    const extAbs = join(root, extRel);
    if (existsSync(extAbs)) {
      try {
        const extCfg = JSON.parse(stripJsonComments(readText(extAbs))) as Record<string, unknown>;
        const co = (extCfg['compilerOptions'] ?? {}) as Record<string, unknown>;
        const paths = co['paths'];
        if (paths && typeof paths === 'object') {
          for (const [k, v] of Object.entries(paths as Record<string, unknown>)) {
            if (Array.isArray(v))
              tsAliases[k] = v.filter((x): x is string => typeof x === 'string');
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  const manifests: string[] = [];
  if (pkg) manifests.push('package.json');
  for (const n of ['tsconfig.json', 'angular.json', 'nx.json', 'pnpm-workspace.yaml']) {
    if (rootEntries.has(n)) manifests.push(n);
  }

  return {
    root,
    name: pkg?.name ?? null,
    version: pkg?.version ?? null,
    packageManager,
    packageJson: pkg,
    manifests,
    lockfiles,
    languages,
    frameworks: [...frameworks].sort(),
    buildTools: [...buildTools].sort(),
    testFrameworks: [...testFrameworks].sort(),
    hasTsConfig: tsConfig !== null,
    tsConfig,
    tsConfigPathAliases: tsAliases,
    envExampleFiles,
    hasEnvFile,
    gitignoreHasEnv,
    scripts: pkg?.scripts ?? {},
    declaredDeps: declared,
    fileCount: files.length,
  };
}
