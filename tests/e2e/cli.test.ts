import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
import { join, resolve } from 'node:path';
import { makeProject, BROKEN_PROJECT, VALID_TS_PROJECT } from '../helpers.js';

const CLI = resolve(process.cwd(), 'dist/cli/index.js');

function runCli(args: string[], cwd: string): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('node', [CLI, ...args], { cwd, encoding: 'utf8', shell: false });
    return { status: 0, stdout, stderr: '' };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { status: err.status ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

describe('CLI e2e', () => {
  it('--help and --version work', () => {
    const help = runCli(['--help'], process.cwd());
    expect(help.stdout).toContain('Usage:');
    expect(help.stdout).toContain('scan');
    const ver = runCli(['--version'], process.cwd());
    expect(ver.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('scan --format json on broken project exits non-zero with findings', () => {
    const { root, cleanup } = makeProject(BROKEN_PROJECT);
    try {
      const res = runCli(['scan', root, '--format', 'json'], root);
      expect(res.status).toBe(1);
      const parsed = JSON.parse(res.stdout) as {
        findings: Array<{ ruleId: string }>;
        total: number;
      };
      expect(parsed.total).toBeGreaterThan(3);
      expect(parsed.findings.map((f) => f.ruleId)).toContain('imports/unresolved');
    } finally {
      cleanup();
    }
  });

  it('scan on valid project exits 0', () => {
    const { root, cleanup } = makeProject(VALID_TS_PROJECT);
    try {
      const res = runCli(['scan', root, '--format', 'json', '--fail-on', 'critical'], root);
      expect(res.status).toBe(0);
    } finally {
      cleanup();
    }
  });

  it('scan --format html and markdown write reports', () => {
    const { root, cleanup } = makeProject(BROKEN_PROJECT);
    try {
      const html = runCli(['scan', root, '--format', 'html', '-o', 'report.html'], root);
      expect(existsSync(join(root, 'report.html'))).toBe(true);
      expect(readFileSync(join(root, 'report.html'), 'utf8')).toContain('<!DOCTYPE html>');
      const md = runCli(['scan', root, '--format', 'markdown', '-o', 'report.md'], root);
      expect(readFileSync(join(root, 'report.md'), 'utf8')).toContain('# VibeCheck Report');
      void html;
      void md;
    } finally {
      cleanup();
    }
  });

  it('scan --ci emits GitHub annotations', () => {
    const { root, cleanup } = makeProject(BROKEN_PROJECT);
    try {
      const res = runCli(['scan', root, '--ci'], root);
      expect(res.stdout).toContain('::');
      expect(res.status).toBe(1);
    } finally {
      cleanup();
    }
  });

  it('init creates config and config command prints it', () => {
    const { root, cleanup } = makeProject({ 'package.json': '{}' });
    try {
      const init = runCli(['init', root], root);
      expect(init.status).toBe(0);
      expect(existsSync(join(root, '.vibecheckrc.json'))).toBe(true);
      const cfg = runCli(['config', root], root);
      expect(cfg.stdout).toContain('failOn');
    } finally {
      cleanup();
    }
  });

  it('doctor reports environment', () => {
    const { root, cleanup } = makeProject(VALID_TS_PROJECT);
    try {
      const res = runCli(['doctor', root], root);
      expect(res.stdout).toContain('VibeCheck Doctor');
      expect(res.stdout).toContain('Node.js');
    } finally {
      cleanup();
    }
  });

  it('baseline write + load suppresses known findings', () => {
    const { root, cleanup } = makeProject(BROKEN_PROJECT);
    try {
      runCli(
        ['scan', root, '--format', 'json', '-o', 'out.json', '--write-baseline', 'baseline.json'],
        root,
      );
      expect(existsSync(join(root, 'baseline.json'))).toBe(true);
      const res = runCli(['scan', root, '--format', 'json', '--baseline', 'baseline.json'], root);
      const parsed = JSON.parse(res.stdout) as { total: number; baselinedCount: number };
      expect(parsed.total).toBe(0);
      expect(parsed.baselinedCount).toBeGreaterThan(0);
      expect(res.status).toBe(0);
    } finally {
      cleanup();
    }
  });

  it('runs when invoked through a symlink (npm bin shim regression)', () => {
    const link = pathJoin(tmpdir(), `vibecheck-bin-${process.pid}`);
    try {
      symlinkSync(CLI, link);
    } catch {
      return;
    }
    const out = execFileSync('node', [link, '--version'], { encoding: 'utf8', shell: false });
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('scan --execute does not run scripts by default (build script with side effect)', () => {
    // fixture whose build script would create a marker file if executed
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({
        name: 'x',
        scripts: { build: "node -e \"require('fs').writeFileSync('BUILT','1')\"" },
      }),
      'src/a.ts': 'export const a = 1;\n',
    });
    try {
      runCli(['scan', root, '--format', 'json'], root);
      expect(existsSync(join(root, 'BUILT'))).toBe(false);
    } finally {
      cleanup();
    }
  });
});
