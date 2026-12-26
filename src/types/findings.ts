/**
 * Shared finding and check result types.
 *
 * A "finding" is a single, actionable issue discovered by a scanner. Every
 * finding carries a stable rule id, a severity, a confidence level and (where
 * known) a location, so reports can be filtered, deduplicated and consumed by
 * both humans and machines.
 */

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/**
 * How sure VibeCheck is about a finding.
 *
 * - `confirmed`  – verified mechanically (file missing, parse error, exit code).
 * - `likely`     – strong signal, small chance of a false positive.
 * - `heuristic`  – pattern match that may need a human decision.
 */
export const CONFIDENCE_LEVELS = ['confirmed', 'likely', 'heuristic'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

export const CATEGORIES = [
  'project',
  'imports',
  'dependencies',
  'environment',
  'security',
  'quality',
  'build',
  'tooling',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CHECK_STATUSES = ['pass', 'warn', 'fail', 'skip', 'error'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export interface Finding {
  /** Stable rule identifier, e.g. `imports/unresolved-relative`. */
  rule: string;
  /** Short human readable title. */
  title: string;
  /** Full explanation of the problem. Never contains secret values. */
  message: string;
  severity: Severity;
  confidence: Confidence;
  category: Category;
  /** Path relative to the scanned project root, using forward slashes. */
  file?: string;
  line?: number;
  column?: number;
  /** What the developer should do about it. */
  suggestion?: string;
  /** Optional redacted evidence (snippets are sanitised before being stored). */
  evidence?: string;
  /** Optional link into the documentation. */
  docs?: string;
  /** True when the finding was suppressed by user configuration. */
  suppressed?: boolean;
}

export interface CheckResult {
  id: string;
  title: string;
  status: CheckStatus;
  /** One-line outcome shown in the terminal summary. */
  summary: string;
  findings: Finding[];
  durationMs: number;
  /** Informational lines, e.g. commands that were executed. */
  notes?: string[];
  /** Reason a check was skipped. */
  skippedReason?: string;
}

export interface Scanner {
  id: string;
  title: string;
  category: Category;
  /** Checks that must run before this one (ids from this list). */
  run(ctx: ScanContext): Promise<CheckResult>;
}

/** Strict ordering helpers used by reporters and scoring. */
export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

export const CONFIDENCE_MULTIPLIER: Record<Confidence, number> = {
  confirmed: 1,
  likely: 0.75,
  heuristic: 0.45,
};

export function isSeverity(value: unknown): value is Severity {
  return typeof value === 'string' && (SEVERITIES as readonly string[]).includes(value);
}

export function isConfidence(value: unknown): value is Confidence {
  return typeof value === 'string' && (CONFIDENCE_LEVELS as readonly string[]).includes(value);
}

export function compareFindings(a: Finding, b: Finding): number {
  const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (bySeverity !== 0) return bySeverity;
  const aFile = a.file ?? '';
  const bFile = b.file ?? '';
  if (aFile !== bFile) return aFile < bFile ? -1 : 1;
  const aLine = a.line ?? 0;
  const bLine = b.line ?? 0;
  if (aLine !== bLine) return aLine - bLine;
  return a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0;
}

/** Imported here to keep the scanner contract in one place without cycles. */
import type { ScanContext } from './context.js';
