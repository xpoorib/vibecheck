import { createCheckResult, createFinding, createSkippedCheck } from '../core/finding.js';
import type { Scanner } from '../types/findings.js';
import type { ScanContext } from '../types/context.js';
import type { Finding } from '../types/findings.js';
import { isPlainObject } from '../utils/text.js';
import { resolveBinary } from '../utils/exec.js';

export interface EslintMessage {
  file: string;
  line: number;
  column: number;
  severity: 1 | 2;
  ruleId: string | null;
  message: string;
}

const FLAT_CONFIG_FILES = [
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  'eslint.config.mts',
];

const LEGACY_CONFIG_FILES = [
  '.eslintrc',
  '.eslintrc.json',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.yml',
  '.eslintrc.yaml',
];

export function hasEslintConfig(ctx: ScanContext): {
  present: boolean;
  flat: boolean;
  file?: string;
} {
  for (const file of FLAT_CONFIG_FILES) {
    if (ctx.files.has(file)) return { present: true, flat: true, file };
  }
  for (const file of LEGACY_CONFIG_FILES) {
    if (ctx.files.has(file)) return { present: true, flat: false, file };
  }
  if (isPlainObject(ctx.manifest.json?.eslintConfig)) {
    return { present: true, flat: false, file: 'package.json' };
  }
  return { present: false, flat: false };
}

/** Interpret ESLint's JSON formatter output. Exported for tests. */
export function parseEslintOutput(raw: string): { messages: EslintMessage[]; error?: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { messages: [], error: 'ESLint did not return JSON.' };
  }
  if (!Array.isArray(json)) return { messages: [], error: 'Unexpected ESLint output.' };
  const messages: EslintMessage[] = [];
  for (const entry of json) {
    if (!isPlainObject(entry)) continue;
    const file = typeof entry.filePath === 'string' ? entry.filePath.replaceAll('\\', '/') : '';
    if (!Array.isArray(entry.messages)) continue;
    for (const message of entry.messages) {
      if (!isPlainObject(message)) continue;
      const severity = message.severity === 2 ? 2 : message.severity === 1 ? 1 : null;
      if (severity === null) continue;
      messages.push({
        file,
        line: typeof message.line === 'number' ? message.line : 0,
        column: typeof message.column === 'number' ? message.column : 0,
        severity,
        ruleId: typeof message.ruleId === 'string' ? message.ruleId : null,
        message: typeof message.message === 'string' ? message.message : '',
      });
    }
  }
  return { messages };
}

export const eslintAnalyzer: Scanner = {
  id: 'eslint',
  title: 'ESLint',
  category: 'tooling',
  async run(ctx) {
    const started = Date.now();
    if (!ctx.config.tools.eslint) {
      return createSkippedCheck(
        'eslint',
        'ESLint',
        'Disabled with --no-tools.',
        Date.now() - started,
      );
    }
    const config = hasEslintConfig(ctx);
    if (!config.present) {
      return createSkippedCheck(
        'eslint',
        'ESLint',
        'No ESLint configuration found.',
        Date.now() - started,
      );
    }
    const eslint = resolveBinary('eslint', { cwd: ctx.root });
    if (!eslint) {
      return createSkippedCheck(
        'eslint',
        'ESLint',
        'ESLint is configured but not installed locally, so it was not executed.',
        Date.now() - started,
      );
    }

    ctx.progress('Running ESLint');
    const result = await ctx.exec.run('eslint', ['.', '--format', 'json', '--no-color'], {
      timeoutMs: ctx.config.commandTimeoutMs,
      maxOutputChars: 4_000_000,
      env: config.flat ? {} : { ESLINT_USE_FLAT_CONFIG: 'false' },
    });

    const notes = [`Executed: eslint . --format json (exit code ${result.exitCode ?? 'n/a'}).`];
    if (result.spawnError) {
      return createSkippedCheck('eslint', 'ESLint', result.spawnError, Date.now() - started);
    }
    if (result.timedOut) {
      return createSkippedCheck(
        'eslint',
        'ESLint',
        'ESLint did not finish before the timeout.',
        Date.now() - started,
      );
    }

    const parsed = parseEslintOutput(result.stdout.trim() === '' ? result.stderr : result.stdout);
    if (parsed.error) {
      const detail = (result.stderr || result.stdout)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 5)
        .join(' ');
      return createCheckResult(
        'eslint',
        'ESLint',
        [
          createFinding({
            rule: 'eslint/config-error',
            message: `ESLint could not run: ${detail || parsed.error}`,
            ...(config.file ? { file: config.file } : {}),
            suggestion:
              'Fix the ESLint configuration (or install its plugins). VibeCheck reports the tool failure instead of assuming the code is clean.',
          }),
        ],
        Date.now() - started,
        { notes },
      );
    }

    const findings: Finding[] = [];
    const errors = parsed.messages.filter((message) => message.severity === 2);
    const warnings = parsed.messages.filter((message) => message.severity === 1);
    for (const message of errors.slice(0, 100)) {
      findings.push(
        createFinding({
          rule: 'eslint/error',
          message: message.ruleId ? `[${message.ruleId}] ${message.message}` : message.message,
          file: normalizeFile(ctx, message.file),
          line: message.line,
          column: message.column,
          suggestion: 'Fix the lint error, or adjust the rule if it is wrong for this project.',
        }),
      );
    }
    for (const message of warnings.slice(0, 100)) {
      findings.push(
        createFinding({
          rule: 'eslint/warning',
          message: message.ruleId ? `[${message.ruleId}] ${message.message}` : message.message,
          file: normalizeFile(ctx, message.file),
          line: message.line,
          column: message.column,
          suggestion:
            'Address the warning or disable the rule deliberately so the signal stays useful.',
        }),
      );
    }
    if (errors.length > 100) notes.push(`${errors.length - 100} further ESLint errors not listed.`);
    if (warnings.length > 100)
      notes.push(`${warnings.length - 100} further ESLint warnings not listed.`);

    return createCheckResult('eslint', 'ESLint', findings, Date.now() - started, {
      summary:
        errors.length + warnings.length === 0
          ? 'No lint problems'
          : `${errors.length} ${errors.length === 1 ? 'error' : 'errors'}, ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'}`,
      notes,
    });
  },
};

function normalizeFile(ctx: ScanContext, file: string): string {
  if (file === '') return '<unknown>';
  const root = ctx.root.replaceAll('\\', '/').replace(/\/$/, '');
  return file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
}
