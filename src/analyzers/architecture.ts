import { createHash } from 'node:crypto';
import { makeFinding } from '../finding.js';
import { buildLocalGraph } from './imports.js';
import type { Analyzer, Finding } from '../types/index.js';

export const architectureAnalyzer: Analyzer = {
  id: 'architecture',
  name: 'Architecture Analyzer',
  description:
    'Oversized files, high fan-in coupling and duplicate files (heuristic, configurable).',
  run(ctx) {
    const findings: Finding[] = [];
    const graph = buildLocalGraph(ctx.files, ctx.root, ctx.project.tsConfigPathAliases);

    // fan-in
    const fanIn = new Map<string, number>();
    for (const targets of graph.values())
      for (const t of targets) fanIn.set(t, (fanIn.get(t) ?? 0) + 1);
    for (const [file, count] of fanIn) {
      if (count > ctx.config.maxFanIn) {
        findings.push(
          makeFinding({
            ruleId: 'architecture/high-fan-in',
            analyzer: 'architecture',
            severity: 'low',
            title: 'Highly coupled module',
            message: `'${file}' is imported by ${count} other files (threshold ${ctx.config.maxFanIn}), making it a change hotspot.`,
            file,
            evidence: `${count} importers`,
            suggestion:
              'Consider splitting stable contracts from implementation, or documenting this module as a public API.',
            confidence: 'medium',
          }),
        );
      }
    }

    // oversized files (lockfiles are generated; size is expected there)
    for (const f of ctx.files) {
      if (/(^|\/)package-lock\.json$/.test(f.relPath)) continue;
      if (f.lines.length > ctx.config.maxFileLines) {
        findings.push(
          makeFinding({
            ruleId: 'architecture/oversized-file',
            analyzer: 'architecture',
            severity: 'low',
            title: 'Oversized file',
            message: `'${f.relPath}' has ${f.lines.length} lines (threshold ${ctx.config.maxFileLines}).`,
            file: f.relPath,
            evidence: `${f.lines.length} lines`,
            suggestion: 'Split responsibilities into smaller, focused modules.',
            confidence: 'high',
          }),
        );
      }
    }

    // duplicate files (exact content hash, non-trivial size)
    const byHash = new Map<string, string[]>();
    for (const f of ctx.files) {
      if (f.content.trim().length < 64) continue;
      const h = createHash('sha256').update(f.content).digest('hex');
      const arr = byHash.get(h) ?? [];
      arr.push(f.relPath);
      byHash.set(h, arr);
    }
    for (const arr of byHash.values()) {
      if (arr.length > 1) {
        findings.push(
          makeFinding({
            ruleId: 'architecture/duplicate-file',
            analyzer: 'architecture',
            severity: 'low',
            title: 'Duplicate files',
            message: `Files with identical contents: ${arr.join(', ')}.`,
            file: arr[0],
            evidence: arr.join(', '),
            suggestion: 'Deduplicate into a shared module imported by both locations.',
            confidence: 'high',
          }),
        );
      }
    }
    return { findings };
  },
};
