import { describe, it, expect } from 'vitest';
import { discoverProject } from '../../src/core/discovery.js';
import { scanFiles } from '../../src/core/scanner.js';
import { loadConfig, ConfigSchema } from '../../src/core/config.js';
import { makeProject, VALID_TS_PROJECT } from '../helpers.js';

describe('project discovery', () => {
  it('detects frameworks, languages, package manager and test frameworks', () => {
    const { root, cleanup } = makeProject(VALID_TS_PROJECT);
    try {
      const project = discoverProject(root, scanFiles(root, []));
      expect(project.name).toBe('fixture-app');
      expect(project.packageManager).toBe('npm');
      expect(project.frameworks).toContain('React');
      expect(project.languages).toContain('TypeScript');
      expect(project.testFrameworks).toContain('Vitest');
      expect(project.buildTools).toContain('TypeScript');
      expect(project.hasTsConfig).toBe(true);
      expect(project.envExampleFiles).toContain('.env.example');
      expect(project.gitignoreHasEnv).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('parses tsconfig path aliases', () => {
    const { root, cleanup } = makeProject({
      'package.json': '{}',
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
      'src/a.ts': 'export const a = 1;\n',
    });
    try {
      const project = discoverProject(root, scanFiles(root, []));
      expect(project.tsConfigPathAliases['@/*']).toEqual(['./src/*']);
    } finally {
      cleanup();
    }
  });

  it('handles an empty directory', () => {
    const { root, cleanup } = makeProject({});
    try {
      const project = discoverProject(root, scanFiles(root, []));
      expect(project.packageJson).toBeNull();
      expect(project.frameworks).toEqual([]);
    } finally {
      cleanup();
    }
  });
});

describe('configuration', () => {
  it('validates config schema and rejects bad values', () => {
    expect(ConfigSchema.safeParse({ failOn: 'bogus' }).success).toBe(false);
    expect(ConfigSchema.safeParse({ failOn: 'critical', maxFileLines: 500 }).success).toBe(true);
  });

  it('throws a descriptive error for invalid config file', () => {
    const { root, cleanup } = makeProject({ '.vibecheckrc.json': '{ invalid json' });
    try {
      expect(() => loadConfig(root)).toThrow(/Invalid JSON/);
    } finally {
      cleanup();
    }
  });

  it('loads package.json vibecheck key', () => {
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({ name: 'x', vibecheck: { failOn: 'critical' } }),
    });
    try {
      const { config, source } = loadConfig(root);
      expect(config.failOn).toBe('critical');
      expect(source).toContain('package.json');
    } finally {
      cleanup();
    }
  });
});
