import path from 'node:path';
import {
  DEFAULT_SEVERITY_WEIGHTS,
  REPORT_FORMATS,
  type ReportFormat,
  type ResolvedScanOptions,
  type VibeCheckConfig,
} from '../types/config.js';
import { isSeverity, type Severity } from '../types/findings.js';
import { isPlainObject } from '../utils/text.js';
import { readJsonFile } from '../utils/fs.js';

export const CONFIG_FILE_NAMES = ['vibecheck.config.json', '.vibecheckrc.json', '.vibecheckrc'];

export const CHECK_IDS = [
  'project',
  'structure',
  'imports',
  'dependencies',
  'environment',
  'security',
  'quality',
  'typescript',
  'eslint',
  'build',
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

export class ConfigError extends Error {
  readonly file: string;
  readonly hint?: string;

  constructor(file: string, message: string, hint?: string) {
    super(message);
    this.name = 'ConfigError';
    this.file = file;
    if (hint) this.hint = hint;
  }
}

export interface LoadedConfig {
  config: VibeCheckConfig;
  /** File the configuration came from. */
  path?: string;
  warnings: string[];
}

const VALID_TOP_LEVEL_KEYS = new Set([
  '$schema',
  'ignore',
  'ignoreRules',
  'severity',
  'checks',
  'failOn',
  'maxFileSizeKb',
  'tools',
  'build',
  'commandTimeoutMs',
  'environment',
  'quality',
  'score',
  'report',
]);

/** Validate a parsed configuration object, collecting warnings. */
export function validateConfig(
  value: unknown,
  file: string,
): { config: VibeCheckConfig; warnings: string[] } {
  if (!isPlainObject(value)) {
    throw new ConfigError(file, 'Configuration must be a JSON object.');
  }
  const warnings: string[] = [];
  const config: VibeCheckConfig = {};

  for (const key of Object.keys(value)) {
    if (!VALID_TOP_LEVEL_KEYS.has(key)) {
      warnings.push(`Unknown configuration key "${key}" in ${file} (ignored).`);
    }
  }

  const stringArray = (candidate: unknown, key: string): string[] | undefined => {
    if (candidate === undefined) return undefined;
    if (!Array.isArray(candidate) || candidate.some((entry) => typeof entry !== 'string')) {
      warnings.push(`"${key}" must be an array of strings (ignored).`);
      return undefined;
    }
    return candidate as string[];
  };

  const ignore = stringArray(value.ignore, 'ignore');
  if (ignore) config.ignore = ignore;
  const ignoreRules = stringArray(value.ignoreRules, 'ignoreRules');
  if (ignoreRules) config.ignoreRules = ignoreRules;

  if (value.severity !== undefined) {
    if (!isPlainObject(value.severity)) {
      warnings.push('"severity" must be an object mapping rule ids to severities.');
    } else {
      const severity: Record<string, Severity | 'off'> = {};
      for (const [rule, level] of Object.entries(value.severity)) {
        if (level === 'off' || isSeverity(level)) {
          severity[rule] = level as Severity | 'off';
        } else {
          warnings.push(`Severity for "${rule}" must be one of critical|high|medium|low|info|off.`);
        }
      }
      config.severity = severity;
    }
  }

  if (value.checks !== undefined) {
    if (!isPlainObject(value.checks)) {
      warnings.push('"checks" must be an object mapping check ids to booleans.');
    } else {
      const checks: Record<string, boolean> = {};
      for (const [id, enabled] of Object.entries(value.checks)) {
        if (typeof enabled !== 'boolean') {
          warnings.push(`Check "${id}" must be true or false.`);
        } else if (!(CHECK_IDS as readonly string[]).includes(id)) {
          warnings.push(`Unknown check "${id}" (known: ${CHECK_IDS.join(', ')}).`);
        } else {
          checks[id] = enabled;
        }
      }
      config.checks = checks;
    }
  }

  if (value.failOn !== undefined) {
    if (value.failOn === 'none' || isSeverity(value.failOn)) {
      config.failOn = value.failOn;
    } else {
      warnings.push('"failOn" must be a severity or "none".');
    }
  }

  if (value.maxFileSizeKb !== undefined) {
    if (typeof value.maxFileSizeKb === 'number' && value.maxFileSizeKb > 0) {
      config.maxFileSizeKb = value.maxFileSizeKb;
    } else {
      warnings.push('"maxFileSizeKb" must be a positive number.');
    }
  }

  if (value.commandTimeoutMs !== undefined) {
    if (typeof value.commandTimeoutMs === 'number' && value.commandTimeoutMs >= 1000) {
      config.commandTimeoutMs = value.commandTimeoutMs;
    } else {
      warnings.push('"commandTimeoutMs" must be a number of milliseconds >= 1000.');
    }
  }

  if (value.tools !== undefined && isPlainObject(value.tools)) {
    const tools: NonNullable<VibeCheckConfig['tools']> = {};
    for (const key of ['typescript', 'eslint', 'audit', 'outdated'] as const) {
      const setting = value.tools[key];
      if (setting === undefined) continue;
      if (typeof setting === 'boolean') tools[key] = setting;
      else warnings.push(`"tools.${key}" must be a boolean.`);
    }
    config.tools = tools;
  } else if (value.tools !== undefined) {
    warnings.push('"tools" must be an object.');
  }

  if (value.build !== undefined) {
    if (!isPlainObject(value.build)) {
      warnings.push('"build" must be an object.');
    } else {
      const build: NonNullable<VibeCheckConfig['build']> = {};
      if (typeof value.build.enabled === 'boolean') build.enabled = value.build.enabled;
      if (typeof value.build.command === 'string' && value.build.command.trim() !== '') {
        build.command = value.build.command;
      }
      if (typeof value.build.timeoutMs === 'number' && value.build.timeoutMs >= 1000) {
        build.timeoutMs = value.build.timeoutMs;
      }
      config.build = build;
    }
  }

  if (value.environment !== undefined) {
    if (!isPlainObject(value.environment)) {
      warnings.push('"environment" must be an object.');
    } else {
      const environment: NonNullable<VibeCheckConfig['environment']> = {};
      const envIgnore = stringArray(value.environment.ignore, 'environment.ignore');
      if (envIgnore) environment.ignore = envIgnore;
      const envFiles = stringArray(value.environment.envFiles, 'environment.envFiles');
      if (envFiles) environment.envFiles = envFiles;
      const prefixes = stringArray(value.environment.publicPrefixes, 'environment.publicPrefixes');
      if (prefixes) environment.publicPrefixes = prefixes;
      config.environment = environment;
    }
  }

  if (value.quality !== undefined) {
    if (!isPlainObject(value.quality)) {
      warnings.push('"quality" must be an object.');
    } else {
      const quality: NonNullable<VibeCheckConfig['quality']> = {};
      if (
        typeof value.quality.maxMarkersPerFile === 'number' &&
        value.quality.maxMarkersPerFile >= 0
      ) {
        quality.maxMarkersPerFile = Math.floor(value.quality.maxMarkersPerFile);
      } else if (value.quality.maxMarkersPerFile !== undefined) {
        warnings.push('"quality.maxMarkersPerFile" must be a non-negative number.');
      }
      if (typeof value.quality.detectUnusedFiles === 'boolean') {
        quality.detectUnusedFiles = value.quality.detectUnusedFiles;
      }
      config.quality = quality;
    }
  }

  if (value.score !== undefined) {
    if (!isPlainObject(value.score)) {
      warnings.push('"score" must be an object.');
    } else {
      const score: NonNullable<VibeCheckConfig['score']> = {};
      if (isPlainObject(value.score.weights)) {
        const weights: Partial<Record<Severity, number>> = {};
        for (const [severity, weight] of Object.entries(value.score.weights)) {
          if (isSeverity(severity) && typeof weight === 'number' && weight >= 0) {
            weights[severity] = weight;
          } else {
            warnings.push(`"score.weights.${severity}" must be a non-negative number.`);
          }
        }
        score.weights = weights;
      }
      if (
        typeof value.score.passThreshold === 'number' &&
        value.score.passThreshold >= 0 &&
        value.score.passThreshold <= 100
      ) {
        score.passThreshold = value.score.passThreshold;
      } else if (value.score.passThreshold !== undefined) {
        warnings.push('"score.passThreshold" must be between 0 and 100.');
      }
      config.score = score;
    }
  }

  if (value.report !== undefined) {
    if (!isPlainObject(value.report)) {
      warnings.push('"report" must be an object.');
    } else {
      const report: NonNullable<VibeCheckConfig['report']> = {};
      const formats = stringArray(value.report.formats, 'report.formats');
      if (formats) {
        const valid = formats.filter((format): format is ReportFormat =>
          (REPORT_FORMATS as readonly string[]).includes(format),
        );
        if (valid.length !== formats.length) {
          warnings.push(`"report.formats" may only contain: ${REPORT_FORMATS.join(', ')}.`);
        }
        if (valid.length > 0) report.formats = valid;
      }
      if (typeof value.report.outputDir === 'string') report.outputDir = value.report.outputDir;
      config.report = report;
    }
  }

  return { config, warnings };
}

/** Load configuration from disk (never throws for a missing file). */
export async function loadConfig(
  root: string,
  options: {
    configPath?: string;
    noConfig?: boolean;
    packageJson?: Record<string, unknown> | null;
  } = {},
): Promise<LoadedConfig> {
  if (options.noConfig) return { config: {}, warnings: [] };

  if (options.configPath) {
    const absolute = path.resolve(options.configPath);
    const result = await readJsonFile<unknown>(absolute);
    if (!result.exists) {
      throw new ConfigError(absolute, 'Configuration file not found.', 'Check the --config path.');
    }
    if (!result.ok) {
      const location = result.error?.line
        ? ` (line ${result.error.line}, column ${result.error.column ?? 1})`
        : '';
      throw new ConfigError(
        absolute,
        `Configuration is not valid JSON${location}: ${result.error?.message ?? 'parse error'}`,
      );
    }
    const validated = validateConfig(result.value, absolute);
    return { config: validated.config, path: absolute, warnings: validated.warnings };
  }

  for (const name of CONFIG_FILE_NAMES) {
    const absolute = path.join(root, name);
    const result = await readJsonFile<unknown>(absolute);
    if (!result.exists) continue;
    if (!result.ok) {
      const location = result.error?.line
        ? ` (line ${result.error.line}, column ${result.error.column ?? 1})`
        : '';
      throw new ConfigError(
        name,
        `Configuration is not valid JSON${location}: ${result.error?.message ?? 'parse error'}.`,
        'Fix the JSON syntax, or delete the file to use defaults.',
      );
    }
    const validated = validateConfig(result.value, name);
    return { config: validated.config, path: absolute, warnings: validated.warnings };
  }

  const inline = options.packageJson?.vibecheck;
  if (inline !== undefined) {
    const validated = validateConfig(inline, 'package.json#vibecheck');
    return {
      config: validated.config,
      path: 'package.json#vibecheck',
      warnings: validated.warnings,
    };
  }

  return { config: {}, warnings: [] };
}

export interface CliOverrides {
  ci?: boolean;
  configPath?: string;
  format?: ReportFormat | 'all';
  output?: string;
  failOn?: Severity | 'none';
  color?: boolean;
  quiet?: boolean;
  verbose?: boolean;
  checks?: string[];
  skipChecks?: string[];
  tools?: boolean;
  audit?: boolean;
  outdated?: boolean;
  build?: boolean;
  commandTimeoutMs?: number;
  buildTimeoutMs?: number;
  ignore?: string[];
  ignoreRules?: string[];
  maxFileSizeKb?: number;
  envIgnore?: string[];
  jsonOutput?: string;
  htmlOutput?: string;
}

export interface ResolveOptionsInput {
  root: string;
  displayRoot: string;
  cwd: string;
  config: VibeCheckConfig;
  configPath?: string;
  overrides: CliOverrides;
  isTTY?: boolean;
}

/** Merge defaults, configuration file and CLI flags into one options object. */
export function resolveOptions(input: ResolveOptionsInput): ResolvedScanOptions {
  const { config, overrides } = input;
  const configWarnings: string[] = [];

  const formatsFromConfig = config.report?.formats;
  let formats: ReportFormat[];
  if (overrides.format === 'all') formats = ['terminal', 'json', 'html'];
  else if (overrides.format) formats = [overrides.format];
  else if (formatsFromConfig && formatsFromConfig.length > 0) formats = [...formatsFromConfig];
  else formats = ['terminal'];

  if (overrides.output && formats.length > 1) {
    configWarnings.push(
      '--output can only be used with a single --format; using default report paths.',
    );
  }

  const toolsDisabled = overrides.tools === false;
  const tools = {
    typescript: !toolsDisabled && (overrides.tools ?? true) && (config.tools?.typescript ?? true),
    eslint: !toolsDisabled && (config.tools?.eslint ?? true),
    audit: overrides.audit ?? config.tools?.audit ?? true,
    outdated: overrides.outdated ?? config.tools?.outdated ?? false,
  };

  const severityOverrides = { ...(config.severity ?? {}) };

  // Configuration can disable checks; CLI flags add to that set.
  const skipChecks = [...(overrides.skipChecks ?? [])];
  for (const [id, enabled] of Object.entries(config.checks ?? {})) {
    if (!enabled && !skipChecks.includes(id)) skipChecks.push(id);
  }

  return {
    root: input.root,
    displayRoot: input.displayRoot,
    cwd: input.cwd,
    ci: overrides.ci ?? false,
    color: overrides.color ?? Boolean(input.isTTY),
    quiet: overrides.quiet ?? false,
    verbose: overrides.verbose ?? false,
    checks: overrides.checks && overrides.checks.length > 0 ? overrides.checks : null,
    skipChecks,
    tools,
    build: {
      enabled: overrides.build ?? config.build?.enabled ?? false,
      ...(config.build?.command ? { command: config.build.command } : {}),
      timeoutMs: overrides.buildTimeoutMs ?? config.build?.timeoutMs ?? 300_000,
    },
    commandTimeoutMs: overrides.commandTimeoutMs ?? config.commandTimeoutMs ?? 120_000,
    maxFileSizeKb: overrides.maxFileSizeKb ?? config.maxFileSizeKb ?? 1024,
    ignore: [...(config.ignore ?? []), ...(overrides.ignore ?? [])],
    ignoreRules: [...(config.ignoreRules ?? []), ...(overrides.ignoreRules ?? [])],
    severityOverrides,
    failOn: overrides.failOn ?? config.failOn ?? 'high',
    formats,
    ...(overrides.output ? { output: overrides.output } : {}),
    outputDir: config.report?.outputDir
      ? path.resolve(input.root, config.report.outputDir)
      : input.root,
    environment: {
      ignore: [...(config.environment?.ignore ?? []), ...(overrides.envIgnore ?? [])],
      envFiles: config.environment?.envFiles ?? [],
      publicPrefixes: config.environment?.publicPrefixes ?? [],
    },
    quality: {
      maxMarkersPerFile: config.quality?.maxMarkersPerFile ?? 3,
      detectUnusedFiles: config.quality?.detectUnusedFiles ?? true,
    },
    score: {
      weights: { ...DEFAULT_SEVERITY_WEIGHTS, ...(config.score?.weights ?? {}) },
      passThreshold: config.score?.passThreshold ?? 70,
    },
    ...(input.configPath ? { configPath: input.configPath } : {}),
    configWarnings,
  };
}
