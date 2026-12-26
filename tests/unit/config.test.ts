import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import path from 'node:path';
import { ConfigError, loadConfig, resolveOptions, validateConfig } from '../../src/core/config.js';
import { DEFAULT_SEVERITY_WEIGHTS } from '../../src/types/config.js';
import { createTempProject, repoRoot } from '../helpers.js';

describe('validateConfig', () => {
  it('accepts a fully specified configuration', () => {
    const { config, warnings } = validateConfig(
      {
        failOn: 'medium',
        ignore: ['dist/**'],
        ignoreRules: ['quality/todo'],
        severity: { 'quality/unused-file': 'info', 'security/generic-secret': 'off' },
        checks: { build: false },
        tools: { audit: false },
        build: { enabled: true, command: 'npm run build', timeoutMs: 60_000 },
        environment: { ignore: ['MY_VAR'] },
        quality: { maxMarkersPerFile: 10, detectUnusedFiles: false },
        score: { weights: { critical: 30 }, passThreshold: 80 },
        report: { formats: ['terminal', 'json'], outputDir: 'reports' },
      },
      'vibecheck.config.json',
    );
    assert.deepEqual(warnings, []);
    assert.equal(config.failOn, 'medium');
    assert.deepEqual(config.ignore, ['dist/**']);
    assert.equal(config.checks?.build, false);
    assert.equal(config.tools?.audit, false);
    assert.equal(config.build?.enabled, true);
    assert.equal(config.score?.passThreshold, 80);
    assert.deepEqual(config.report?.formats, ['terminal', 'json']);
  });

  it('warns about unknown keys instead of failing', () => {
    const { warnings } = validateConfig({ unknownSetting: true }, 'config.json');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /unknownSetting/);
  });

  it('warns about invalid values and ignores them', () => {
    const { config, warnings } = validateConfig(
      {
        failOn: 'blocker',
        severity: { 'a/b': 'severe' },
        checks: { nope: true, imports: 'yes' },
        maxFileSizeKb: -1,
        report: { formats: ['pdf'] },
      },
      'config.json',
    );
    assert.equal(warnings.length, 6);
    assert.equal(config.failOn, undefined);
    assert.deepEqual(config.severity, {});
    assert.deepEqual(config.checks, {});
    assert.equal(config.maxFileSizeKb, undefined);
    assert.equal(config.report?.formats, undefined);
  });

  it('rejects non-objects', () => {
    assert.throws(() => validateConfig([], 'config.json'), ConfigError);
    assert.throws(() => validateConfig('nope', 'config.json'), ConfigError);
  });
});

describe('loadConfig', () => {
  it('returns empty defaults when no configuration exists', async () => {
    const project = await createTempProject({ 'index.js': 'export const a = 1;\n' });
    try {
      const loaded = await loadConfig(project.root);
      assert.deepEqual(loaded.config, {});
      assert.equal(loaded.path, undefined);
    } finally {
      await project.cleanup();
    }
  });

  it('loads vibecheck.config.json and reports validation warnings', async () => {
    const project = await createTempProject({
      'vibecheck.config.json': JSON.stringify({ failOn: 'low', unknownKey: 1 }),
    });
    try {
      const loaded = await loadConfig(project.root);
      assert.equal(loaded.config.failOn, 'low');
      assert.equal(loaded.warnings.length, 1);
      assert.ok(loaded.path?.endsWith('vibecheck.config.json'));
    } finally {
      await project.cleanup();
    }
  });

  it('falls back to the package.json "vibecheck" field', async () => {
    const project = await createTempProject({
      'package.json': JSON.stringify({ name: 'x', vibecheck: { failOn: 'critical' } }),
    });
    try {
      const loaded = await loadConfig(project.root, {
        packageJson: { name: 'x', vibecheck: { failOn: 'critical' } },
      });
      assert.equal(loaded.config.failOn, 'critical');
      assert.equal(loaded.path, 'package.json#vibecheck');
    } finally {
      await project.cleanup();
    }
  });

  it('throws an actionable error for invalid JSON', async () => {
    const project = await createTempProject({
      'vibecheck.config.json': '{\n  "failOn": "high",\n}\n}',
    });
    try {
      await assert.rejects(
        () => loadConfig(project.root),
        (error: unknown) => {
          assert.ok(error instanceof ConfigError);
          assert.match(error.message, /not valid JSON/);
          return true;
        },
      );
    } finally {
      await project.cleanup();
    }
  });

  it('throws when an explicit config path is missing', async () => {
    await assert.rejects(
      () => loadConfig(repoRoot, { configPath: path.join(repoRoot, 'missing-config.json') }),
      ConfigError,
    );
  });

  it('returns defaults with noConfig', async () => {
    const project = await createTempProject({ 'vibecheck.config.json': '{ "failOn": "low" }' });
    try {
      const loaded = await loadConfig(project.root, { noConfig: true });
      assert.deepEqual(loaded.config, {});
    } finally {
      await project.cleanup();
    }
  });
});

describe('resolveOptions', () => {
  const base = { root: '/project', displayRoot: '.', cwd: '/project', isTTY: false };

  it('applies sensible defaults', () => {
    const options = resolveOptions({ ...base, config: {}, overrides: {} });
    assert.equal(options.failOn, 'high');
    assert.deepEqual(options.formats, ['terminal']);
    assert.equal(options.tools.typescript, true);
    assert.equal(options.tools.audit, true);
    assert.equal(options.tools.outdated, false);
    assert.equal(options.build.enabled, false);
    assert.equal(options.maxFileSizeKb, 1024);
    assert.deepEqual(options.score.weights, DEFAULT_SEVERITY_WEIGHTS);
    assert.equal(options.score.passThreshold, 70);
  });

  it('lets CLI flags win over configuration', () => {
    const options = resolveOptions({
      ...base,
      config: { failOn: 'low', maxFileSizeKb: 256, report: { formats: ['json'] } },
      overrides: { failOn: 'critical', maxFileSizeKb: 512, format: 'html' },
    });
    assert.equal(options.failOn, 'critical');
    assert.equal(options.maxFileSizeKb, 512);
    assert.deepEqual(options.formats, ['html']);
  });

  it('expands --format all', () => {
    const options = resolveOptions({ ...base, config: {}, overrides: { format: 'all' } });
    assert.deepEqual(options.formats, ['terminal', 'json', 'html']);
  });

  it('merges ignore patterns and rule overrides', () => {
    const options = resolveOptions({
      ...base,
      config: { ignore: ['dist/**'], ignoreRules: ['quality/todo'] },
      overrides: { ignore: ['vendor/**'], ignoreRules: ['deps/outdated'] },
    });
    assert.deepEqual(options.ignore, ['dist/**', 'vendor/**']);
    assert.deepEqual(options.ignoreRules, ['quality/todo', 'deps/outdated']);
  });

  it('disables tool execution with --no-tools', () => {
    const options = resolveOptions({ ...base, config: {}, overrides: { tools: false } });
    assert.equal(options.tools.typescript, false);
    assert.equal(options.tools.eslint, false);
    assert.equal(options.tools.audit, true, 'the audit flag is controlled separately');
  });

  it('converts disabled checks into skip entries', () => {
    const options = resolveOptions({
      ...base,
      config: { checks: { build: false, security: false } },
      overrides: {},
    });
    assert.deepEqual(options.skipChecks.sort(), ['build', 'security']);
  });

  it('resolves the report output directory relative to the project', () => {
    const options = resolveOptions({
      ...base,
      config: { report: { outputDir: 'reports' } },
      overrides: {},
    });
    assert.equal(options.outputDir, path.resolve('/project', 'reports'));
  });

  it('warns when --output is combined with several formats', () => {
    const options = resolveOptions({
      ...base,
      config: {},
      overrides: { format: 'all', output: 'report.out' },
    });
    assert.equal(options.configWarnings.length, 1);
  });

  it('applies environment, quality and build settings from config', () => {
    const options = resolveOptions({
      ...base,
      config: {
        environment: { ignore: ['FOO'], envFiles: ['.env.test'], publicPrefixes: ['CUSTOM_'] },
        quality: { maxMarkersPerFile: 1, detectUnusedFiles: false },
        build: { enabled: true, command: 'make', timeoutMs: 1000 },
        commandTimeoutMs: 5000,
      },
      overrides: {},
    });
    assert.deepEqual(options.environment.ignore, ['FOO']);
    assert.deepEqual(options.environment.envFiles, ['.env.test']);
    assert.deepEqual(options.environment.publicPrefixes, ['CUSTOM_']);
    assert.equal(options.quality.maxMarkersPerFile, 1);
    assert.equal(options.quality.detectUnusedFiles, false);
    assert.equal(options.build.enabled, true);
    assert.equal(options.build.command, 'make');
    assert.equal(options.commandTimeoutMs, 5000);
  });
});
