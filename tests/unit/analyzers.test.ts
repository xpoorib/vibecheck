import { describe, it, expect } from 'vitest';
import { runScan } from '../../src/core/engine.js';
import { makeProject, VALID_TS_PROJECT, BROKEN_PROJECT } from '../helpers.js';

async function scan(files: Record<string, string>) {
  const { root, cleanup } = makeProject(files);
  try {
    return await runScan({ root });
  } finally {
    cleanup();
  }
}

describe('import analyzer', () => {
  it('resolves valid relative and .js->.ts imports with no errors', async () => {
    const { report } = await scan(VALID_TS_PROJECT);
    expect(report.findings.filter((f) => f.ruleId === 'imports/unresolved')).toEqual([]);
  });

  it('detects unresolved imports and undeclared packages', async () => {
    const { report } = await scan(BROKEN_PROJECT);
    const ids = report.findings.map((f) => f.ruleId);
    expect(ids).toContain('imports/unresolved');
    expect(ids).toContain('imports/missing-package');
  });

  it('resolves tsconfig aliases', async () => {
    const { report } = await scan({
      'package.json': JSON.stringify({ name: 'x' }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: { strict: true, paths: { '@/*': ['./src/*'] } },
      }),
      'src/util.ts': 'export const u = 1;\n',
      'src/main.ts': `import { u } from '@/util';\nexport const v = u;\n`,
    });
    expect(report.findings.filter((f) => f.ruleId === 'imports/unresolved')).toEqual([]);
  });

  it('detects circular dependencies', async () => {
    const { report } = await scan({
      'package.json': JSON.stringify({ name: 'x' }),
      'src/a.ts': `import { b } from './b.js';\nexport const a = b;\n`,
      'src/b.ts': `import { a } from './a.js';\nexport const b = a;\n`,
    });
    expect(report.findings.map((f) => f.ruleId)).toContain('imports/circular-dependency');
  });
});

describe('dependency analyzer', () => {
  it('flags invalid version ranges and missing lockfile', async () => {
    const { report } = await scan(BROKEN_PROJECT);
    const ids = report.findings.map((f) => f.ruleId);
    expect(ids).toContain('dependencies/invalid-version-range');
    expect(ids).toContain('dependencies/missing-lockfile');
  });
});

describe('environment analyzer', () => {
  it('flags undocumented vars and non-gitignored .env without reading secrets', async () => {
    const { report } = await scan(BROKEN_PROJECT);
    const ids = report.findings.map((f) => f.ruleId);
    expect(ids).toContain('environment/undocumented-variable');
    expect(ids).toContain('environment/env-not-gitignored');
    // the real secret value from .env must never appear in the report
    expect(JSON.stringify(report)).not.toContain('password123');
  });

  it('accepts documented vars', async () => {
    const { report } = await scan(VALID_TS_PROJECT);
    expect(report.findings.filter((f) => f.ruleId.startsWith('environment/'))).toEqual([]);
  });
});

describe('security analyzer', () => {
  it('detects hardcoded keys and eval, and redacts secret values', async () => {
    const { report } = await scan(BROKEN_PROJECT);
    const ids = report.findings.map((f) => f.ruleId);
    expect(ids).toContain('security/generic-api-key');
    expect(ids).toContain('security/eval');
    expect(JSON.stringify(report)).not.toContain('sk-live-1234567890abcdef1234567890');
  });
});

describe('quality analyzer', () => {
  it('detects console.log, TODO and empty catch in broken fixture', async () => {
    const { report } = await scan(BROKEN_PROJECT);
    const ids = report.findings.map((f) => f.ruleId);
    expect(ids).toContain('quality/console-log');
    expect(ids).toContain('quality/todo-marker');
    expect(ids).toContain('quality/empty-catch');
  });

  it('detects unused imports', async () => {
    const { report } = await scan({
      'package.json': JSON.stringify({ name: 'x' }),
      'src/a.ts': `import { used, unused } from './b.js';\nexport const v = used;\n`,
      'src/b.ts': `export const used = 1; export const unused = 2;\n`,
    });
    const f = report.findings.find((x) => x.ruleId === 'quality/unused-import');
    expect(f?.evidence).toBe('unused');
  });
});

describe('configuration analyzer', () => {
  it('flags strict:false', async () => {
    const { report } = await scan(BROKEN_PROJECT);
    expect(report.findings.map((f) => f.ruleId)).toContain(
      'configuration/tsconfig-strict-disabled',
    );
  });
});

describe('redaction', () => {
  it('redacts assignment values and tokens', async () => {
    const { redactSnippet } = await import('../../src/security/redact.js');
    expect(redactSnippet(`const apiKey = "supersecretvalue123"`)).not.toContain(
      'supersecretvalue123',
    );
    expect(redactSnippet(`Authorization: Bearer abcdefghijklmnopqrstuvwxyz`)).not.toContain(
      'abcdefghijklmnopqrstuvwxyz',
    );
  });
});
