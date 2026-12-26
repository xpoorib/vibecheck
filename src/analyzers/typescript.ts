import { createCheckResult, createFinding, createSkippedCheck } from '../core/finding.js';
import type { Scanner } from '../types/findings.js';
import type { Finding } from '../types/findings.js';
import { resolveBinary } from '../utils/exec.js';
import { loadTsConfig } from '../scanners/project/tsconfig.js';

interface TsError {
  file: string;
  line: number;
  column: number;
  code: string;
  message: string;
}

/** Parse `tsc` diagnostic lines: `src/a.ts(1,2): error TS2322: message`. */
export function parseTscOutput(output: string): TsError[] {
  const errors: TsError[] = [];
  const pattern = /^(.+?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.*)$/gm;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(output)) !== null) {
    errors.push({
      file: (match[1] ?? '').replaceAll('\\', '/').replace(/^\.\//, ''),
      line: Number(match[2]),
      column: Number(match[3]),
      code: match[4] ?? 'TS0000',
      message: (match[5] ?? '').trim().slice(0, 500),
    });
  }
  return errors;
}

export const typescriptAnalyzer: Scanner = {
  id: 'typescript',
  title: 'TypeScript',
  category: 'tooling',
  async run(ctx) {
    const started = Date.now();
    if (!ctx.config.tools.typescript) {
      return createSkippedCheck(
        'typescript',
        'TypeScript',
        'Disabled with --no-tools.',
        Date.now() - started,
      );
    }
    const tsconfig = await loadTsConfig(ctx);
    if (!ctx.project.typeScript) {
      return createSkippedCheck(
        'typescript',
        'TypeScript',
        'No TypeScript files detected.',
        Date.now() - started,
      );
    }
    if (!tsconfig.exists || !tsconfig.valid) {
      return createSkippedCheck(
        'typescript',
        'TypeScript',
        tsconfig.exists
          ? 'tsconfig.json is invalid, so type checking was skipped.'
          : 'No tsconfig.json found.',
        Date.now() - started,
      );
    }

    const tsc = resolveBinary('tsc', { cwd: ctx.root });
    if (!tsc) {
      return createSkippedCheck(
        'typescript',
        'TypeScript',
        'The TypeScript compiler is not installed locally. Run your package manager install to enable type checking.',
        Date.now() - started,
      );
    }

    ctx.progress('Running tsc --noEmit');
    const result = await ctx.exec.run(
      'tsc',
      ['--noEmit', '--pretty', 'false', '-p', tsconfig.path ?? 'tsconfig.json'],
      { timeoutMs: ctx.config.commandTimeoutMs },
    );

    const commands = [`tsc --noEmit --pretty false -p ${tsconfig.path ?? 'tsconfig.json'}`];
    if (result.spawnError) {
      return createSkippedCheck(
        'typescript',
        'TypeScript',
        result.spawnError,
        Date.now() - started,
      );
    }
    if (result.timedOut) {
      return createCheckResult(
        'typescript',
        'TypeScript',
        [
          createFinding({
            rule: 'typescript/compile-failed',
            message: '`tsc --noEmit` did not finish before the timeout.',
            suggestion:
              'Re-run with `--timeout 600` (seconds) or check the project for an infinite type loop.',
          }),
        ],
        Date.now() - started,
        { notes: [`Executed: ${commands[0]}`] },
      );
    }

    const output = `${result.stdout}\n${result.stderr}`;
    const errors = parseTscOutput(output);
    const findings: Finding[] = [];
    for (const error of errors.slice(0, 100)) {
      findings.push(
        createFinding({
          rule: 'typescript/type-error',
          message: `${error.code}: ${error.message}`,
          file: error.file,
          line: error.line,
          column: error.column,
          suggestion:
            'Fix the type error. If the type is genuinely unknown, model it explicitly instead of disabling checks.',
        }),
      );
    }

    const notes = [`Executed: ${commands[0]} (exit code ${result.exitCode ?? 'n/a'}).`];
    if (errors.length > 100) notes.push(`${errors.length - 100} further type errors not listed.`);
    if (result.exitCode !== 0 && errors.length === 0) {
      const detail = output
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
        .slice(0, 6)
        .join(' ');
      findings.push(
        createFinding({
          rule: 'typescript/compile-failed',
          message: `\`tsc --noEmit\` failed with exit code ${result.exitCode}${detail ? `: ${detail.slice(0, 400)}` : '.'}`,
          suggestion:
            'Inspect the full output by running `npx tsc --noEmit` in the project root. Configuration errors (missing files, invalid options) are common here.',
        }),
      );
    }

    return createCheckResult('typescript', 'TypeScript', findings, Date.now() - started, {
      summary:
        errors.length === 0
          ? result.exitCode === 0
            ? 'No type errors'
            : 'Compiler exited with an error'
          : `${errors.length} type ${errors.length === 1 ? 'error' : 'errors'}`,
      notes,
    });
  },
};
