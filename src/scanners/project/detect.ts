import path from 'node:path';
import {
  CONVENTIONAL_ENTRY_DIRS,
  FRAMEWORK_SIGNATURES,
  LANGUAGE_BY_EXTENSION,
  LOCKFILES,
  TEST_FRAMEWORKS,
} from '../../core/constants.js';
import type { FileIndex } from '../../core/fileIndex.js';
import { extensionOf } from '../../core/fileIndex.js';
import type {
  FrameworkInfo,
  LanguageStat,
  PackageManagerInfo,
  ProjectInfo,
} from '../../types/project.js';
import { isDirectory, pathExists } from '../../utils/fs.js';
import { parseManifest, type PackageManifest } from './packageJson.js';

const CONFIG_FILE_CANDIDATES: readonly string[] = [
  'tsconfig.json',
  'jsconfig.json',
  'next.config.js',
  'next.config.mjs',
  'next.config.ts',
  'vite.config.ts',
  'vite.config.js',
  'vite.config.mjs',
  'webpack.config.js',
  'webpack.config.ts',
  'rollup.config.js',
  'rollup.config.mjs',
  'esbuild.config.js',
  'tsup.config.ts',
  'babel.config.js',
  'babel.config.json',
  '.babelrc',
  '.babelrc.json',
  'swc.config.js',
  '.swcrc',
  'postcss.config.js',
  'postcss.config.mjs',
  'tailwind.config.js',
  'tailwind.config.ts',
  'tailwind.config.mjs',
  'nuxt.config.ts',
  'nuxt.config.js',
  'svelte.config.js',
  'astro.config.mjs',
  'astro.config.ts',
  'remix.config.js',
  'angular.json',
  'turbo.json',
  'nx.json',
  'lerna.json',
  'pnpm-workspace.yaml',
  'docker-compose.yml',
  'docker-compose.yaml',
  'Dockerfile',
  'vercel.json',
  'netlify.toml',
  'prisma/schema.prisma',
  'vitest.config.ts',
  'vitest.config.js',
  'jest.config.js',
  'jest.config.ts',
  'jest.config.mjs',
  'playwright.config.ts',
  'cypress.config.ts',
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  'eslint.config.js',
  'eslint.config.mjs',
  '.prettierrc',
  'prettier.config.js',
];

const CONVENTIONAL_ENTRY_FILES: readonly string[] = [
  'index.js',
  'index.mjs',
  'index.ts',
  'src/index.js',
  'src/index.ts',
  'src/index.tsx',
  'src/main.ts',
  'src/main.tsx',
  'src/app.ts',
  'src/server.ts',
  'src/server.js',
  'server.js',
  'server.ts',
  'app.js',
  'app.ts',
  'main.js',
  'main.py',
];

const ENV_FILE_NAMES = ['.env', '.env.local', '.env.development', '.env.production', '.env.test'];
const ENV_EXAMPLE_NAMES = ['.env.example', '.env.sample', '.env.template', '.env.dist'];

export interface DetectOptions {
  root: string;
  displayRoot: string;
  files: FileIndex;
}

export interface DetectionResult {
  project: ProjectInfo;
  manifest: PackageManifest;
}

function languageStats(files: FileIndex): LanguageStat[] {
  const counts = new Map<string, { name: string; files: number }>();
  let considered = 0;
  for (const file of files.files) {
    const extension = extensionOf(file);
    const language = LANGUAGE_BY_EXTENSION[extension];
    if (!language) continue;
    // Lockfiles and generated report artefacts are not interesting.
    const base = path.posix.basename(file);
    if (base.endsWith('.lock') || base.startsWith('vibecheck-report')) continue;
    considered += 1;
    const current = counts.get(language.id);
    if (current) current.files += 1;
    else counts.set(language.id, { name: language.name, files: 1 });
  }
  return [...counts.entries()]
    .map(([id, stat]) => ({
      id,
      name: stat.name,
      files: stat.files,
      percentage: considered === 0 ? 0 : Math.round((stat.files / considered) * 1000) / 10,
    }))
    .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));
}

function detectFrameworks(files: FileIndex, manifest: PackageManifest): FrameworkInfo[] {
  const declared = new Map<string, string>([
    ...Object.entries(manifest.dependencies),
    ...Object.entries(manifest.devDependencies),
    ...Object.entries(manifest.peerDependencies),
    ...Object.entries(manifest.optionalDependencies),
  ]);
  const present = new Set(files.files);
  const frameworks: FrameworkInfo[] = [];
  for (const signature of FRAMEWORK_SIGNATURES) {
    const packageName = signature.packages.find((candidate) => declared.has(candidate));
    const configFile = signature.configFiles?.find((file) => present.has(file));
    if (!packageName && !configFile) continue;
    const version = packageName ? declared.get(packageName) : undefined;
    frameworks.push({
      id: signature.id,
      name: signature.name,
      kind: signature.kind,
      ...(version ? { version } : {}),
    });
  }
  return frameworks;
}

function detectPackageManagers(
  files: FileIndex,
  manifest: PackageManifest,
): { managers: PackageManagerInfo[]; lockfiles: string[] } {
  const lockfiles = LOCKFILES.filter((lockfile) => files.has(lockfile.file)).map(
    (lockfile) => lockfile.file,
  );
  const managers = new Map<PackageManagerInfo['id'], PackageManagerInfo>();
  for (const lockfile of LOCKFILES) {
    if (!files.has(lockfile.file)) continue;
    const existing = managers.get(lockfile.manager);
    managers.set(lockfile.manager, {
      id: lockfile.manager,
      name: lockfile.name,
      detected: true,
      evidence: existing?.evidence ? `${existing.evidence}, ${lockfile.file}` : lockfile.file,
    });
  }

  if (manifest.packageManager) {
    const [name, version] = manifest.packageManager.split('@');
    if (name === 'npm' || name === 'pnpm' || name === 'yarn' || name === 'bun') {
      const display =
        name === 'yarn' ? 'Yarn' : name === 'pnpm' ? 'pnpm' : name === 'bun' ? 'Bun' : 'npm';
      managers.set(name, {
        id: name,
        name: display,
        detected: true,
        evidence: 'packageManager field',
        ...(version ? { version } : {}),
      });
    }
  }

  if (managers.size === 0 && manifest.exists) {
    managers.set('npm', {
      id: 'npm',
      name: 'npm',
      detected: true,
      evidence: 'package.json without a lockfile',
    });
  }

  return { managers: [...managers.values()], lockfiles };
}

function detectTestFramework(manifest: PackageManifest): string | undefined {
  const declared = new Set([
    ...Object.keys(manifest.devDependencies),
    ...Object.keys(manifest.dependencies),
  ]);
  for (const framework of TEST_FRAMEWORKS) {
    if (framework.packages.some((candidate) => declared.has(candidate))) return framework.name;
  }
  const testScript = manifest.scripts.test ?? '';
  if (/node\s+--test|node:test/.test(testScript)) return 'node:test';
  return undefined;
}

function detectEntryPoints(files: FileIndex, manifest: PackageManifest): string[] {
  const entries = new Set<string>();
  for (const entry of manifest.entryPoints) {
    if (!entry.path.includes('..')) entries.add(entry.path);
  }
  for (const candidate of CONVENTIONAL_ENTRY_FILES) {
    if (files.has(candidate)) entries.add(candidate);
  }
  // Next.js / Nuxt / SvelteKit style app routers.
  const routerCandidates = [
    'app/page.tsx',
    'app/page.jsx',
    'app/layout.tsx',
    'pages/index.tsx',
    'pages/index.jsx',
    'pages/index.js',
    'src/App.tsx',
    'src/App.jsx',
  ];
  for (const candidate of routerCandidates) {
    if (files.has(candidate)) entries.add(candidate);
  }
  return [...entries].sort();
}

export async function detectProject(options: DetectOptions): Promise<DetectionResult> {
  const { root, displayRoot, files } = options;
  const rawManifest = await files.read('package.json');
  const manifest = parseManifest(rawManifest);
  const languages = languageStats(files);
  const frameworks = detectFrameworks(files, manifest);
  const { managers, lockfiles } = detectPackageManagers(files, manifest);

  const codeLanguages = languages.filter((language) =>
    ['typescript', 'javascript', 'vue', 'svelte', 'astro', 'python', 'go', 'rust'].includes(
      language.id,
    ),
  );
  const primaryLanguage = codeLanguages[0]?.name ?? (manifest.valid ? 'JavaScript' : 'Unknown');

  const configFiles = CONFIG_FILE_CANDIDATES.filter((file) => files.has(file));
  const sourceFileCount = files.sourceFiles().length;
  const workspaces = manifest.workspaces;
  const isMonorepo =
    workspaces.length > 0 ||
    files.has('pnpm-workspace.yaml') ||
    files.has('turbo.json') ||
    files.has('nx.json') ||
    files.has('lerna.json');

  const hasEnvFile =
    ENV_FILE_NAMES.some((file) => files.has(file)) ||
    files.files.some((file) =>
      /(^|\/)\.env(\.local|\.development|\.production|\.test)?$/.test(file),
    );
  const hasEnvExample = ENV_EXAMPLE_NAMES.some((file) => files.has(file));
  const hasCi = files.files.some((file) => /^\.github\/workflows\/.+\.ya?ml$/.test(file));
  const hasReadme = files.files.some((file) => /^readme(\.[a-z]+)?$/i.test(file));
  const hasLicense = files.files.some((file) => /^licen[cs]e(\.[a-z]+)?$/i.test(file));
  const hasNodeModules = await isDirectory(path.join(root, 'node_modules'));
  const isGitRepo =
    (await pathExists(path.join(root, '.git'))) ||
    (await pathExists(path.join(root, '..', '.git')));

  const typeScript =
    files.files.some((file) => ['.ts', '.tsx', '.mts', '.cts'].includes(extensionOf(file))) ||
    files.has('tsconfig.json');

  const project: ProjectInfo = {
    root,
    displayPath: displayRoot,
    name: manifest.name ?? path.basename(root),
    ...(manifest.version ? { version: manifest.version } : {}),
    ...(manifest.description ? { description: manifest.description } : {}),
    private: manifest.private,
    primaryLanguage,
    languages,
    frameworks,
    packageManagers: managers,
    buildTools: frameworks.filter((framework) => framework.kind === 'tooling').map((f) => f.name),
    configFiles,
    scripts: manifest.scripts,
    dependencies: {
      dependencies: manifest.dependencies,
      devDependencies: manifest.devDependencies,
      peerDependencies: manifest.peerDependencies,
      optionalDependencies: manifest.optionalDependencies,
    },
    hasPackageJson: manifest.exists,
    packageJsonValid: manifest.valid,
    ...(manifest.error ? { packageJsonError: manifest.error.message } : {}),
    workspaces,
    isMonorepo,
    isGitRepo,
    typeScript,
    fileCount: files.count,
    sourceFileCount,
    totalFilesScanned: files.count,
    entryPoints: detectEntryPoints(files, manifest),
    ...(detectTestFramework(manifest) ? { testFramework: detectTestFramework(manifest)! } : {}),
    ...(manifest.engines.node ? { nodeEngine: manifest.engines.node } : {}),
    hasNodeModules,
    hasLockfile: lockfiles.length > 0,
    lockfiles,
    hasEnvFile,
    hasEnvExample,
    hasGitignore: files.has('.gitignore'),
    hasReadme,
    hasLicense,
    hasCi,
  };

  return { project, manifest };
}

/** Directories that conventionally contain application entry points. */
export function isConventionalEntryPath(relativePath: string): boolean {
  if (CONVENTIONAL_ENTRY_DIRS.some((directory) => relativePath.startsWith(directory))) return true;
  const base = path.posix.basename(relativePath);
  return (
    /^(next|nuxt|vite|vitest|jest|playwright|cypress|tailwind|postcss|webpack|rollup|esbuild|tsup|astro|svelte|remix|babel|eslint|prettier|drizzle|knex|typeorm)\.config\./.test(
      base,
    ) ||
    /^\..*rc(\..+)?$/.test(base) ||
    base === 'middleware.ts' ||
    base === 'instrumentation.ts' ||
    /\.test\.[cm]?[jt]sx?$/.test(base) ||
    /\.spec\.[cm]?[jt]sx?$/.test(base) ||
    /\.d\.ts$/.test(base) ||
    /^setup/.test(base)
  );
}
