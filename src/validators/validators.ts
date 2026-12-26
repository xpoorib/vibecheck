import { join } from 'node:path';
import { makeFinding } from '../finding.js';
import { exists } from '../utils/fs.js';
import { npmScriptCommand, runCommand } from './executor.js';
import type { Analyzer, AnalyzerResult, Finding, ScanContext } from '../types/index.js';

export interface ValidatorOutcome {
  findings: Finding[];
  executed: string[];
  notes: string[];
}

async function runValidators(ctx: ScanContext): Promise<ValidatorOutcome> {
  const findings: Finding[] = [];
  const executed: string[] = [];
  const notes: string[] = [];
  const allowed = ctx.execute || ctx.config.allowExecution;

  const scripts = ctx.project.scripts;

  // --- TypeScript validation ---
  if (ctx.project.hasTsConfig) {
    if (allowed) {
      // Prefer local tsc binary; fall back to npx
      const localTsc = join(ctx.root, 'node_modules', '.bin', 'tsc');
      const cmd = exists(localTsc)
        ? [localTsc, '--noEmit', '-p', 'tsconfig.json']
        : ['npx', '--no-install', 'tsc', '--noEmit', '-p', 'tsconfig.json'];
      const res = await runCommand(cmd, ctx.root, ctx.config.timeoutMs);
      executed.push(cmd.join(' '));
      if (res.exitCode !== 0) {
        findings.push(
          makeFinding({
            ruleId: 'typescript/compile-errors',
            analyzer: 'typescript',
            severity: 'high',
            title: 'TypeScript compilation failed',
            message: res.timedOut
              ? `tsc timed out after ${ctx.config.timeoutMs}ms.`
              : 'tsc reported type errors (see evidence).',
            file: 'tsconfig.json',
            evidence: (res.stdout + '\n' + res.stderr)
              .trim()
              .split('\n')
              .slice(0, 20)
              .join('\n')
              .slice(0, 2000),
            suggestion: 'Run `npx tsc --noEmit` locally and fix the listed errors.',
            confidence: 'high',
          }),
        );
      }
    } else {
      notes.push('TypeScript execution skipped (pass --execute or set allowExecution to run tsc).');
    }
  }

  // --- Build validation (discovery + optional execution) ---
  if (scripts['build']) {
    if (allowed) {
      const cmd = npmScriptCommand('build', ctx.project.packageManager);
      const res = await runCommand(cmd, ctx.root, ctx.config.timeoutMs);
      executed.push(cmd.join(' '));
      if (res.exitCode !== 0) {
        findings.push(
          makeFinding({
            ruleId: 'build/failed',
            analyzer: 'build',
            severity: 'high',
            title: 'Build command failed',
            message: res.timedOut
              ? `Build timed out after ${ctx.config.timeoutMs}ms.`
              : `Build script exited with code ${res.exitCode ?? 'unknown'}.`,
            file: 'package.json',
            evidence: (res.stdout + '\n' + res.stderr)
              .trim()
              .split('\n')
              .slice(-20)
              .join('\n')
              .slice(0, 2000),
            suggestion: 'Run the build script locally to see the full output.',
            confidence: 'high',
          }),
        );
      }
    } else {
      notes.push('Build execution skipped (pass --execute to run the build script).');
    }
  }

  // --- Test discovery + optional execution ---
  if (!scripts['test']) {
    if (ctx.project.testFrameworks.length > 0) {
      findings.push(
        makeFinding({
          ruleId: 'tests/no-test-script',
          analyzer: 'tests',
          severity: 'low',
          title: 'Test framework detected but no test script',
          message: `A test framework (${ctx.project.testFrameworks.join(', ')}) is declared but package.json has no "test" script.`,
          file: 'package.json',
          suggestion: 'Add a "test" script so CI (and VibeCheck --execute) can run the suite.',
          confidence: 'medium',
        }),
      );
    }
  } else if (allowed) {
    const cmd =
      ctx.project.packageManager === 'pnpm'
        ? ['pnpm', 'test']
        : ctx.project.packageManager === 'yarn'
          ? ['yarn', 'test']
          : ['npm', 'test'];
    const res = await runCommand(cmd, ctx.root, ctx.config.timeoutMs);
    executed.push(cmd.join(' '));
    if (res.exitCode !== 0) {
      findings.push(
        makeFinding({
          ruleId: 'tests/failed',
          analyzer: 'tests',
          severity: 'high',
          title: 'Test suite failed',
          message: res.timedOut
            ? `Tests timed out after ${ctx.config.timeoutMs}ms.`
            : `Test command exited with code ${res.exitCode ?? 'unknown'}.`,
          file: 'package.json',
          evidence: (res.stdout + '\n' + res.stderr)
            .trim()
            .split('\n')
            .slice(-30)
            .join('\n')
            .slice(0, 3000),
          suggestion: 'Run the test command locally for the full failure output.',
          confidence: 'high',
        }),
      );
    }
  } else {
    notes.push('Test execution skipped (pass --execute to run the test script).');
  }

  return { findings, executed, notes };
}

export function makeValidatorAnalyzer(
  id: string,
  name: string,
  description: string,
  pick: (o: ValidatorOutcome) => Finding[],
): Analyzer {
  return {
    id,
    name,
    description,
    async run(ctx) {
      const outcome = await runValidators(ctx);
      const result: AnalyzerResult = { findings: pick(outcome) };
      if (outcome.notes.length) result.note = outcome.notes.join(' ');
      // stash executed commands on context via a WeakMap-free hack: attach to findings? Instead engine reads ctx.__executed
      (ctx as ScanContext & { executedCommands?: string[] }).executedCommands = outcome.executed;
      return result;
    },
  };
}

// Single combined validators analyzer to avoid running commands multiple times; engine registers
// per-id views that share one cached run.
let cache: { key: string; promise: Promise<ValidatorOutcome> } | null = null;
export function cachedValidators(ctx: ScanContext): Promise<ValidatorOutcome> {
  const key = `${ctx.root}|${ctx.execute}|${ctx.config.allowExecution}|${ctx.config.timeoutMs}`;
  if (!cache || cache.key !== key) cache = { key, promise: runValidators(ctx) };
  return cache.promise;
}

export function sharedValidator(
  id: string,
  name: string,
  description: string,
  analyzerId: string,
): Analyzer {
  return {
    id,
    name,
    description,
    async run(ctx) {
      const outcome = await cachedValidators(ctx);
      type Mutable = ScanContext & { executedCommands?: string[] };
      const bag = ((ctx as Mutable).executedCommands ??= []);
      for (const c of outcome.executed) if (!bag.includes(c)) bag.push(c);
      const findings = outcome.findings.filter((f) => f.analyzer === analyzerId);
      const result: AnalyzerResult = { findings };
      if (outcome.notes.length) result.note = outcome.notes.join(' ');
      return result;
    },
  };
}

export const typescriptValidator = sharedValidator(
  'typescript',
  'TypeScript Validator',
  'Runs tsc --noEmit when execution is enabled.',
  'typescript',
);
export const buildValidator = sharedValidator(
  'build',
  'Build Validator',
  'Runs the build script when execution is enabled.',
  'build',
);
export const testValidator = sharedValidator(
  'tests',
  'Test Validator',
  'Discovers and optionally runs the project test suite.',
  'tests',
);
