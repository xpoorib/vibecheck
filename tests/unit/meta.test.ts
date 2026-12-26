import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { VERSION } from '../../src/version.js';
import {
  renderWorkflowTemplate,
  WORKFLOW_PATH,
} from '../../src/integrations/github-actions/workflow.js';
import { RULES, rulesByCategory } from '../../src/core/rules.js';
import type { RuleDefinition } from '../../src/core/rules.js';
import type { VibeCheckConfig } from '../../src/types/config.js';
import { scannerIds } from '../../src/core/registry.js';
import { repoRoot } from '../helpers.js';

describe('package metadata', () => {
  it('keeps the version constant in sync with package.json', async () => {
    const raw = await readFile(path.join(repoRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { version: string };
    assert.equal(VERSION, pkg.version);
  });

  it('declares no runtime dependencies', async () => {
    const raw = await readFile(path.join(repoRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { dependencies?: Record<string, string> };
    assert.deepEqual(pkg.dependencies ?? {}, {});
  });

  it('exposes the CLI binary', async () => {
    const raw = await readFile(path.join(repoRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { bin?: Record<string, string> };
    assert.equal(pkg.bin?.vibecheck, './bin/vibecheck.js');
  });
});

describe('rule registry', () => {
  it('has unique, namespaced rule ids', () => {
    const ids = Object.keys(RULES);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z]+\/[a-z0-9-]+$/);
  });

  it('groups rules by category', () => {
    const grouped = rulesByCategory();
    const total = [...grouped.values()].reduce((sum, list) => sum + list.length, 0);
    assert.equal(total, Object.keys(RULES).length);
    assert.ok(grouped.has('imports'));
    assert.ok(grouped.has('security'));
  });

  it('registers every check exactly once', () => {
    const ids = scannerIds();
    assert.equal(new Set(ids).size, ids.length);
    for (const id of [
      'project',
      'structure',
      'imports',
      'dependencies',
      'environment',
      'security',
      'quality',
      'typescript',
      'eslint',
      'build',
    ]) {
      assert.ok(ids.includes(id), `missing scanner ${id}`);
    }
  });
});

describe('documentation', () => {
  it('documents every rule id and docs anchor', async () => {
    const rulesDoc = await readFile(path.join(repoRoot, 'docs', 'rules.md'), 'utf8');
    for (const [id, rule] of Object.entries(RULES) as Array<[string, RuleDefinition]>) {
      assert.ok(rulesDoc.includes(`\`${id}\``), `docs/rules.md is missing ${id}`);
      assert.ok(
        rulesDoc.includes(
          `## ${(rule.docs ?? rule.category)[0]!.toUpperCase()}${(rule.docs ?? rule.category).slice(1)}`,
        ),
        `docs/rules.md is missing the ${rule.docs ?? rule.category} section`,
      );
    }
  });

  it('keeps the README honest about installation and exit codes', async () => {
    const readme = await readFile(path.join(repoRoot, 'README.md'), 'utf8');
    assert.match(readme, /npm run build/);
    assert.match(readme, /@xpoorib\/vibecheck/);
    assert.match(readme, /Exit codes/);
    assert.match(readme, /does \*\*not\*\* claim a project is secure/);
    assert.match(readme, /MIT/);
  });

  it('lists the current version in the changelog', async () => {
    const changelog = await readFile(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');
    assert.ok(changelog.includes(`## [${VERSION}]`));
  });

  it('ships the rules reference with the package', async () => {
    const raw = await readFile(path.join(repoRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { files: string[] };
    assert.ok(pkg.files.includes('docs/rules.md'));
    assert.ok(pkg.files.includes('dist'));
    assert.ok(pkg.files.includes('bin'));
  });
});

describe('configuration schema', () => {
  it('describes every key used by the repository configuration', async () => {
    const schema = JSON.parse(
      await readFile(path.join(repoRoot, 'docs', 'config.schema.json'), 'utf8'),
    ) as { properties: Record<string, unknown> };
    const rawConfig = await readFile(path.join(repoRoot, 'vibecheck.config.json'), 'utf8');
    const config = JSON.parse(rawConfig) as VibeCheckConfig;
    for (const key of Object.keys(config)) {
      assert.ok(schema.properties[key], `schema is missing "${key}"`);
    }
  });

  it('has a valid shape for editor tooling', async () => {
    const schema = JSON.parse(
      await readFile(path.join(repoRoot, 'docs', 'config.schema.json'), 'utf8'),
    ) as { $schema: string; additionalProperties: boolean };
    assert.match(schema.$schema, /json-schema\.org/);
    assert.equal(schema.additionalProperties, false);
  });
});

describe('GitHub Actions template', () => {
  it('renders a workflow that runs the scan and uploads reports', () => {
    const yaml = renderWorkflowTemplate();
    assert.match(yaml, /^name: VibeCheck/m);
    assert.match(yaml, /runs-on: ubuntu-latest/);
    assert.match(yaml, /@xpoorib\/vibecheck@latest scan \. --ci/);
    assert.match(yaml, /upload-artifact/);
    assert.match(yaml, /permissions:\n {2}contents: read/);
    assert.match(yaml, /branches: \[main\]/);
    assert.equal(yaml.includes('pull_request:'), true);
  });

  it('supports pnpm projects and optional build validation', () => {
    const yaml = renderWorkflowTemplate({
      packageManager: 'pnpm',
      runBuild: true,
      branch: 'develop',
    });
    assert.match(yaml, /pnpm\/action-setup/);
    assert.match(yaml, /--build/);
    assert.match(yaml, /branches: \[develop\]/);
  });

  it('uses the documented workflow path', () => {
    assert.equal(WORKFLOW_PATH, '.github/workflows/vibecheck.yml');
  });
});
