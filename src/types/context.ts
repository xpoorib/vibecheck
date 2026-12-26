import type { ResolvedScanOptions } from './config.js';
import type { ProjectInfo } from './project.js';
import type { FileIndex } from '../core/fileIndex.js';
import type { CommandRunner } from '../utils/exec.js';
import type { Logger } from '../utils/logger.js';
import type { PackageManifest } from '../scanners/project/packageJson.js';

export interface ScanSharedState {
  /** Adjacency list of local imports, built by the imports check. */
  importGraph?: Map<string, string[]>;
  /** Every file that is imported by at least one other file. */
  importedFiles?: Set<string>;
  /** Number of import statements that were analysed. */
  importsChecked?: number;
  /** Non-fatal notes that later checks can surface. */
  notes?: string[];
}

/**
 * Everything a scanner needs. Scanners are pure functions of this context:
 * they must not mutate the project, and all filesystem access goes through
 * `ctx.files` so results stay consistent between checks.
 */
export interface ScanContext {
  /** Absolute project root. */
  root: string;
  /** Project path shown in reports. */
  displayRoot: string;
  project: ProjectInfo;
  /** Parsed package.json (never throws on malformed input). */
  manifest: PackageManifest;
  config: ResolvedScanOptions;
  files: FileIndex;
  exec: CommandRunner;
  logger: Logger;
  signal?: AbortSignal;
  /** Report progress for long running checks. */
  progress(message: string): void;
  /** Findings produced by earlier checks (useful for deduplication). */
  findings: readonly { rule: string; file?: string; line?: number }[];
  /** State shared between checks (import graph, aliases, ...). */
  shared: ScanSharedState;
}
