import type { Severity } from './findings.js';

export const REPORT_FORMATS = ['terminal', 'json', 'html'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/**
 * User configuration, loaded from `vibecheck.config.json`, `.vibecheckrc.json`
 * or the `vibecheck` field of `package.json`.
 */
export interface VibeCheckConfig {
  $schema?: string;
  /**
   * Glob-ish ignore patterns for files and directories (in addition to the
   * built-in defaults). Supports `*`, `**` and a leading `!` to re-include.
   */
  ignore?: string[];
  /** Rule ids that should never be reported, e.g. `["quality/todo"]`. */
  ignoreRules?: string[];
  /** Per-rule severity overrides. Use `"off"` to disable a rule. */
  severity?: Record<string, Severity | 'off'>;
  /** Enable/disable whole checks by id (`imports`, `security`, ...). */
  checks?: Record<string, boolean>;
  /** Exit non-zero when a finding of this severity (or worse) exists. */
  failOn?: Severity | 'none';
  /** Files larger than this are skipped (default 1024 KiB). */
  maxFileSizeKb?: number;
  tools?: {
    typescript?: boolean;
    eslint?: boolean;
    audit?: boolean;
    outdated?: boolean;
  };
  build?: {
    enabled?: boolean;
    /** Custom command, e.g. `"npm run build"`. */
    command?: string;
    /** Timeout for the build command in milliseconds. */
    timeoutMs?: number;
  };
  commandTimeoutMs?: number;
  environment?: {
    /** Variable names that are expected to come from the host environment. */
    ignore?: string[];
    /** Additional env files to read *key names* from. */
    envFiles?: string[];
    /** Extra names treated as safe to expose to the client bundle. */
    publicPrefixes?: string[];
  };
  quality?: {
    /** Maximum number of work-in-progress comment findings per file (default 3). */
    maxMarkersPerFile?: number;
    /** Report files that are never imported (default true). */
    detectUnusedFiles?: boolean;
  };
  score?: {
    weights?: Partial<Record<Severity, number>>;
    /** Minimum score considered a pass (default 70). */
    passThreshold?: number;
  };
  report?: {
    formats?: ReportFormat[];
    /** Directory for generated reports (default: project root). */
    outputDir?: string;
  };
}

/** Fully resolved options after merging CLI flags, config and defaults. */
export interface ResolvedScanOptions {
  root: string;
  displayRoot: string;
  cwd: string;
  ci: boolean;
  color: boolean;
  quiet: boolean;
  verbose: boolean;
  /** When set, only these checks run. */
  checks: string[] | null;
  skipChecks: string[];
  tools: {
    typescript: boolean;
    eslint: boolean;
    audit: boolean;
    outdated: boolean;
  };
  build: {
    enabled: boolean;
    command?: string;
    timeoutMs: number;
  };
  commandTimeoutMs: number;
  maxFileSizeKb: number;
  ignore: string[];
  ignoreRules: string[];
  severityOverrides: Record<string, Severity | 'off'>;
  failOn: Severity | 'none';
  formats: ReportFormat[];
  output?: string;
  outputDir: string;
  environment: {
    ignore: string[];
    envFiles: string[];
    publicPrefixes: string[];
  };
  quality: {
    maxMarkersPerFile: number;
    detectUnusedFiles: boolean;
  };
  score: {
    weights: Record<Severity, number>;
    passThreshold: number;
  };
  /** Config file that was loaded, if any. */
  configPath?: string;
  /** Non-fatal configuration problems, surfaced by `vibecheck doctor`. */
  configWarnings: string[];
}

export const DEFAULT_SEVERITY_WEIGHTS: Record<Severity, number> = {
  critical: 24,
  high: 11,
  medium: 4,
  low: 1,
  info: 0,
};
