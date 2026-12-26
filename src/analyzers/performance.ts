import { makeFinding } from '../finding.js';
import type { Analyzer, Finding } from '../types/index.js';

/** Static heuristics only — these are not runtime measurements. */
export const performanceAnalyzer: Analyzer = {
  id: 'performance',
  name: 'Performance Analyzer',
  description:
    'Static performance heuristics (large files, await-in-loop, exponential patterns). Not runtime benchmarks.',
  run(ctx) {
    const findings: Finding[] = [];
    const warnLines = Math.max(300, Math.floor(ctx.config.maxFileLines / 2));
    for (const f of ctx.files) {
      if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f.relPath)) continue;
      if (f.lines.length > warnLines && f.lines.length <= ctx.config.maxFileLines) {
        findings.push(
          makeFinding({
            ruleId: 'performance/large-file',
            analyzer: 'performance',
            severity: 'info',
            title: 'Large source file',
            message: `'${f.relPath}' has ${f.lines.length} lines; large modules slow down tooling and review.`,
            file: f.relPath,
            evidence: `${f.lines.length} lines`,
            suggestion: 'Consider splitting the module.',
            confidence: 'medium',
          }),
        );
      }
      // await inside a loop body: track braces only while inside a for/while block.
      let inLoop = false;
      let loopDepth = 0;
      let pendingLoop = false;
      f.lines.forEach((rawLine, i) => {
        const stripped = rawLine
          .replace(/'(?:\\'|[^'])*'/g, "''")
          .replace(/"(?:\\"|[^"])*"/g, '""')
          .replace(/`(?:\\`|[^`$]|\$\{[^}]*\})*`/g, '``');
        const code = stripped.replace(/^\s*(\/\/|\*).*$/, '').replace(/\/\/.*$/, '');
        const isLoop = /\b(for|while)\s*\(/.test(code);
        if (isLoop) pendingLoop = true;
        const opens = (code.match(/\{/g) ?? []).length;
        const closes = (code.match(/\}/g) ?? []).length;
        const awaitHere = /\bawait\b/.test(code);
        if (
          awaitHere &&
          (inLoop ||
            (isLoop && !code.trim().startsWith('for') === false ? true : isLoop && awaitHere))
        ) {
          // report only when genuinely inside a loop (handled below for inLoop); same-line check:
          if (inLoop || isLoop) {
            findings.push(
              makeFinding({
                ruleId: 'performance/await-in-loop',
                analyzer: 'performance',
                severity: 'low',
                title: 'await inside a loop',
                message:
                  'Awaiting inside a loop serializes asynchronous work; it may be intentional, but often Promise.all is faster.',
                file: f.relPath,
                line: i + 1,
                evidence: rawLine.trim().slice(0, 120),
                suggestion:
                  'If order does not matter, collect promises and await them together with Promise.all (mind rate limits).',
                confidence: 'low',
              }),
            );
          }
        }
        if (pendingLoop && opens > 0) {
          inLoop = true;
          loopDepth = opens;
          pendingLoop = false;
        } else if (inLoop) {
          loopDepth += opens;
        }
        if (inLoop) loopDepth -= closes;
        if (inLoop && loopDepth <= 0) {
          inLoop = false;
          loopDepth = 0;
        }
        if (!inLoop && pendingLoop && closes > 0 && opens === 0) pendingLoop = false;
      });
      // exponential regex-ish nested quantifiers
      f.lines.forEach((line, i) => {
        if (/\([^)]*[+*][^)]*\)[+*]/.test(line) && line.includes('/')) {
          findings.push(
            makeFinding({
              ruleId: 'performance/complex-regex',
              analyzer: 'performance',
              severity: 'info',
              title: 'Potentially catastrophic regex',
              message:
                'Nested quantifiers in a regex can cause exponential backtracking on adversarial input.',
              file: f.relPath,
              line: i + 1,
              evidence: line.trim().slice(0, 120),
              suggestion: 'Simplify the pattern or bound input length before matching.',
              confidence: 'low',
            }),
          );
        }
      });
    }
    return { findings };
  },
};
