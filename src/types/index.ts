export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const severityRank: Record<Severity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

export type Confidence = 'high' | 'medium' | 'low';

export interface Finding {
  id: string;
  ruleId: string;
  analyzer: string;
  severity: Severity;
  title: string;
  message: string;
  /** Path relative to project root, when applicable. */
  file?: string;
  line?: number;
  column?: number;
  evidence?: string;
  suggestion?: string;
  confidence: Confidence;
  /** Stable signature used for baseline comparison. */
  signature: string;
}

export interface PackageJson {
  name?: string;
  version?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  [key: string]: unknown;
}

export interface ProjectInfo {
  root: string;
  name: string | null;
  version: string | null;
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'unknown';
  packageJson: PackageJson | null;
  /** relative path to manifest(s) found */
  manifests: string[];
  lockfiles: string[];
  languages: string[];
  frameworks: string[];
  buildTools: string[];
  testFrameworks: string[];
  hasTsConfig: boolean;
  tsConfig: Record<string, unknown> | null;
  tsConfigPathAliases: Record<string, string[]>;
  envExampleFiles: string[];
  hasEnvFile: boolean;
  gitignoreHasEnv: boolean;
  scripts: Record<string, string>;
  declaredDeps: Record<string, string>;
  fileCount: number;
}

export interface SourceFile {
  /** absolute path */
  absPath: string;
  /** path relative to root, posix separators */
  relPath: string;
  content: string;
  lines: string[];
  ext: string;
}

export interface ScanContext {
  root: string;
  project: ProjectInfo;
  files: SourceFile[];
  config: VibeCheckConfig;
  execute: boolean;
  changedFiles: string[] | null;
  signal?: AbortSignal;
}

export interface AnalyzerResult {
  findings: Finding[];
  /** human readable note, e.g. skipped reason */
  note?: string;
}

export interface Analyzer {
  id: string;
  name: string;
  description: string;
  run(ctx: ScanContext): Promise<AnalyzerResult> | AnalyzerResult;
}

export interface AnalyzerStatus {
  id: string;
  status: 'ok' | 'skipped' | 'error';
  durationMs: number;
  findingCount: number;
  message?: string;
}

export interface ScanReport {
  tool: string;
  version: string;
  generatedAt: string;
  durationMs: number;
  root: string;
  project: Omit<ProjectInfo, 'tsConfig'>;
  findings: Finding[];
  summary: Record<Severity, number>;
  total: number;
  analyzers: AnalyzerStatus[];
  /** findings removed by baseline */
  baselinedCount: number;
  executedCommands: string[];
}

export interface VibeCheckConfig {
  ignore: string[];
  disabledAnalyzers: string[];
  /** minimum severity that fails a scan in CI mode */
  failOn: Severity;
  allowExecution: boolean;
  timeoutMs: number;
  maxFileLines: number;
  maxFanIn: number;
  rules: Record<string, Severity>;
}

export function severityAtLeast(s: Severity, min: Severity): boolean {
  return severityRank[s] >= severityRank[min];
}
