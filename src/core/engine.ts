import path from 'node:path';
import { stat } from 'node:fs/promises';
import type { ResolvedScanOptions } from '../types/config.js';
import type { ScanSharedState } from '../types/context.js';
import type { CheckResult, Finding, Scanner } from '../types/findings.js';
import { compareFindings } from '../types/findings.js';
import type { ProjectInfo, ScanReport } from '../types/project.js';
import type { Logger } from '../utils/logger.js';
import { CommandRunner } from '../utils/exec.js';
import { VERSION, REPORT_SCHEMA_VERSION } from '../version.js';
import { FileIndex } from './fileIndex.js';
import { detectProject } from '../scanners/project/detect.js';
import type { PackageManifest } from '../scanners/project/packageJson.js';
import { ALL_SCANNERS } from './registry.js';
import { createErroredCheck, createSkippedCheck, statusForFindings } from './finding.js';
import { computeSummary } from './scoring.js';

export class ScanError extends Error {
  readonly code: string;
  readonly hint?: string;

  constructor(code: string, message: string, hint?: string) {
    super(message);
    this.name = 'ScanError';
    this.code = code;
    if (hint) this.hint = hint;
  }
}

export const DISCLAIMER =
  'VibeCheck reports what it can verify locally. A clean report is not proof that a project is secure, bug-free or ready to ship — always review, test and monitor. VibeCheck never uploads source code or secrets.';

export interface RunScanInput {
  /** Path to the project, as given by the user. */
  target: string;
  cwd: string;
  options: ResolvedScanOptions;
  logger: Logger;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  onCheckComplete?: (check: CheckResult) => void;
  /** Override the scanner list (used by tests). */
  scanners?: readonly Scanner[];
}

export interface ResolvedTarget {
  root: string;
  displayRoot: string;
}

/** Validate the target path and normalise how it is displayed. */
export async function resolveTarget(target: string, cwd: string): Promise<ResolvedTarget> {
  const absolute = path.resolve(cwd, target);
  let stats;
  try {
    stats = await stat(absolute);
  } catch {
    throw new ScanError(
      'ENOENT',
      `Path does not exist: ${target}`,
      'Check the path, or run VibeCheck from the project root with `vibecheck scan .`.',
    );
  }
  if (!stats.isDirectory()) {
    throw new ScanError(
      'ENOTDIR',
      `Not a directory: ${target}`,
      'Pass the project directory (for example `vibecheck scan .`), not a single file.',
    );
  }
  const relative = path.relative(cwd, absolute);
  const displayRoot = relative === '' ? '.' : relative.startsWith('..') ? absolute : relative;
  return { root: absolute, displayRoot };
}

interface PreparedScan {
  files: FileIndex;
  project: ProjectInfo;
  manifest: PackageManifest;
}

async function prepareScan(
  root: string,
  displayRoot: string,
  options: ResolvedScanOptions,
  signal: AbortSignal | undefined,
): Promise<PreparedScan> {
  const files = await FileIndex.create(root, {
    ignore: options.ignore,
    maxFileSizeKb: options.maxFileSizeKb,
    ...(signal ? { signal } : {}),
  });
  const detection = await detectProject({ root, displayRoot, files });
  return { files, project: detection.project, manifest: detection.manifest };
}

/** Apply ignore rules and severity overrides to a finding list. */
export function applyFindingPolicy(findings: Finding[], options: ResolvedScanOptions): Finding[] {
  const ignoredRules = new Set(options.ignoreRules);
  return findings.map((finding) => {
    const override = options.severityOverrides[finding.rule];
    if (override === 'off' || ignoredRules.has(finding.rule)) {
      return { ...finding, suppressed: true };
    }
    if (override && override !== finding.severity) {
      return { ...finding, severity: override };
    }
    return finding;
  });
}

/**
 * Run a full scan and produce a report. Scanners never throw out of this
 * function: a failing check becomes an `error` result so the rest of the
 * report is still usable.
 */
export async function runScan(input: RunScanInput): Promise<ScanReport> {
  const startTime = Date.now();
  const { logger } = input;
  const target = await resolveTarget(input.target, input.cwd);
  const options: ResolvedScanOptions = {
    ...input.options,
    root: target.root,
    displayRoot: target.displayRoot,
    cwd: input.cwd,
  };

  logger.detail(`Scanning ${target.root}`);
  const prepared = await prepareScan(target.root, target.displayRoot, options, input.signal);

  const shared: ScanSharedState = {};
  const exec = new CommandRunner({
    cwd: target.root,
    timeoutMs: options.commandTimeoutMs,
    ...(input.signal ? { signal: input.signal } : {}),
  });

  const checks: CheckResult[] = [];
  const allFindings: Finding[] = [];
  const scanners = input.scanners ?? ALL_SCANNERS;

  // Report-only findings are available to scanners for deduplication.
  const contextFindings: Finding[] = [];

  for (const scanner of scanners) {
    if (input.signal?.aborted) {
      checks.push(
        createSkippedCheck(scanner.id, scanner.title, 'Scan cancelled before this check ran.'),
      );
      continue;
    }
    if (options.checks && !options.checks.includes(scanner.id)) {
      checks.push(createSkippedCheck(scanner.id, scanner.title, 'Not selected with --checks.'));
      continue;
    }
    if (options.skipChecks.includes(scanner.id)) {
      checks.push(createSkippedCheck(scanner.id, scanner.title, 'Skipped with --skip.'));
      continue;
    }

    logger.detail(`→ ${scanner.title}`);
    input.onProgress?.(scanner.title);
    const ctx = {
      root: target.root,
      displayRoot: target.displayRoot,
      project: prepared.project,
      manifest: prepared.manifest,
      config: options,
      files: prepared.files,
      exec,
      logger,
      ...(input.signal ? { signal: input.signal } : {}),
      progress: (message: string) => logger.detail(`   ${message}`),
      findings: contextFindings,
      shared,
    };

    let result: CheckResult;
    try {
      result = await scanner.run(ctx);
    } catch (error) {
      result = createErroredCheck(scanner.id, scanner.title, error);
      logger.detail(`   check failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    const policedFindings = applyFindingPolicy(result.findings, options);
    const finalResult: CheckResult = {
      ...result,
      findings: policedFindings,
      status:
        result.status === 'error' || result.status === 'skip'
          ? result.status
          : statusForFindings(policedFindings),
    };
    checks.push(finalResult);
    allFindings.push(...policedFindings);
    contextFindings.push(...policedFindings.filter((finding) => !finding.suppressed));
    input.onCheckComplete?.(finalResult);
  }

  const summary = computeSummary({
    findings: allFindings,
    checks,
    weights: options.score.weights,
    passThreshold: options.score.passThreshold,
  });

  const providers: string[] = [];
  const env = process.env;
  if (env.GITHUB_ACTIONS === 'true') providers.push('github-actions');
  if (env.VERCEL === '1') providers.push('vercel');
  if (env.NETLIFY === 'true') providers.push('netlify');
  if (env.GITLAB_CI === 'true') providers.push('gitlab-ci');
  if (env.CIRCLECI === 'true') providers.push('circleci');
  if (env.BUILDKITE === 'true') providers.push('buildkite');

  const mode = options.build.enabled
    ? 'full'
    : options.tools.typescript || options.tools.eslint || options.tools.audit
      ? 'tools'
      : 'discovery';

  const report: ScanReport = {
    tool: { name: 'vibecheck', version: VERSION },
    schemaVersion: REPORT_SCHEMA_VERSION as 1,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startTime,
    target: { path: target.displayRoot, name: prepared.project.name },
    project: {
      ...prepared.project,
      // Keep reports portable: paths inside the project stay relative.
      root: target.displayRoot,
      displayPath: target.displayRoot,
    },
    checks,
    findings: [...allFindings].sort(compareFindings),
    summary,
    execution: {
      commands: exec.records.map((record) => ({
        ...record,
        cwd: path.resolve(record.cwd) === path.resolve(target.root) ? '.' : record.cwd,
      })),
      mode,
    },
    environment: {
      nodeVersion: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      ci: Boolean(options.ci || env.CI === 'true' || providers.length > 0),
      providers,
    },
    disclaimer: DISCLAIMER,
  };

  return report;
}

/** Exposed for tests: the list of scanner ids in execution order. */
export function scannerOrder(): string[] {
  return ALL_SCANNERS.map((scanner) => scanner.id);
}
