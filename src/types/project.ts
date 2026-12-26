import type { CheckResult, Finding } from './findings.js';

export interface LanguageStat {
  /** Display name, e.g. `TypeScript`. */
  name: string;
  /** Lower-case identifier, e.g. `typescript`. */
  id: string;
  files: number;
  percentage: number;
}

export interface FrameworkInfo {
  id: string;
  name: string;
  version?: string;
  kind: 'meta-framework' | 'framework' | 'library' | 'tooling';
}

export interface PackageManagerInfo {
  id: 'npm' | 'pnpm' | 'yarn' | 'bun';
  name: string;
  detected: boolean;
  /** File or field that indicates the package manager. */
  evidence?: string;
  version?: string;
}

export interface DeclaredDependencies {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
}

export interface ProjectInfo {
  /** Absolute path of the scanned project. */
  root: string;
  /** Path as shown to the user. */
  displayPath: string;
  name: string;
  version?: string;
  description?: string;
  private?: boolean;
  primaryLanguage: string;
  languages: LanguageStat[];
  frameworks: FrameworkInfo[];
  packageManagers: PackageManagerInfo[];
  buildTools: string[];
  configFiles: string[];
  scripts: Record<string, string>;
  dependencies: DeclaredDependencies;
  hasPackageJson: boolean;
  packageJsonValid: boolean;
  packageJsonError?: string;
  workspaces: string[];
  isMonorepo: boolean;
  isGitRepo: boolean;
  typeScript: boolean;
  fileCount: number;
  sourceFileCount: number;
  totalFilesScanned: number;
  entryPoints: string[];
  testFramework?: string;
  nodeEngine?: string;
  hasNodeModules: boolean;
  hasLockfile: boolean;
  lockfiles: string[];
  hasEnvFile: boolean;
  hasEnvExample: boolean;
  hasGitignore: boolean;
  hasReadme: boolean;
  hasLicense: boolean;
  hasCi: boolean;
}

export interface ScanSummary {
  score: number;
  grade: 'excellent' | 'good' | 'fair' | 'poor';
  status: 'pass' | 'warn' | 'fail';
  counts: Record<Finding['severity'], number>;
  totalFindings: number;
  suppressedFindings: number;
  checksRun: number;
  checksPassed: number;
  checksWarned: number;
  checksFailed: number;
  checksSkipped: number;
}

export interface CommandRecord {
  command: string;
  cwd: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  /** Output is truncated to keep reports small. */
  stdoutTail?: string;
  stderrTail?: string;
}

export interface ReportEnvironment {
  nodeVersion: string;
  platform: NodeJS.Platform;
  arch: string;
  ci: boolean;
  providers: string[];
}

export interface ScanReport {
  tool: {
    name: 'vibecheck';
    version: string;
  };
  schemaVersion: 1;
  generatedAt: string;
  durationMs: number;
  target: {
    path: string;
    name: string;
  };
  project: ProjectInfo;
  checks: CheckResult[];
  findings: Finding[];
  summary: ScanSummary;
  execution: {
    commands: CommandRecord[];
    mode: 'discovery' | 'tools' | 'full';
  };
  environment: ReportEnvironment;
  disclaimer: string;
}
