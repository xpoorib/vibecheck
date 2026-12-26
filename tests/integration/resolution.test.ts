import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { vibecheck } from '../../src/index.js';
import { createTempProject, findingsFor, repoRoot } from '../helpers.js';
import type { ScanReport } from '../../src/types/project.js';

async function scan(root: string, options: Record<string, unknown> = {}): Promise<ScanReport> {
  return vibecheck(root, {
    cwd: repoRoot,
    tools: false,
    audit: false,
    outdated: false,
    noConfig: true,
    ...options,
  });
}

const baseManifest = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ name: 'tmp-project', version: '1.0.0', private: true, ...extra });

describe('dependency resolution', () => {
  it('flags packages that are installed transitively but not declared', async () => {
    const project = await createTempProject({
      'package.json': baseManifest(),
      'src/index.js': "import leftPad from 'left-pad';\nexport const value = leftPad('x', 3);\n",
      'node_modules/left-pad/package.json': JSON.stringify({ name: 'left-pad', version: '1.3.0' }),
      'node_modules/left-pad/index.js': 'module.exports = () => "";\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      const [finding] = findingsFor(report.findings, 'imports/missing-package');
      assert.ok(finding, 'expected an undeclared dependency finding');
      assert.equal(finding?.severity, 'high');
      assert.match(finding?.message ?? '', /not listed in package\.json/);
      assert.match(finding?.message ?? '', /another dependency/);
    } finally {
      await project.cleanup();
    }
  });

  it('flags declared dependencies that are not installed', async () => {
    const project = await createTempProject({
      'package.json': baseManifest({ dependencies: { lodash: '^4.17.21' } }),
      'src/index.js': "import _ from 'lodash';\nexport const value = _.chunk([1, 2]);\n",
      'node_modules/.package-lock.json': '{}',
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: { '': {}, 'node_modules/lodash': { version: '4.17.21' } },
      }),
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      const [finding] = findingsFor(report.findings, 'imports/package-not-installed');
      assert.ok(finding);
      assert.equal(finding?.severity, 'high');
      assert.match(finding?.message ?? '', /lodash/);
    } finally {
      await project.cleanup();
    }
  });

  it('respects workspace scopes in monorepos', async () => {
    const project = await createTempProject({
      'package.json': baseManifest({ workspaces: ['packages/*'] }),
      'packages/ui/package.json': JSON.stringify({
        name: '@tmp/ui',
        version: '0.0.0',
        dependencies: { react: '^18.2.0' },
      }),
      'packages/ui/index.js':
        "import React from 'react';\nexport const element = React.createElement('div');\n",
      'node_modules/react/package.json': JSON.stringify({ name: 'react', version: '18.2.0' }),
      'node_modules/react/index.js': 'module.exports = {};\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(
        findingsFor(report.findings, 'imports/missing-package').length,
        0,
        'react is declared by the workspace package, so it must not be reported',
      );
      assert.equal(report.project.isMonorepo, true);
      assert.deepEqual(report.project.workspaces, ['packages/*']);
    } finally {
      await project.cleanup();
    }
  });

  it('requires explicit extensions for relative imports in ES modules', async () => {
    const project = await createTempProject({
      'package.json': baseManifest({ type: 'module' }),
      'src/a.js': "import { b } from './b';\nexport const value = b;\n",
      'src/b.js': 'export const b = 1;\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      const [finding] = findingsFor(report.findings, 'imports/missing-esm-extension');
      assert.ok(finding, 'expected an ESM extension finding');
      assert.equal(finding?.file, 'src/a.js');
      assert.equal(finding?.confidence, 'confirmed');
    } finally {
      await project.cleanup();
    }
  });

  it('does not require extensions in bundled projects', async () => {
    const project = await createTempProject({
      'package.json': baseManifest({ type: 'module', dependencies: { vite: '^5.0.0' } }),
      'vite.config.js': 'export default {};\n',
      'src/a.js': "import { b } from './b';\nexport const value = b;\n",
      'src/b.js': 'export const b = 1;\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(findingsFor(report.findings, 'imports/missing-esm-extension').length, 0);
    } finally {
      await project.cleanup();
    }
  });

  it('supports tsconfig path aliases', async () => {
    const project = await createTempProject({
      'package.json': baseManifest(),
      'tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true, baseUrl: '.', paths: { '@/*': ['./src/*'] } },
      }),
      'src/index.ts': "import { helper } from '@/lib/helper';\nexport const value = helper();\n",
      'src/lib/helper.ts': 'export function helper(): number {\n  return 1;\n}\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(findingsFor(report.findings, 'imports/unresolved-alias').length, 0);
      assert.equal(findingsFor(report.findings, 'imports/unresolved-relative').length, 0);
    } finally {
      await project.cleanup();
    }
  });

  it('accepts TypeScript-style .js specifiers that resolve to .ts files', async () => {
    const project = await createTempProject({
      'package.json': baseManifest({ type: 'module' }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true, module: 'NodeNext', moduleResolution: 'NodeNext' },
      }),
      'src/index.ts': "import { thing } from './thing.js';\nexport const value = thing;\n",
      'src/thing.ts': 'export const thing = 42;\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(findingsFor(report.findings, 'imports/unresolved-relative').length, 0);
      assert.equal(findingsFor(report.findings, 'imports/missing-esm-extension').length, 0);
    } finally {
      await project.cleanup();
    }
  });

  it('resolves imports into ignored build output that exists on disk', async () => {
    const project = await createTempProject({
      'package.json': baseManifest({ type: 'module' }),
      'src/index.js': "export { helper } from '../dist/helper.js';\n",
      'dist/helper.js': 'export const helper = 1;\n',
      '.gitignore': 'node_modules/\ndist/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(
        findingsFor(report.findings, 'imports/unresolved-relative').length,
        0,
        'compiled output is excluded from the index but still exists',
      );
    } finally {
      await project.cleanup();
    }
  });

  it('resolves public assets referenced from the project root', async () => {
    const project = await createTempProject({
      'package.json': baseManifest(),
      'src/index.js': "const logo = '/logo.png';\nexport const value = logo;\n",
      'public/logo.png': 'not-really-a-png',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(findingsFor(report.findings, 'imports/unresolved-relative').length, 0);
    } finally {
      await project.cleanup();
    }
  });
});

describe('environment handling', () => {
  it('detects env files tracked by git without reading values', async () => {
    const project = await createTempProject({
      'package.json': baseManifest(),
      'src/config.js': 'export const key = process.env.SECRET_KEY;\n',
      '.env': 'SECRET_KEY=super-secret-value\n',
      '.env.example': 'SECRET_KEY=\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const { spawnSync } = await import('node:child_process');
      spawnSync('git', ['init', '-q'], { cwd: project.root });
      spawnSync('git', ['add', '.env', 'src/config.js', '.env.example'], { cwd: project.root });
      const report = await scan(project.root);
      const [finding] = findingsFor(report.findings, 'env/env-file-committed');
      assert.ok(finding, 'expected a committed env file finding');
      assert.equal(finding?.severity, 'high');
      assert.match(finding?.message ?? '', /tracked by git/);
      assert.equal(JSON.stringify(report).includes('super-secret-value'), false);
    } finally {
      await project.cleanup();
    }
  });

  it('ignores well-known platform variables', async () => {
    const project = await createTempProject({
      'package.json': baseManifest(),
      'src/env.js':
        'export const mode = process.env.NODE_ENV;\nexport const path = process.env.PATH;\nexport const term = process.env.PATHEXT;\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      assert.equal(findingsFor(report.findings, 'env/missing-variable').length, 0);
    } finally {
      await project.cleanup();
    }
  });
});

describe('scanner safety', () => {
  it('never modifies project files', async () => {
    const files = {
      'package.json': baseManifest(),
      'src/index.js': "import './missing';\nexport const a = 1;\n",
      '.gitignore': 'node_modules/\n',
    };
    const project = await createTempProject(files);
    try {
      const before = await Promise.all(
        Object.keys(files).map(async (file) => {
          const { readFile } = await import('node:fs/promises');
          return [file, await readFile(`${project.root}/${file}`, 'utf8')];
        }),
      );
      await scan(project.root);
      const after = await Promise.all(
        Object.keys(files).map(async (file) => {
          const { readFile } = await import('node:fs/promises');
          return [file, await readFile(`${project.root}/${file}`, 'utf8')];
        }),
      );
      assert.deepEqual(after, before);
      const { readdir } = await import('node:fs/promises');
      const entries = await readdir(project.root);
      assert.deepEqual(entries.sort(), ['.gitignore', 'package.json', 'src']);
    } finally {
      await project.cleanup();
    }
  });

  it('handles malformed configuration files without crashing', async () => {
    const project = await createTempProject({
      'package.json': baseManifest(),
      'tsconfig.json': '{ not: valid json',
      'src/index.ts': 'export const a: number = 1;\n',
      '.gitignore': 'node_modules/\n',
    });
    try {
      const report = await scan(project.root);
      const [finding] = findingsFor(report.findings, 'structure/invalid-tsconfig');
      assert.ok(finding);
      assert.equal(
        report.checks.some((check) => check.status === 'error'),
        false,
      );
    } finally {
      await project.cleanup();
    }
  });
});
