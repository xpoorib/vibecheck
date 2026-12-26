import { makeFinding } from '../finding.js';
import { extractImports } from '../core/imports.js';
import type { Analyzer, Finding } from '../types/index.js';

const CODE_RE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;

export const qualityAnalyzer: Analyzer = {
  id: 'quality',
  name: 'Code Quality Analyzer',
  description:
    'Unused imports, debug statements, empty catch blocks, TODO/FIXME markers and suppressions.',
  run(ctx) {
    const findings: Finding[] = [];
    for (const file of ctx.files) {
      if (!CODE_RE.test(file.relPath)) continue;
      // unused imports
      const imports = extractImports(file.content);
      for (const imp of imports) {
        for (const name of imp.importedNames) {
          // count occurrences outside the import statements: simple whole-file count minus import lines
          const linesWithoutImport = file.lines
            .filter((l) => !/^\s*import\b/.test(l) && !/^\s*export\b.*\bfrom\b/.test(l))
            .join('\n');
          const re = new RegExp(`\\b${name}\\b`);
          if (!re.test(linesWithoutImport)) {
            findings.push(
              makeFinding({
                ruleId: 'quality/unused-import',
                analyzer: 'quality',
                severity: 'low',
                title: 'Unused import',
                message: `'${name}' is imported from '${imp.specifier}' but never used.`,
                file: file.relPath,
                line: imp.line,
                evidence: name,
                suggestion: 'Remove the unused import (or use it).',
                confidence: 'medium',
              }),
            );
          }
        }
      }
      file.lines.forEach((line, i) => {
        const ln = i + 1;
        const isDefinitionLine = /^\s*(ruleId|title|message|suggestion|evidence|description):/.test(
          line,
        );
        if (isDefinitionLine) return;
        if (/\bconsole\.(log|debug|trace)\s*\(/.test(line)) {
          findings.push(
            makeFinding({
              ruleId: 'quality/console-log',
              analyzer: 'quality',
              severity: 'info',
              title: 'Debug logging statement',
              message: 'console.* debugging output found in source.',
              file: file.relPath,
              line: ln,
              evidence: line.trim().slice(0, 120),
              suggestion: 'Remove debug logging or route it through a logger gated by environment.',
              confidence: 'high',
            }),
          );
        }
        if (/\bdebugger\b\s*;?/.test(line)) {
          findings.push(
            makeFinding({
              ruleId: 'quality/debugger',
              analyzer: 'quality',
              severity: 'medium',
              title: 'debugger statement',
              message: 'A debugger statement was left in the code.',
              file: file.relPath,
              line: ln,
              evidence: line.trim().slice(0, 120),
              suggestion: 'Remove the debugger statement.',
            }),
          );
        }
        const todo = line.match(/(?:\/\/|\/\*|\*)\s*(TODO|FIXME|XXX|HACK)\b[:]?\s*(.*)$/);
        if (todo?.[1]) {
          findings.push(
            makeFinding({
              ruleId: `quality/${todo[1].toLowerCase()}-marker`,
              analyzer: 'quality',
              severity: 'info',
              title: `${todo[1]} marker`,
              message: `${todo[1]} marker found${todo[2] ? `: ${todo[2].trim().slice(0, 100)}` : ''}.`,
              file: file.relPath,
              line: ln,
              evidence: line.trim().slice(0, 120),
              suggestion: 'Track this work in an issue tracker instead of leaving markers in code.',
              confidence: 'high',
            }),
          );
        }
        if (/@ts-(ignore|nocheck|expect-error)\b/.test(line)) {
          findings.push(
            makeFinding({
              ruleId: 'quality/ts-suppression',
              analyzer: 'quality',
              severity: 'low',
              title: 'TypeScript suppression comment',
              message: 'A @ts-ignore/@ts-nocheck/@ts-expect-error suppression hides a type error.',
              file: file.relPath,
              line: ln,
              evidence: line.trim().slice(0, 120),
              suggestion:
                'Fix the underlying type error, or keep the suppression narrow and documented.',
              confidence: 'high',
            }),
          );
        }
        if (/^\s*(?:\/\/|\/\*|\*).*eslint-disable(?![-\w])/.test(line)) {
          findings.push(
            makeFinding({
              ruleId: 'quality/eslint-disable-file',
              analyzer: 'quality',
              severity: 'info',
              title: 'Broad eslint-disable',
              message: 'A file- or block-wide eslint-disable comment was found.',
              file: file.relPath,
              line: ln,
              evidence: line.trim().slice(0, 120),
              suggestion: 'Prefer disabling only the specific rule and line.',
              confidence: 'high',
            }),
          );
        }
      });
      // empty catch blocks
      const emptyCatch = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
      for (const m of file.content.matchAll(emptyCatch)) {
        if ((m[0] ?? '').includes('\\')) continue; // matched inside a regex literal definition
        const before = file.content.slice(0, m.index ?? 0);
        const line = before.split('\n').length;
        findings.push(
          makeFinding({
            ruleId: 'quality/empty-catch',
            analyzer: 'quality',
            severity: 'medium',
            title: 'Empty catch block',
            message: 'An empty catch block silently swallows errors.',
            file: file.relPath,
            line,
            evidence: 'catch {}',
            suggestion:
              'Log, handle or rethrow the error; if ignoring is intentional, say what and why.',
            confidence: 'high',
          }),
        );
      }
      // catch with only a comment
      const commentCatch = /catch\s*(?:\([^)]*\))?\s*\{\s*(\/\/[^\n]*|\/\*[\s\S]*?\*\/)\s*\}/g;
      for (const m of file.content.matchAll(commentCatch)) {
        if ((m[0] ?? '').includes('\\')) continue;
        const before = file.content.slice(0, m.index ?? 0);
        const line = before.split('\n').length;
        findings.push(
          makeFinding({
            ruleId: 'quality/empty-catch',
            analyzer: 'quality',
            severity: 'low',
            title: 'Catch block with only a comment',
            message: 'The catch block contains only a comment and does not handle the error.',
            file: file.relPath,
            line,
            evidence: (m[1] ?? '').trim().slice(0, 120),
            suggestion: 'Handle or log the error explicitly.',
            confidence: 'high',
          }),
        );
      }
    }
    return { findings };
  },
};
