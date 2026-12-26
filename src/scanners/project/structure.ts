import { createCheckResult, createFinding } from '../../core/finding.js';
import type { CheckResult, Finding } from '../../types/findings.js';
import type { ScanContext } from '../../types/context.js';
import { satisfiesRange } from '../../utils/semver.js';
import { dependencyCount, type PackageManifest } from './packageJson.js';
import { loadTsConfig } from './tsconfig.js';

const GITIGNORE_REQUIRED = ['node_modules', '.env'];

function checkGitignore(content: string): string[] {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  const missing: string[] = [];
  for (const required of GITIGNORE_REQUIRED) {
    const needle = required === '.env' ? '.env' : required;
    const found = lines.some((line) => {
      const cleaned = line.replace(/^\//, '').replace(/\/$/, '');
      return cleaned === needle || cleaned.startsWith(`${needle}/`) || line.includes('*' + needle);
    });
    if (!found) missing.push(required);
  }
  return missing;
}

function checkEntryPoints(ctx: ScanContext, manifest: PackageManifest, findings: Finding[]): void {
  const checked = new Set<string>();
  for (const entry of manifest.entryPoints) {
    if (checked.has(entry.path)) continue;
    checked.add(entry.path);
    // Only verify paths that are meant to exist in the repository. Published
    // output directories (dist/, lib/) frequently do not exist in source.
    const looksGenerated = /^(dist|build|lib|out|\.next|coverage)\//.test(entry.path);
    if (looksGenerated) continue;
    if (ctx.files.has(entry.path)) continue;
    findings.push(
      createFinding({
        rule: 'structure/missing-entry-point',
        message: `package.json declares \`${entry.field}\` → \`${entry.path}\`, but that file does not exist.`,
        file: 'package.json',
        suggestion:
          'Create the file, correct the path, or remove the field. A missing entry point makes the package unusable when published.',
      }),
    );
  }
}

async function checkNodeEngines(manifest: PackageManifest, findings: Finding[]): Promise<void> {
  const range = manifest.engines.node;
  if (!range) return;
  const current = process.versions.node;
  if (satisfiesRange(current, range)) return;
  findings.push(
    createFinding({
      rule: 'structure/node-engine-mismatch',
      message: `package.json requires Node.js \`${range}\`, but this environment runs ${current}.`,
      file: 'package.json',
      suggestion:
        'Use the Node.js version required by the project (see .nvmrc / engines) or widen the engines range if the requirement is outdated.',
    }),
  );
}

export async function runStructureCheck(ctx: ScanContext): Promise<CheckResult> {
  const started = Date.now();
  const findings: Finding[] = [];
  const notes: string[] = [];
  const manifest = ctx.manifest;

  if (!ctx.project.hasPackageJson) {
    findings.push(
      createFinding({
        rule: 'project/missing-package-json',
        message:
          'No package.json was found in the project root. Node.js tooling and most build systems require one.',
        suggestion: 'Run `npm init -y` in the project root (or commit the missing package.json).',
      }),
    );
  } else if (!manifest.valid || !ctx.project.packageJsonValid) {
    const error = manifest.error;
    findings.push(
      createFinding({
        rule: 'project/invalid-package-json',
        message: `package.json is not valid JSON: ${error?.message ?? 'parse error'}.`,
        file: 'package.json',
        ...(error?.line ? { line: error.line } : {}),
        ...(error?.column ? { column: error.column } : {}),
        suggestion:
          'Fix the JSON syntax (a missing comma or an extra trailing character is the usual culprit). Almost every tool will fail until this is fixed.',
      }),
    );
  }

  if (ctx.project.sourceFileCount === 0) {
    findings.push(
      createFinding({
        rule: 'project/no-source-files',
        message:
          'No JavaScript/TypeScript source files were found, so most checks had nothing to analyse.',
        suggestion:
          'Run VibeCheck from the project root, or pass the correct path: `vibecheck scan ./my-app`.',
      }),
    );
  }

  if (manifest.valid) {
    checkEntryPoints(ctx, manifest, findings);
    await checkNodeEngines(manifest, findings);

    const declaredCount = dependencyCount(manifest);
    if (declaredCount > 0 && !ctx.project.hasNodeModules) {
      findings.push(
        createFinding({
          rule: 'structure/missing-node-modules',
          message: `${declaredCount} dependencies are declared but \`node_modules\` is missing, so import and dependency checks cannot verify installed packages.`,
          file: 'package.json',
          suggestion: `Install dependencies first (e.g. \`${ctx.project.packageManagers[0]?.id ?? 'npm'} install\`) and re-run VibeCheck.`,
        }),
      );
    }

    if (declaredCount > 0 && !ctx.project.hasLockfile) {
      findings.push(
        createFinding({
          rule: 'structure/missing-lockfile',
          message:
            'Dependencies are declared without a lockfile. Installs are not reproducible and CI may resolve different versions than local development.',
          file: 'package.json',
          suggestion:
            'Commit the lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock or bun.lockb) generated by your package manager.',
        }),
      );
    }

    if (ctx.project.lockfiles.length > 1) {
      findings.push(
        createFinding({
          rule: 'structure/multiple-lockfiles',
          message: `Multiple lockfiles were found: ${ctx.project.lockfiles.join(', ')}. This usually means several package managers were used in the same project.`,
          suggestion:
            'Keep one lockfile for one package manager and delete the others. Mixed lockfiles hide version drift.',
          evidence: ctx.project.lockfiles.join(', '),
        }),
      );
    }

    if (manifest.valid && !manifest.version && manifest.private !== true) {
      findings.push(
        createFinding({
          rule: 'deps/missing-version',
          message: 'package.json has no `version` field and is not marked private.',
          file: 'package.json',
          suggestion:
            'Add a semantic version (e.g. `"version": "0.1.0"`) or set `"private": true`.',
        }),
      );
    }

    if (manifest.valid && !manifest.name) {
      findings.push(
        createFinding({
          rule: 'deps/missing-name',
          message: 'package.json has no `name` field.',
          file: 'package.json',
          suggestion: 'Add a package name so installs, imports and publishing work predictably.',
        }),
      );
    }
  }

  const tsconfig = await loadTsConfig(ctx);
  if (ctx.project.typeScript) {
    if (!tsconfig.exists) {
      findings.push(
        createFinding({
          rule: 'structure/missing-tsconfig',
          message: 'TypeScript files are present but no tsconfig.json/jsconfig.json was found.',
          suggestion:
            'Add a tsconfig.json with at least `"strict": true` so editors and `tsc` agree on compiler behaviour.',
        }),
      );
    } else if (!tsconfig.valid) {
      findings.push(
        createFinding({
          rule: 'structure/invalid-tsconfig',
          message: `tsconfig.json could not be parsed: ${tsconfig.error?.message ?? 'invalid JSON'}.`,
          file: 'tsconfig.json',
          ...(tsconfig.error?.line ? { line: tsconfig.error.line } : {}),
          ...(tsconfig.error?.column ? { column: tsconfig.error.column } : {}),
          suggestion:
            'Fix the JSON syntax. Comments and trailing commas are allowed in tsconfig.json, but not unquoted keys.',
        }),
      );
    } else {
      if (tsconfig.strict !== true) {
        findings.push(
          createFinding({
            rule: 'structure/ts-strict-disabled',
            message: 'TypeScript is not running in strict mode.',
            file: 'tsconfig.json',
            suggestion:
              'Set `"strict": true` in compilerOptions (and eventually `"noUncheckedIndexedAccess": true`). Strict mode catches a large class of AI-generated bugs.',
          }),
        );
      }
    }
  }

  if (ctx.project.hasGitignore) {
    const content = await ctx.files.read('.gitignore');
    if (content !== null) {
      const missing = checkGitignore(content);
      if (missing.length > 0) {
        findings.push(
          createFinding({
            rule: 'structure/missing-gitignore-entries',
            message: `.gitignore does not ignore: ${missing.join(', ')}.`,
            file: '.gitignore',
            suggestion: `Add ${missing.map((entry) => `\`${entry}\``).join(' and ')} to .gitignore to avoid committing dependencies or secrets.`,
          }),
        );
      }
    }
  } else if (ctx.project.hasPackageJson) {
    findings.push(
      createFinding({
        rule: 'structure/missing-gitignore-entries',
        message: 'No .gitignore file was found.',
        suggestion:
          'Add a .gitignore covering node_modules, build output and .env files before the first commit.',
      }),
    );
  }

  if (!ctx.project.hasReadme) {
    findings.push(
      createFinding({
        rule: 'structure/missing-readme',
        message: 'No README file was found.',
        suggestion: 'Add a README with setup and run instructions so the project is reproducible.',
      }),
    );
  }

  if (!ctx.project.hasLicense && manifest.valid && manifest.private !== true) {
    findings.push(
      createFinding({
        rule: 'structure/missing-license',
        message: 'No LICENSE file was found for a public package.',
        suggestion: 'Add a LICENSE file (MIT is a common default) or mark the package private.',
      }),
    );
  }

  const hasTestScript = Boolean(manifest.scripts.test && manifest.scripts.test.trim() !== '');
  const testFilePattern = /\.(test|spec)\.[cm]?[jt]sx?$/;
  const hasTestFiles = ctx.files.files.some((file) => testFilePattern.test(file));
  if (!hasTestScript && !hasTestFiles && !ctx.project.testFramework) {
    findings.push(
      createFinding({
        rule: 'structure/no-tests',
        message: 'No test script, test framework or test files were detected.',
        suggestion:
          'Add tests (`node --test`, Vitest or Jest) and a `test` script. Untested code is the most common reason AI-generated projects break on deploy.',
      }),
    );
  }

  const hasAppRouter = ctx.files.hasDirectory('app') || ctx.files.hasDirectory('src/app');
  const hasPagesRouter = ctx.files.hasDirectory('pages') || ctx.files.hasDirectory('src/pages');
  if (
    ctx.project.frameworks.some((framework) => framework.id === 'nextjs') &&
    hasAppRouter &&
    hasPagesRouter
  ) {
    notes.push(
      'Both `app/` and `pages/` routers are present (Next.js supports this, but it is easy to confuse).',
    );
    findings.push(
      createFinding({
        rule: 'structure/duplicate-routers',
        message: 'Both the Next.js App Router and Pages Router are present.',
        suggestion:
          'Confirm this is intentional: routes can shadow each other and make debugging harder.',
      }),
    );
  }

  if (ctx.files.skipped.limitReached) {
    notes.push('File limit reached during the directory walk; results may be incomplete.');
  }
  if (ctx.files.skipped.errors > 0) {
    notes.push(`${ctx.files.skipped.errors} files or directories could not be read.`);
  }

  notes.push(`Scanned ${ctx.files.count} files (${ctx.project.sourceFileCount} source files).`);

  return createCheckResult('structure', 'Project structure', findings, Date.now() - started, {
    notes,
  });
}
