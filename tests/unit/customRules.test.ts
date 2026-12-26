import { describe, it, expect } from 'vitest';
import { runScan } from '../../src/core/engine.js';
import { loadCustomRules } from '../../src/analyzers/customRules.js';
import { makeProject } from '../helpers.js';

const RULE_FILE = JSON.stringify({
  rules: [
    {
      id: 'no-foo-bar',
      severity: 'high',
      title: 'fooBar is banned',
      message: 'Do not use fooBar.',
      pattern: '\\bfooBar\\b',
      files: ['src/**/*.ts'],
      suggestion: 'Use bazQux instead.',
    },
  ],
});

describe('declarative custom rules', () => {
  it('flags matches with the custom rule id and severity', async () => {
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({ name: 'x' }),
      'src/a.ts': 'export const fooBar = 1;\nexport const other = 2;\n',
      '.vibecheck/rules/no-foo.json': RULE_FILE,
    });
    try {
      const { report } = await runScan({ root });
      const f = report.findings.find((x) => x.ruleId === 'custom/no-foo-bar');
      expect(f).toBeDefined();
      expect(f?.severity).toBe('high');
      expect(f?.file).toBe('src/a.ts');
      expect(f?.line).toBe(1);
      expect(f?.suggestion).toContain('bazQux');
    } finally {
      cleanup();
    }
  });

  it('respects file globs (no match outside src/)', async () => {
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({ name: 'x' }),
      'other.ts': 'export const fooBar = 1;\n',
      '.vibecheck/rules/no-foo.json': RULE_FILE,
    });
    try {
      const { report } = await runScan({ root });
      expect(report.findings.filter((f) => f.ruleId === 'custom/no-foo-bar')).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it('reports invalid rules as findings instead of crashing', async () => {
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({ name: 'x' }),
      'src/a.ts': 'export const a = 1;\n',
      '.vibecheck/rules/bad.json': JSON.stringify({
        rules: [{ id: 'Bad ID!', severity: 'high', title: 'x', pattern: '(' }],
      }),
      '.vibecheck/rules/nested.json': JSON.stringify({
        rules: [{ id: 'evil-regex', severity: 'low', title: 'x', pattern: '(a+)+$' }],
      }),
    });
    try {
      const { report } = await runScan({ root });
      const invalid = report.findings.filter((f) => f.ruleId === 'custom-rules/invalid-rule');
      expect(invalid.length).toBeGreaterThanOrEqual(2);
      const loaded = loadCustomRules(root);
      expect(loaded.rules).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it('can be disabled via configuration', async () => {
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({ name: 'x' }),
      '.vibecheckrc.json': JSON.stringify({ disabledAnalyzers: ['custom-rules'] }),
      'src/a.ts': 'export const fooBar = 1;\n',
      '.vibecheck/rules/no-foo.json': RULE_FILE,
    });
    try {
      const { report } = await runScan({ root });
      expect(report.findings.filter((f) => f.ruleId.startsWith('custom/'))).toEqual([]);
      expect(report.analyzers.find((a) => a.id === 'custom-rules')?.status).toBe('skipped');
    } finally {
      cleanup();
    }
  });

  it('root .vibecheck/rules/no-var.json example parses', () => {
    const loaded = loadCustomRules(process.cwd());
    expect(loaded.errors).toEqual([]);
    expect(loaded.rules.map((r) => r.id)).toContain('no-var');
  });
});
