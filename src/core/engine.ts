import { resolve } from 'node:path';
import { discoverProject } from './discovery.js';
import { loadConfig } from './config.js';
import { scanFiles } from './scanner.js';
import { projectAnalyzer } from '../analyzers/project.js';
import { importAnalyzer } from '../analyzers/imports.js';
import { dependencyAnalyzer } from '../analyzers/dependencies.js';
import { environmentAnalyzer } from '../analyzers/environment.js';
import { securityAnalyzer } from '../analyzers/security.js';
import { qualityAnalyzer } from '../analyzers/quality.js';
import { configurationAnalyzer } from '../analyzers/configuration.js';
import { architectureAnalyzer } from '../analyzers/architecture.js';
import { performanceAnalyzer } from '../analyzers/performance.js';
import { customRulesAnalyzer } from '../analyzers/customRules.js';
import { buildValidator, testValidator, typescriptValidator } from '../validators/validators.js';
import { VERSION } from '../version.js';
import type {
  Analyzer,
  AnalyzerStatus,
  Finding,
  ScanContext,
  ScanReport,
  Severity,
} from '../types/index.js';
import { SEVERITIES, severityAtLeast } from '../types/index.js';

export const DEFAULT_ANALYZERS: Analyzer[] = [
  projectAnalyzer,
  importAnalyzer,
  dependencyAnalyzer,
  environmentAnalyzer,
  securityAnalyzer,
  qualityAnalyzer,
  configurationAnalyzer,
  architectureAnalyzer,
  performanceAnalyzer,
  customRulesAnalyzer,
  typescriptValidator,
  buildValidator,
  testValidator,
];

export interface ScanOptions {
  root: string;
  execute?: boolean;
  changedFiles?: string[] | null;
  analyzers?: Analyzer[];
  signal?: AbortSignal;
}

export interface ScanOutcome {
  report: ScanReport;
  baselined: Finding[];
}

export function findingSignature(f: Finding): string {
  return f.signature;
}

export async function runScan(opts: ScanOptions): Promise<ScanOutcome> {
  const started = Date.now();
  const root = resolve(opts.root);
  const { config } = loadConfig(root);
  const files = scanFiles(root, config.ignore);
  const project = discoverProject(root, files);

  const ctx: ScanContext & { executedCommands?: string[] } = {
    root,
    project,
    files,
    config,
    execute: opts.execute ?? false,
    changedFiles: opts.changedFiles ?? null,
    executedCommands: [],
  };
  if (opts.signal) ctx.signal = opts.signal;

  const analyzers = opts.analyzers ?? DEFAULT_ANALYZERS;
  const findings: Finding[] = [];
  const statuses: AnalyzerStatus[] = [];

  for (const analyzer of analyzers) {
    if (config.disabledAnalyzers.includes(analyzer.id)) {
      statuses.push({
        id: analyzer.id,
        status: 'skipped',
        durationMs: 0,
        findingCount: 0,
        message: 'Disabled in configuration.',
      });
      continue;
    }
    if (opts.signal?.aborted) {
      statuses.push({
        id: analyzer.id,
        status: 'skipped',
        durationMs: 0,
        findingCount: 0,
        message: 'Scan cancelled.',
      });
      continue;
    }
    const t0 = Date.now();
    try {
      const result = await analyzer.run(ctx);
      // apply rule severity overrides
      const adjusted = result.findings.map((f) => {
        const override = config.rules[f.ruleId];
        return override ? { ...f, severity: override } : f;
      });
      findings.push(...adjusted);
      const status: AnalyzerStatus = {
        id: analyzer.id,
        status: 'ok',
        durationMs: Date.now() - t0,
        findingCount: adjusted.length,
      };
      if (result.note) status.message = result.note;
      statuses.push(status);
    } catch (e) {
      statuses.push({
        id: analyzer.id,
        status: 'error',
        durationMs: Date.now() - t0,
        findingCount: 0,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // changed-file filtering
  let visible = findings;
  if (ctx.changedFiles && ctx.changedFiles.length > 0) {
    const changed = new Set(ctx.changedFiles.map((f) => f.replace(/^\.\//, '')));
    visible = findings.filter((f) => !f.file || changed.has(f.file));
  }

  // rule: // vibecheck-disable-next-line handled? Security analyzer handles inline allow for secrets;
  // generic suppression: scan file lines for rule suppression comments
  visible = applyInlineSuppressions(visible, files);

  const summary = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of visible) summary[f.severity]++;

  const { tsConfig: _ts, ...projectPublic } = project;
  void _ts;
  const report: ScanReport = {
    tool: 'vibecheck',
    version: VERSION,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    root,
    project: projectPublic,
    findings: visible,
    summary,
    total: visible.length,
    analyzers: statuses,
    baselinedCount: 0,
    executedCommands: ctx.executedCommands ?? [],
  };
  return { report, baselined: [] };
}

function applyInlineSuppressions(
  findings: Finding[],
  files: Array<{ relPath: string; lines: string[] }>,
): Finding[] {
  const byFile = new Map(files.map((f) => [f.relPath, f.lines]));
  return findings.filter((f) => {
    if (!f.file || f.line === undefined) return true;
    const lines = byFile.get(f.file);
    if (!lines) return true;
    const prev = lines[f.line - 2] ?? '';
    const cur = lines[f.line - 1] ?? '';
    const disableNext = /vibecheck-disable-next-line\s+([\w/-]+)/.exec(prev);
    if (disableNext?.[1] && (disableNext[1] === f.ruleId || f.ruleId.startsWith(disableNext[1])))
      return false;
    if (/vibecheck-disable\s+([\w/-]+)/.test(cur)) {
      const m = /vibecheck-disable\s+([\w/-]+)/.exec(cur);
      if (m?.[1] && (m[1] === f.ruleId || f.ruleId.startsWith(m[1]))) return false;
    }
    return true;
  });
}

export function shouldFail(report: ScanReport, failOn: Severity): boolean {
  return report.findings.some((f) => severityAtLeast(f.severity, failOn));
}
