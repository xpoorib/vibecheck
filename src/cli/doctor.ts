import type { ParsedArgs } from './args.js';
import type { CliIo } from './io.js';
import { createLogger } from '../utils/logger.js';
import { supportsColor } from '../utils/color.js';
import { resolveTarget, ScanError } from '../core/engine.js';
import { ConfigError, loadConfig, resolveOptions } from '../core/config.js';
import { FileIndex } from '../core/fileIndex.js';
import { detectProject } from '../scanners/project/detect.js';
import { loadTsConfig } from '../scanners/project/tsconfig.js';
import { hasEslintConfig } from '../analyzers/eslint.js';
import { readJsonFile } from '../utils/fs.js';
import { isPlainObject } from '../utils/text.js';
import { CommandRunner, resolveBinary, runOnce } from '../utils/exec.js';
import { satisfiesRange } from '../utils/semver.js';
import { gitRoot } from '../utils/git.js';
import { VERSION } from '../version.js';
import { WORKFLOW_PATH } from '../integrations/github-actions/workflow.js';
import type { ScanContext } from '../types/context.js';
import type { ScanSharedState } from '../types/context.js';
import type { ResolvedScanOptions } from '../types/config.js';
import type { Logger } from '../utils/logger.js';

type DoctorStatus = 'pass' | 'warn' | 'fail' | 'info';

interface DoctorLine {
  status: DoctorStatus;
  label: string;
  detail: string;
}

const GLYPHS: Record<DoctorStatus, string> = {
  pass: '[PASS]',
  warn: '[WARN]',
  fail: '[FAIL]',
  info: '[INFO]',
};

async function commandVersion(
  command: string,
  args: string[],
  cwd: string,
): Promise<string | null> {
  if (!resolveBinary(command, { cwd })) return null;
  const result = await runOnce(command, args, { cwd, timeoutMs: 5000 });
  if (result.exitCode !== 0) return null;
  return result.stdout.trim().split('\n')[0]?.slice(0, 60) ?? null;
}

function buildContext(
  root: string,
  displayRoot: string,
  files: FileIndex,
  project: Awaited<ReturnType<typeof detectProject>>,
  options: ResolvedScanOptions,
  io: CliIo,
): ScanContext {
  const logger = createLogger({
    color: false,
    level: 'quiet',
    stdout: io.stdout,
    stderr: io.stderr,
  });
  const shared: ScanSharedState = {};
  return {
    root,
    displayRoot,
    project: project.project,
    manifest: project.manifest,
    config: options,
    files,
    exec: new CommandRunner({ cwd: root, timeoutMs: 10_000 }),
    logger,
    progress: () => {},
    findings: [],
    shared,
  };
}

/** `vibecheck doctor` — explain whether the environment is ready. */
export async function runDoctorCommand(parsed: ParsedArgs, io: CliIo): Promise<number> {
  const color = parsed.overrides.color ?? supportsColor({ isTTY: io.stdout.isTTY, env: io.env });
  const logger = createLogger({ color, stdout: io.stdout, stderr: io.stderr });
  const palette = logger.palette;
  const target = parsed.target ?? '.';

  const lines: DoctorLine[] = [];
  const add = (status: DoctorStatus, label: string, detail: string) => {
    lines.push({ status, label, detail });
  };

  logger.print('');
  logger.print(`${palette.bold(palette.cyan('VIBECHECK DOCTOR'))} ${palette.gray(`v${VERSION}`)}`);
  logger.print('');

  // ------------------------------------------------------------ environment
  add('info', 'Node.js', `${process.version} (${process.platform}/${process.arch})`);
  const npmVersion = await commandVersion('npm', ['--version'], io.cwd);
  const pnpmVersion = await commandVersion('pnpm', ['--version'], io.cwd);
  const yarnVersion = await commandVersion('yarn', ['--version'], io.cwd);
  const bunVersion = await commandVersion('bun', ['--version'], io.cwd);
  const gitVersion = await commandVersion('git', ['--version'], io.cwd);

  add(
    npmVersion ? 'pass' : 'warn',
    'npm',
    npmVersion ?? 'not found — installing dependencies and npm audit will not work',
  );
  if (pnpmVersion) add('pass', 'pnpm', pnpmVersion);
  if (yarnVersion) add('pass', 'Yarn', yarnVersion);
  if (bunVersion) add('pass', 'Bun', bunVersion);
  add(
    gitVersion ? 'pass' : 'info',
    'git',
    gitVersion ?? 'not found — committed-secret checks are limited',
  );

  let root: string;
  let displayRoot: string;
  try {
    const resolved = await resolveTarget(target, io.cwd);
    root = resolved.root;
    displayRoot = resolved.displayRoot;
  } catch (error) {
    if (error instanceof ScanError) {
      add('fail', 'Project path', error.message);
      printLines(logger, lines);
      return 2;
    }
    throw error;
  }

  // ---------------------------------------------------------------- project
  const packageJsonResult = await readJsonFile<unknown>(`${root}/package.json`);
  const packageJson = isPlainObject(packageJsonResult.value) ? packageJsonResult.value : null;

  let loadedConfig;
  try {
    loadedConfig = await loadConfig(root, {
      ...(parsed.overrides.configPath ? { configPath: parsed.overrides.configPath } : {}),
      ...(parsed.noConfig ? { noConfig: true } : {}),
      packageJson,
    });
    add(
      'pass',
      'Configuration',
      loadedConfig.path ? `loaded ${loadedConfig.path}` : 'no config file (defaults are used)',
    );
    for (const warning of loadedConfig.warnings) add('warn', 'Configuration', warning);
  } catch (error) {
    if (error instanceof ConfigError) {
      add('fail', 'Configuration', error.message);
      loadedConfig = { config: {}, warnings: [] };
    } else {
      throw error;
    }
  }

  const options = resolveOptions({
    root,
    displayRoot,
    cwd: io.cwd,
    config: loadedConfig.config,
    overrides: {},
    isTTY: false,
  });

  const files = await FileIndex.create(root, {
    ignore: options.ignore,
    maxFileSizeKb: options.maxFileSizeKb,
  });
  if (files.count === 0) {
    add('fail', 'Files', 'No readable files found in this directory.');
  } else if (files.skipped.limitReached) {
    add(
      'warn',
      'Files',
      `${files.count} files indexed (file limit reached; some checks may be incomplete)`,
    );
  } else {
    add('info', 'Files', `${files.count} files indexed`);
  }

  const detection = await detectProject({ root, displayRoot, files });
  const project = detection.project;
  const ctx = buildContext(root, displayRoot, files, detection, options, io);

  if (!project.hasPackageJson) {
    add('warn', 'package.json', 'Missing — Node.js tooling and dependency checks cannot run');
  } else if (!project.packageJsonValid) {
    add('fail', 'package.json', project.packageJsonError ?? 'Invalid JSON');
  } else {
    add('pass', 'package.json', `${project.name}${project.version ? `@${project.version}` : ''}`);
  }

  const stack = [
    project.frameworks.find((framework) => framework.kind !== 'tooling')?.name,
    project.primaryLanguage,
    project.packageManagers[0]?.name,
  ]
    .filter(Boolean)
    .join(' · ');
  add('info', 'Detected stack', stack || 'unknown');

  if (project.nodeEngine) {
    const ok = satisfiesRange(process.versions.node, project.nodeEngine);
    add(
      ok ? 'pass' : 'fail',
      'Node.js requirement',
      `engines.node ${project.nodeEngine} — ${ok ? 'satisfied' : `current ${process.versions.node} is outside the range`}`,
    );
  }

  const declaredDeps =
    Object.keys(project.dependencies.dependencies).length +
    Object.keys(project.dependencies.devDependencies).length;
  if (declaredDeps > 0 && !project.hasNodeModules) {
    add(
      'warn',
      'node_modules',
      'Missing — install dependencies so import and dependency checks can verify packages',
    );
  } else if (declaredDeps > 0) {
    add('pass', 'node_modules', 'installed');
  }
  if (declaredDeps > 0) {
    add(
      project.hasLockfile ? 'pass' : 'warn',
      'Lockfile',
      project.hasLockfile
        ? project.lockfiles.join(', ')
        : 'missing — installs are not reproducible',
    );
  }

  // ---------------------------------------------------------------- tooling
  if (project.typeScript) {
    const tsconfig = await loadTsConfig(ctx);
    add(
      tsconfig.exists && tsconfig.valid ? 'pass' : 'warn',
      'tsconfig.json',
      tsconfig.exists && tsconfig.valid
        ? `${tsconfig.strict ? 'strict' : 'strict mode disabled'}${tsconfig.path && tsconfig.path !== 'tsconfig.json' ? ` (${tsconfig.path})` : ''}`
        : tsconfig.exists
          ? 'invalid'
          : 'missing',
    );
    const tsc = resolveBinary('tsc', { cwd: root });
    add(
      tsc ? 'pass' : 'warn',
      'TypeScript compiler',
      tsc
        ? 'available locally (type checking enabled)'
        : 'not installed — type checking will be skipped',
    );
  }

  const eslintConfig = hasEslintConfig(ctx);
  const eslintBinary = resolveBinary('eslint', { cwd: root });
  if (eslintConfig.present) {
    add(
      eslintBinary ? 'pass' : 'warn',
      'ESLint',
      eslintBinary
        ? `configured (${eslintConfig.file})`
        : 'configured but not installed — run your package manager install',
    );
  } else {
    add('info', 'ESLint', 'no configuration found (lint integration skipped)');
  }

  add(
    npmVersion ? 'info' : 'warn',
    'Vulnerability audit',
    npmVersion
      ? 'npm audit will be used if a package-lock.json exists (disable with --no-audit)'
      : 'npm not available — vulnerability audit cannot run',
  );

  const hasBuildScript = Boolean(project.scripts.build);
  add(
    hasBuildScript ? 'info' : 'warn',
    'Build script',
    hasBuildScript
      ? `"build": ${project.scripts.build} — runs only with --build`
      : 'no build script declared in package.json',
  );

  if (project.hasEnvFile || project.hasEnvExample) {
    add(
      project.hasEnvExample ? 'pass' : 'warn',
      'Environment files',
      project.hasEnvExample
        ? 'example file present (values are never read)'
        : 'no .env.example to document required variables',
    );
  }

  add(
    project.isGitRepo ? 'pass' : 'info',
    'Git repository',
    project.isGitRepo
      ? (gitRoot(root) ?? root)
      : 'not a git repository — committed-secret checks are skipped',
  );

  add(
    files.has(WORKFLOW_PATH) ? 'pass' : 'info',
    'GitHub Actions',
    files.has(WORKFLOW_PATH) ? WORKFLOW_PATH : 'no VibeCheck workflow (run `vibecheck init`)',
  );

  printLines(logger, lines);

  // ------------------------------------------------------------ transparency
  const commands: string[] = [];
  if (project.typeScript && eslintBinary !== null) commands.push('tsc --noEmit');
  if (eslintConfig.present && eslintBinary) commands.push('eslint . --format json');
  if (npmVersion && files.has('package-lock.json')) commands.push('npm audit --json');
  logger.print('');
  logger.print(palette.bold('External commands'));
  if (commands.length === 0) {
    logger.print(`  ${palette.gray('None. VibeCheck will only read files.')}`);
  } else {
    for (const command of commands) logger.print(`  ${palette.gray('$')} ${command}`);
  }
  logger.print(
    `  ${palette.gray('npm run build runs only when you pass --build (explicit consent).')}`,
  );
  logger.print('');

  const failures = lines.filter((line) => line.status === 'fail').length;
  const warnings = lines.filter((line) => line.status === 'warn').length;
  if (failures > 0) {
    logger.print(
      palette.bold(
        palette.red(
          `${failures} problem${failures === 1 ? '' : 's'} must be fixed before scanning.`,
        ),
      ),
    );
    return 1;
  }
  if (warnings > 0) {
    logger.print(
      palette.yellow(
        `${warnings} warning${warnings === 1 ? '' : 's'}. Scans will work, but some checks will be skipped.`,
      ),
    );
    return 0;
  }
  logger.print(
    palette.green('Environment looks ready. Run `vibecheck scan .` to analyse the project.'),
  );
  return 0;
}

function printLines(logger: Logger, lines: DoctorLine[]): void {
  logger.print(logger.palette.bold('Diagnostics'));
  for (const line of lines) {
    const glyph = GLYPHS[line.status];
    const painted =
      line.status === 'pass'
        ? logger.palette.green(glyph)
        : line.status === 'warn'
          ? logger.palette.yellow(glyph)
          : line.status === 'fail'
            ? logger.palette.bold(logger.palette.red(glyph))
            : logger.palette.gray(glyph);
    logger.print(`  ${painted} ${line.label.padEnd(22)}${logger.palette.gray(line.detail)}`);
  }
}
