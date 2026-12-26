import {
  compareFindings,
  type Category,
  type CheckResult,
  type CheckStatus,
  type Confidence,
  type Finding,
  type Severity,
} from '../types/findings.js';
import { getRule } from './rules.js';

export interface FindingInput {
  rule: string;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  suggestion?: string;
  evidence?: string;
  /** Overrides the registered default (e.g. audit severity). */
  severity?: Severity;
  confidence?: Confidence;
  title?: string;
  category?: Category;
}

/**
 * Create a finding, filling severity, confidence, title and category from the
 * rule registry. Unknown rules fall back to a neutral medium/heuristic entry
 * instead of throwing, so a buggy scanner can never crash a scan.
 */
export function createFinding(input: FindingInput): Finding {
  const definition = getRule(input.rule);
  const finding: Finding = {
    rule: input.rule,
    title: input.title ?? definition?.title ?? input.rule,
    message: input.message,
    severity: input.severity ?? definition?.severity ?? 'medium',
    confidence: input.confidence ?? definition?.confidence ?? 'heuristic',
    category: input.category ?? definition?.category ?? 'quality',
  };
  if (input.file !== undefined) finding.file = input.file.replaceAll('\\', '/');
  if (input.line !== undefined && Number.isFinite(input.line) && input.line > 0) {
    finding.line = Math.trunc(input.line);
  }
  if (input.column !== undefined && Number.isFinite(input.column) && input.column > 0) {
    finding.column = Math.trunc(input.column);
  }
  if (input.suggestion !== undefined) finding.suggestion = input.suggestion;
  if (input.evidence !== undefined) finding.evidence = input.evidence;
  if (definition?.docs) finding.docs = `docs/rules.md#${definition.docs}`;
  return finding;
}

const FAILING: ReadonlySet<Severity> = new Set(['critical', 'high']);
const WARNING: ReadonlySet<Severity> = new Set(['medium', 'low']);

export function statusForFindings(findings: readonly Finding[]): CheckStatus {
  let status: CheckStatus = 'pass';
  for (const finding of findings) {
    if (finding.suppressed) continue;
    if (FAILING.has(finding.severity)) return 'fail';
    if (WARNING.has(finding.severity)) status = 'warn';
  }
  return status;
}

/** Human readable one-liner, e.g. `2 high, 1 medium`. */
export function summarizeFindings(findings: readonly Finding[]): string {
  const active = findings.filter((finding) => !finding.suppressed);
  if (active.length === 0) return 'No issues found';
  const counts: Partial<Record<Severity, number>> = {};
  for (const finding of active) counts[finding.severity] = (counts[finding.severity] ?? 0) + 1;
  const order: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
  const parts = order
    .filter((severity) => (counts[severity] ?? 0) > 0)
    .map((severity) => `${counts[severity]} ${severity}`);
  return `${active.length} ${active.length === 1 ? 'issue' : 'issues'}: ${parts.join(', ')}`;
}

export interface CheckOptions {
  notes?: string[];
  skippedReason?: string;
  status?: CheckStatus;
  summary?: string;
}

export function createCheckResult(
  id: string,
  title: string,
  findings: Finding[],
  durationMs: number,
  options: CheckOptions = {},
): CheckResult {
  const sorted = [...findings].sort(compareFindings);
  const result: CheckResult = {
    id,
    title,
    status: options.status ?? statusForFindings(sorted),
    summary: options.summary ?? summarizeFindings(sorted),
    findings: sorted,
    durationMs: Math.round(durationMs),
  };
  if (options.notes && options.notes.length > 0) result.notes = options.notes;
  if (options.skippedReason) result.skippedReason = options.skippedReason;
  return result;
}

/** A skipped check with an explanation. */
export function createSkippedCheck(
  id: string,
  title: string,
  reason: string,
  durationMs = 0,
  notes?: string[],
): CheckResult {
  return createCheckResult(id, title, [], durationMs, {
    status: 'skip',
    summary: reason,
    skippedReason: reason,
    ...(notes ? { notes } : {}),
  });
}

/** A check that failed to run (internal error), still reported gracefully. */
export function createErroredCheck(
  id: string,
  title: string,
  error: unknown,
  durationMs = 0,
): CheckResult {
  const message = error instanceof Error ? error.message : String(error);
  return createCheckResult(id, title, [], durationMs, {
    status: 'error',
    summary: `Check failed to run: ${message}`,
    notes: [message],
  });
}
