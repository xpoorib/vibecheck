import { describe, it, expect } from 'vitest';
import { runScan } from '../../src/core/engine.js';
import {
  formatHtml,
  formatJson,
  formatMarkdown,
  formatGithub,
  formatTerminal,
  sortFindings,
} from '../../src/reporters/reporters.js';
import { applyBaseline, readBaseline, writeBaseline } from '../../src/core/baseline.js';
import { makeProject, BROKEN_PROJECT, VALID_TS_PROJECT } from '../helpers.js';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

describe('reporters', () => {
  it('produce consistent totals across formats', async () => {
    const { root, cleanup } = makeProject(BROKEN_PROJECT);
    try {
      const { report } = await runScan({ root });
      const json = JSON.parse(formatJson(report)) as { findings: unknown[]; total: number };
      expect(json.findings.length).toBe(report.total);
      expect(json.total).toBe(report.total);
      const md = formatMarkdown(report);
      expect(md).toContain('# VibeCheck Report');
      expect(md).toContain('## Summary');
      const html = formatHtml(report);
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('VibeCheck Report');
      // html must escape content
      expect(html).not.toContain('<script>alert');
      const gh = formatGithub(report);
      expect(gh).toContain('::');
      const term = formatTerminal(report, false);
      expect(term).toContain('Summary');
      // severity ordering: critical/high first
      const sorted = sortFindings(report.findings);
      if (sorted.length > 1) {
        const ranks = { critical: 5, high: 4, medium: 3, low: 2, info: 1 };
        for (let i = 1; i < sorted.length; i++) {
          expect(ranks[sorted[i - 1]!.severity]).toBeGreaterThanOrEqual(ranks[sorted[i]!.severity]);
        }
      }
    } finally {
      cleanup();
    }
  });

  it('escapes HTML in findings', async () => {
    const { root, cleanup } = makeProject({
      'package.json': JSON.stringify({ name: 'x<script>alert(1)</script>' }),
      'src/a.ts': 'export const x = 1;\n',
    });
    try {
      const { report } = await runScan({ root });
      const html = formatHtml(report);
      expect(html).not.toContain('<script>alert(1)</script>');
    } finally {
      cleanup();
    }
  });

  it('baseline round-trips and hides known findings', async () => {
    const { root, cleanup } = makeProject(BROKEN_PROJECT);
    try {
      const { report } = await runScan({ root });
      const baselinePath = join(root, 'baseline.json');
      writeBaseline(report, baselinePath);
      expect(existsSync(baselinePath)).toBe(true);
      const set = readBaseline(baselinePath);
      const { kept, baselined } = applyBaseline(report, set);
      expect(kept).toEqual([]);
      expect(baselined.length).toBe(report.total);
    } finally {
      cleanup();
    }
  });

  it('valid project scans clean of high/critical findings', async () => {
    const { root, cleanup } = makeProject(VALID_TS_PROJECT);
    try {
      const { report } = await runScan({ root });
      expect(
        report.findings.filter((f) => f.severity === 'critical' || f.severity === 'high'),
      ).toEqual([]);
    } finally {
      cleanup();
    }
  });
});
