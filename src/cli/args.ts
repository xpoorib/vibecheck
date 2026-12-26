import type { CliOverrides } from '../core/config.js';
import type { Severity } from '../types/findings.js';
import type { ReportFormat } from '../types/config.js';

export type CommandName = 'scan' | 'doctor' | 'init' | 'rules' | 'help';

export const COMMANDS: readonly CommandName[] = ['scan', 'doctor', 'init', 'rules', 'help'];

export interface ParsedArgs {
  command: CommandName;
  target?: string;
  overrides: CliOverrides;
  force: boolean;
  noConfig: boolean;
  help: boolean;
  version: boolean;
  errors: string[];
}

interface FlagSpec {
  name: string;
  short?: string;
  takesValue: boolean;
  repeatable?: boolean;
  description: string;
  valueLabel?: string;
}

export const FLAG_SPECS: readonly FlagSpec[] = [
  {
    name: 'format',
    short: 'f',
    takesValue: true,
    description: 'Report format: terminal, json, html or all',
    valueLabel: '<format>',
  },
  {
    name: 'output',
    short: 'o',
    takesValue: true,
    description: 'Write the report to this path',
    valueLabel: '<path>',
  },
  {
    name: 'fail-on',
    takesValue: true,
    description: 'Exit non-zero at or above this severity: critical|high|medium|low|info|none',
    valueLabel: '<severity>',
  },
  {
    name: 'ci',
    takesValue: false,
    description: 'CI mode: deterministic output, GitHub annotations',
  },
  { name: 'color', takesValue: false, description: 'Force colour output' },
  { name: 'no-color', takesValue: false, description: 'Disable colour output' },
  { name: 'quiet', short: 'q', takesValue: false, description: 'Only print the score and summary' },
  { name: 'verbose', takesValue: false, description: 'Show notes, evidence and command output' },
  {
    name: 'checks',
    takesValue: true,
    repeatable: true,
    description: 'Run only these checks (comma separated)',
    valueLabel: '<list>',
  },
  {
    name: 'skip',
    takesValue: true,
    repeatable: true,
    description: 'Skip these checks (comma separated)',
    valueLabel: '<list>',
  },
  {
    name: 'ignore',
    takesValue: true,
    repeatable: true,
    description: 'Ignore file patterns (glob)',
    valueLabel: '<glob>',
  },
  {
    name: 'ignore-rule',
    takesValue: true,
    repeatable: true,
    description: 'Ignore rule ids',
    valueLabel: '<rule>',
  },
  {
    name: 'max-file-size',
    takesValue: true,
    description: 'Skip files larger than this many KiB',
    valueLabel: '<kb>',
  },
  {
    name: 'timeout',
    takesValue: true,
    description: 'Timeout per external command in seconds',
    valueLabel: '<seconds>',
  },
  {
    name: 'build',
    takesValue: false,
    description: 'Run the package.json build script (explicit consent)',
  },
  {
    name: 'build-timeout',
    takesValue: true,
    description: 'Build timeout in seconds',
    valueLabel: '<seconds>',
  },
  { name: 'no-tools', takesValue: false, description: 'Skip tsc and ESLint even if installed' },
  {
    name: 'audit',
    takesValue: false,
    description: 'Run npm audit for known vulnerabilities (default on)',
  },
  { name: 'no-audit', takesValue: false, description: 'Do not contact the network for an audit' },
  { name: 'outdated', takesValue: false, description: 'Check for outdated dependencies (network)' },
  {
    name: 'env-ignore',
    takesValue: true,
    repeatable: true,
    description: 'Environment variables to ignore',
    valueLabel: '<name>',
  },
  {
    name: 'config',
    short: 'c',
    takesValue: true,
    description: 'Path to a configuration file',
    valueLabel: '<path>',
  },
  { name: 'no-config', takesValue: false, description: 'Ignore configuration files' },
  { name: 'force', takesValue: false, description: 'Overwrite existing files (init)' },
  { name: 'help', short: 'h', takesValue: false, description: 'Show help' },
  { name: 'version', short: 'v', takesValue: false, description: 'Show version' },
];

const FLAG_BY_NAME = new Map(FLAG_SPECS.map((spec) => [spec.name, spec]));
const FLAG_BY_SHORT = new Map(
  FLAG_SPECS.filter((spec) => spec.short).map((spec) => [spec.short!, spec]),
);

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const matrix: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i]![j] = Math.min(
        matrix[i - 1]![j]! + 1,
        matrix[i]![j - 1]! + 1,
        matrix[i - 1]![j - 1]! + cost,
      );
    }
  }
  return matrix[rows - 1]![cols - 1]!;
}

function suggestFlag(name: string): string | undefined {
  let best: { name: string; distance: number } | undefined;
  for (const spec of FLAG_SPECS) {
    const distance = levenshtein(name, spec.name);
    if (!best || distance < best.distance) best = { name: spec.name, distance };
  }
  return best && best.distance <= 3 ? best.name : undefined;
}

function splitList(values: string[]): string[] {
  return values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

function toNumber(raw: string): number | undefined {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Parse CLI arguments without third-party dependencies.
 * Unknown flags produce actionable errors instead of being ignored.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const errors: string[] = [];
  const positional: string[] = [];
  const collected = new Map<string, string[]>();
  const booleans = new Set<string>();
  let help = false;
  let version = false;

  const record = (spec: FlagSpec, value?: string) => {
    if (!spec.takesValue) {
      booleans.add(spec.name);
      return;
    }
    if (value === undefined) {
      errors.push(`Missing value for --${spec.name} ${spec.valueLabel ?? ''}`.trim());
      return;
    }
    const list = collected.get(spec.name) ?? [];
    list.push(value);
    collected.set(spec.name, list);
  };

  for (let i = 0; i < argv.length; i += 1) {
    const argument = argv[i]!;
    if (argument === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (argument.startsWith('--')) {
      const [rawName, inlineValue] = argument.slice(2).split('=', 2);
      const name = rawName ?? '';
      const spec = FLAG_BY_NAME.get(name);
      if (!spec) {
        const suggestion = suggestFlag(name);
        errors.push(
          `Unknown option --${name}.${suggestion ? ` Did you mean --${suggestion}?` : ' Run `vibecheck --help`.'}`,
        );
        continue;
      }
      if (!spec.takesValue) {
        if (inlineValue !== undefined) {
          errors.push(`Option --${name} does not take a value.`);
          continue;
        }
        record(spec);
        if (name === 'help') help = true;
        if (name === 'version') version = true;
        continue;
      }
      let value = inlineValue;
      if (value === undefined) {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          value = next;
          i += 1;
        }
      }
      record(spec, value);
      continue;
    }
    if (argument.startsWith('-') && argument.length > 1) {
      const short = argument.slice(1);
      const spec = FLAG_BY_SHORT.get(short);
      if (!spec) {
        errors.push(`Unknown option -${short}. Run \`vibecheck --help\`.`);
        continue;
      }
      if (!spec.takesValue) {
        record(spec);
        if (spec.name === 'help') help = true;
        if (spec.name === 'version') version = true;
        continue;
      }
      let value: string | undefined;
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        value = next;
        i += 1;
      }
      record(spec, value);
      continue;
    }
    positional.push(argument);
  }

  let command: CommandName = 'scan';
  let target: string | undefined;
  if (positional.length > 0 && (COMMANDS as readonly string[]).includes(positional[0]!)) {
    command = positional[0] as CommandName;
    target = positional[1];
    if (positional.length > 2) {
      errors.push(`Too many arguments: ${positional.slice(2).join(' ')}`);
    }
  } else {
    target = positional[0];
    if (positional.length > 1) {
      errors.push(
        `Too many paths: ${positional.slice(1).join(' ')}. VibeCheck scans one project at a time.`,
      );
    }
  }
  if (help) command = 'help';

  const overrides: CliOverrides = {};

  const format = collected.get('format')?.[0];
  if (format) {
    if (format === 'all' || format === 'terminal' || format === 'json' || format === 'html') {
      overrides.format = format as ReportFormat | 'all';
    } else {
      errors.push(`Unknown format "${format}". Use terminal, json, html or all.`);
    }
  }
  const output = collected.get('output')?.[0];
  if (output) overrides.output = output;

  const failOn = collected.get('fail-on')?.[0];
  if (failOn) {
    const levels: Array<Severity | 'none'> = ['critical', 'high', 'medium', 'low', 'info', 'none'];
    if (levels.includes(failOn as Severity | 'none'))
      overrides.failOn = failOn as Severity | 'none';
    else
      errors.push(
        `Unknown --fail-on value "${failOn}". Use critical, high, medium, low, info or none.`,
      );
  }

  if (booleans.has('ci')) overrides.ci = true;
  if (booleans.has('quiet')) overrides.quiet = true;
  if (booleans.has('verbose')) overrides.verbose = true;
  if (booleans.has('color')) overrides.color = true;
  if (booleans.has('no-color')) overrides.color = false;
  if (booleans.has('build')) overrides.build = true;
  if (booleans.has('no-tools')) overrides.tools = false;
  if (booleans.has('audit')) overrides.audit = true;
  if (booleans.has('no-audit')) overrides.audit = false;
  if (booleans.has('outdated')) overrides.outdated = true;

  const checks = collected.get('checks');
  if (checks) overrides.checks = splitList(checks);
  const skip = collected.get('skip');
  if (skip) overrides.skipChecks = splitList(skip);
  const ignore = collected.get('ignore');
  if (ignore) overrides.ignore = splitList(ignore);
  const ignoreRule = collected.get('ignore-rule');
  if (ignoreRule) overrides.ignoreRules = splitList(ignoreRule);
  const envIgnore = collected.get('env-ignore');
  if (envIgnore) overrides.envIgnore = splitList(envIgnore);

  const maxFileSize = collected.get('max-file-size')?.[0];
  if (maxFileSize) {
    const value = toNumber(maxFileSize);
    if (value) overrides.maxFileSizeKb = value;
    else errors.push('--max-file-size must be a positive number of KiB.');
  }
  const timeout = collected.get('timeout')?.[0];
  if (timeout) {
    const value = toNumber(timeout);
    if (value) overrides.commandTimeoutMs = value * 1000;
    else errors.push('--timeout must be a positive number of seconds.');
  }
  const buildTimeout = collected.get('build-timeout')?.[0];
  if (buildTimeout) {
    const value = toNumber(buildTimeout);
    if (value) overrides.buildTimeoutMs = value * 1000;
    else errors.push('--build-timeout must be a positive number of seconds.');
  }

  const config = collected.get('config')?.[0];
  if (config) overrides.configPath = config;

  const parsed: ParsedArgs = {
    command,
    overrides,
    force: booleans.has('force'),
    noConfig: booleans.has('no-config'),
    help,
    version,
    errors,
  };
  if (target !== undefined) parsed.target = target;
  return parsed;
}

export function helpText(version: string): string {
  const optionLines = FLAG_SPECS.filter((spec) => spec.name !== 'help').map((spec) => {
    const flags = `${spec.short ? `-${spec.short}, ` : '    '}--${spec.name}${spec.valueLabel ? ` ${spec.valueLabel}` : ''}`;
    return `  ${flags.padEnd(34)}${spec.description}`;
  });
  return `VibeCheck v${version} — the quality gate for AI-generated code
Don't trust the code. Verify it.

Usage
  vibecheck [path] [options]
  vibecheck scan [path] [options]
  vibecheck doctor [path]
  vibecheck init [options]
  vibecheck rules

Commands
  scan            Analyse a project (default when a path is given)
  doctor          Diagnose the environment and project setup
  init            Add a GitHub Actions workflow and config file
  rules           List every rule VibeCheck can report

Options
${optionLines.join('\n')}

Examples
  vibecheck .
  vibecheck scan ./my-app --format html
  vibecheck scan . --ci --format json
  vibecheck scan . --build            # also run the package.json build script
  vibecheck scan . --fail-on medium  # stricter CI gate

Exit codes
  0  no findings at or above --fail-on
  1  findings at or above --fail-on
  2  usage error, invalid project or internal failure

VibeCheck never uploads source code, never prints environment values and only
executes project scripts when you pass --build.`;
}
