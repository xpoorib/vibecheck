import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseTscOutput } from '../../src/analyzers/typescript.js';
import { parseEslintOutput, hasEslintConfig } from '../../src/analyzers/eslint.js';
import { parseAuditJson } from '../../src/scanners/dependencies/audit.js';
import { resolveBuildCommand, summariseFailure } from '../../src/validators/build.js';
import { parseManifest } from '../../src/scanners/project/packageJson.js';
import { parseEnvKeys } from '../../src/scanners/environment/envFiles.js';
import { readLockfile } from '../../src/scanners/dependencies/lockfile.js';
import { FileIndex } from '../../src/core/fileIndex.js';
import { createTempProject } from '../helpers.js';
import type { ScanContext } from '../../src/types/context.js';
import type { CommandRunner } from '../../src/utils/exec.js';

describe('parseTscOutput', () => {
  it('extracts file, position and error code', () => {
    const output = [
      "src/index.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.",
      "src/util/helpers.ts(3,19): error TS2304: Cannot find name 'missing'.",
      'Found 2 errors in 2 files.',
    ].join('\n');
    const errors = parseTscOutput(output);
    assert.equal(errors.length, 2);
    assert.deepEqual(errors[0], {
      file: 'src/index.ts',
      line: 12,
      column: 5,
      code: 'TS2322',
      message: "Type 'string' is not assignable to type 'number'.",
    });
  });

  it('returns nothing for clean output', () => {
    assert.deepEqual(parseTscOutput(''), []);
  });
});

describe('parseEslintOutput', () => {
  it('maps severities to errors and warnings', () => {
    const raw = JSON.stringify([
      {
        filePath: '/project/src/a.ts',
        messages: [
          { line: 1, column: 2, severity: 2, ruleId: 'no-unused-vars', message: 'unused' },
          { line: 3, column: 1, severity: 1, ruleId: null, message: 'warning without rule' },
          { line: 4, column: 1, severity: 0, ruleId: null, message: 'ignored' },
        ],
      },
    ]);
    const parsed = parseEslintOutput(raw);
    assert.equal(parsed.messages.length, 2);
    assert.equal(parsed.messages[0]!.severity, 2);
    assert.equal(parsed.messages[0]!.file, '/project/src/a.ts');
    assert.equal(parsed.messages[1]!.ruleId, null);
  });

  it('reports non-JSON output as an error', () => {
    const parsed = parseEslintOutput('Oops! Something went wrong');
    assert.ok(parsed.error);
  });

  it('detects flat and legacy configurations', () => {
    const makeContext = (files: string[]): ScanContext =>
      ({
        files: { has: (file: string) => files.includes(file) },
        manifest: { json: {} },
      }) as unknown as ScanContext;
    assert.deepEqual(hasEslintConfig(makeContext(['eslint.config.js'])), {
      present: true,
      flat: true,
      file: 'eslint.config.js',
    });
    assert.equal(hasEslintConfig(makeContext(['.eslintrc.json'])).flat, false);
    assert.equal(hasEslintConfig(makeContext([])).present, false);
  });
});

describe('parseAuditJson', () => {
  it('parses npm v2 audit output including fix information', () => {
    const raw = JSON.stringify({
      auditReportVersion: 2,
      vulnerabilities: {
        lodash: {
          name: 'lodash',
          severity: 'high',
          isDirect: true,
          range: '<4.17.21',
          via: [
            {
              source: 1,
              title: 'Prototype pollution',
              url: 'https://example.com/advisory',
              severity: 'high',
            },
          ],
          fixAvailable: { name: 'lodash', version: '4.17.21', isSemVerMajor: false },
        },
        minimist: {
          name: 'minimist',
          severity: 'moderate',
          isDirect: false,
          via: ['Prototype pollution'],
          fixAvailable: true,
        },
      },
      metadata: { dependencies: 120 },
    });
    const result = parseAuditJson(raw);
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') return;
    assert.equal(result.totalDependencies, 120);
    assert.equal(result.vulnerabilities.length, 2);
    const lodash = result.vulnerabilities.find((entry) => entry.name === 'lodash');
    assert.equal(lodash?.severity, 'high');
    assert.equal(lodash?.fixAvailable, 'lodash@4.17.21');
    assert.equal(lodash?.url, 'https://example.com/advisory');
    assert.equal(lodash?.direct, true);
    const minimist = result.vulnerabilities.find((entry) => entry.name === 'minimist');
    assert.equal(minimist?.severity, 'medium');
    assert.equal(minimist?.fixAvailable, 'yes');
  });

  it('never invents results for unparsable output', () => {
    const result = parseAuditJson('registry unreachable');
    assert.equal(result.status, 'failed');
  });

  it('reports npm error payloads', () => {
    const result = parseAuditJson(JSON.stringify({ error: { summary: 'ENOLOCK: no lockfile' } }));
    assert.equal(result.status, 'failed');
    if (result.status === 'failed') assert.match(result.reason, /ENOLOCK/);
  });

  it('returns an empty list for a clean audit', () => {
    const result = parseAuditJson(
      JSON.stringify({ vulnerabilities: {}, metadata: { dependencies: 3 } }),
    );
    assert.equal(result.status, 'ok');
    if (result.status === 'ok') assert.equal(result.vulnerabilities.length, 0);
  });
});

describe('build command selection', () => {
  const makeContext = (
    overrides: Partial<ScanContext> & { scripts?: Record<string, string> } = {},
  ): ScanContext => {
    const { scripts = { build: 'tsc' }, ...rest } = overrides;
    return {
      root: '/project',
      manifest: { scripts },
      config: { build: { enabled: true, timeoutMs: 1000 } },
      project: { packageManagers: [{ id: 'npm', name: 'npm', detected: true }] },
      exec: { has: () => true } as unknown as CommandRunner,
      ...rest,
    } as unknown as ScanContext;
  };

  it('uses the declared build script and detected package manager', () => {
    const plan = resolveBuildCommand(makeContext());
    assert.deepEqual(plan, {
      command: 'npm',
      args: ['run', 'build'],
      display: 'npm run build',
      script: 'build',
    });
  });

  it('prefers pnpm when it is the detected package manager', () => {
    const ctx = makeContext({
      project: {
        packageManagers: [{ id: 'pnpm', name: 'pnpm', detected: true }],
      } as unknown as ScanContext['project'],
    });
    assert.equal(resolveBuildCommand(ctx)?.command, 'pnpm');
  });

  it('honours an explicit command from configuration', () => {
    const plan = resolveBuildCommand(
      makeContext({
        config: {
          build: { enabled: true, command: 'make build', timeoutMs: 1000 },
        } as ScanContext['config'],
      }),
    );
    assert.equal(plan?.display, 'make build');
    assert.equal(plan?.script, 'custom');
  });

  it('returns null when no build script exists', () => {
    assert.equal(resolveBuildCommand(makeContext({ scripts: {} })), null);
  });

  it('explains build failures with hints', () => {
    const result = summariseFailure("Module not found: Can't resolve './missing'");
    assert.match(result.explanation, /module could not be resolved/i);
    assert.match(result.excerpt, /Module not found/);
  });
});

describe('parseManifest', () => {
  it('extracts scripts, dependencies, workspaces and entry points', () => {
    const manifest = parseManifest(
      JSON.stringify({
        name: 'pkg',
        version: '1.2.3',
        type: 'module',
        packageManager: 'pnpm@9.0.0',
        scripts: { build: 'tsc', test: false },
        dependencies: { react: '^18.0.0' },
        devDependencies: { typescript: '^5.0.0' },
        engines: { node: '>=18' },
        workspaces: ['packages/*'],
        main: './dist/index.js',
        bin: { cli: './bin/cli.js' },
        exports: { '.': { import: './dist/index.js' }, './feature': './dist/feature.js' },
      }),
    );
    assert.equal(manifest.valid, true);
    assert.equal(manifest.name, 'pkg');
    assert.equal(manifest.scripts.build, 'tsc');
    assert.equal(manifest.scripts.test, undefined, 'non-string scripts are dropped');
    assert.equal(manifest.dependencies.react, '^18.0.0');
    assert.deepEqual(manifest.workspaces, ['packages/*']);
    assert.equal(manifest.packageManager, 'pnpm@9.0.0');
    assert.equal(manifest.engines.node, '>=18');
    const paths = manifest.entryPoints.map((entry) => entry.path);
    assert.ok(paths.includes('dist/index.js'));
    assert.ok(paths.includes('bin/cli.js'));
    assert.ok(paths.includes('dist/feature.js'));
  });

  it('reports missing and invalid manifests', () => {
    const missing = parseManifest(null);
    assert.equal(missing.exists, false);
    assert.equal(missing.valid, false);
    const broken = parseManifest('{ "name": ');
    assert.equal(broken.valid, false);
    assert.ok(broken.error?.message);
  });

  it('ignores wildcard and protocol paths in exports', () => {
    const manifest = parseManifest(
      JSON.stringify({ name: 'x', exports: { './*': './src/*.js', '.': './lib/index.js' } }),
    );
    assert.deepEqual(
      manifest.entryPoints.map((entry) => entry.path),
      ['lib/index.js'],
    );
  });
});

describe('parseEnvKeys', () => {
  it('extracts keys and discards values', () => {
    const result = parseEnvKeys(
      '.env',
      [
        '# comment',
        'export DATABASE_URL=postgres://user:pass@host/db',
        'DEBUG=true',
        'QUOTED="a b c"',
      ].join('\n'),
    );
    assert.deepEqual([...result.keys].sort(), ['DATABASE_URL', 'DEBUG', 'QUOTED']);
    assert.equal(result.errors.length, 0);
    assert.equal(
      JSON.stringify(result).includes('postgres://'),
      false,
      'values must not be retained',
    );
  });

  it('reports invalid lines and duplicates', () => {
    const result = parseEnvKeys('.env', 'NOT A LINE\nKEY=1\nKEY=2\n1INVALID=3');
    assert.equal(result.errors.length, 2);
    assert.deepEqual(result.duplicateKeys, ['KEY']);
  });
});

describe('lockfile parsing', () => {
  it('reads npm v3 lockfiles', async () => {
    const project = await createTempProject({
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { name: 'root' },
          'node_modules/react': { version: '18.0.0' },
          'node_modules/@types/node': { version: '20.0.0' },
          'node_modules/a/node_modules/nested': { version: '1.0.0' },
        },
      }),
    });
    try {
      const index = await FileIndex.create(project.root);
      const info = await readLockfile(index, 'package-lock.json');
      assert.ok(info);
      assert.equal(info.reliable, true);
      assert.deepEqual([...info.packages].sort(), ['@types/node', 'nested', 'react']);
    } finally {
      await project.cleanup();
    }
  });

  it('reads npm v1 lockfiles', async () => {
    const project = await createTempProject({
      'package-lock.json': JSON.stringify({
        lockfileVersion: 1,
        dependencies: {
          lodash: { version: '4.0.0', dependencies: { nested: { version: '1.0.0' } } },
        },
      }),
    });
    try {
      const index = await FileIndex.create(project.root);
      const info = await readLockfile(index, 'package-lock.json');
      assert.deepEqual([...info!.packages].sort(), ['lodash', 'nested']);
    } finally {
      await project.cleanup();
    }
  });

  it('reads pnpm and yarn lockfiles', async () => {
    const project = await createTempProject({
      'pnpm-lock.yaml': [
        "lockfileVersion: '9.0'",
        'packages:',
        '  /react@18.2.0:',
        '    resolution: {integrity: sha512-xxx}',
        "  '@types/node@20.0.0':",
        '    resolution: {integrity: sha512-yyy}',
        'importers:',
        '  .:',
        '    dependencies:',
        '      react:',
        '        specifier: ^18.0.0',
        '        version: 18.2.0',
      ].join('\n'),
      'yarn.lock': [
        '# yarn lockfile v1',
        '',
        'react@^18.0.0:',
        '  version "18.2.0"',
        '',
        '"@babel/core@^7.0.0":',
        '  version "7.0.0"',
      ].join('\n'),
    });
    try {
      const index = await FileIndex.create(project.root);
      const pnpm = await readLockfile(index, 'pnpm-lock.yaml');
      assert.ok(pnpm?.packages.has('react'));
      assert.ok(pnpm?.packages.has('@types/node'));
      const yarn = await readLockfile(index, 'yarn.lock');
      assert.ok(yarn?.packages.has('react'));
      assert.ok(yarn?.packages.has('@babel/core'));
    } finally {
      await project.cleanup();
    }
  });

  it('returns null for a missing lockfile', async () => {
    const project = await createTempProject({ 'index.js': '' });
    try {
      const index = await FileIndex.create(project.root);
      assert.equal(await readLockfile(index, 'package-lock.json'), null);
    } finally {
      await project.cleanup();
    }
  });
});
