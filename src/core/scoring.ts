import {
  CONFIDENCE_MULTIPLIER,
  SEVERITIES,
  type CheckResult,
  type Finding,
  type Severity,
} from '../types/findings.js';
import type { ScanSummary } from '../types/project.js';

/** Occurrences of the same rule beyond this count contribute less. */
const PER_RULE_SOFT_CAP = 4;

export interface ScoreInput {
  findings: readonly Finding[];
  checks: readonly CheckResult[];
  weights: Record<Severity, number>;
  passThreshold: number;
}

/**
 * Compute the quality score.
 *
 * The score starts at 100 and subtracts the weight of every active finding,
 * scaled by confidence. Repeated hits of the same rule have diminishing
 * impact so one noisy rule cannot sink an otherwise healthy project, while a
 * single critical finding still dominates.
 */
export function computeSummary(input: ScoreInput): ScanSummary {
  const active = input.findings.filter((finding) => !finding.suppressed);
  const counts: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const finding of active) counts[finding.severity] += 1;

  const perRule = new Map<string, number>();
  let deduction = 0;
  for (const finding of active) {
    if (finding.severity === 'info') continue;
    const weight = input.weights[finding.severity] ?? 0;
    const multiplicity = perRule.get(finding.rule) ?? 0;
    perRule.set(finding.rule, multiplicity + 1);
    const damping = multiplicity >= PER_RULE_SOFT_CAP ? 0.35 : 1 / (1 + multiplicity * 0.35);
    deduction += weight * CONFIDENCE_MULTIPLIER[finding.confidence] * damping;
  }

  const score = Math.max(0, Math.min(100, Math.round(100 - deduction)));
  const grade: ScanSummary['grade'] =
    score >= 90 ? 'excellent' : score >= 75 ? 'good' : score >= 50 ? 'fair' : 'poor';

  const hasBlocking = counts.critical > 0 || counts.high > 0;
  const hasWarnings = counts.medium > 0 || counts.low > 0;
  const status: ScanSummary['status'] = hasBlocking
    ? 'fail'
    : hasWarnings || score < input.passThreshold
      ? 'warn'
      : 'pass';

  const checks = input.checks;
  return {
    score,
    grade,
    status,
    counts,
    totalFindings: active.length,
    suppressedFindings: input.findings.length - active.length,
    checksRun: checks.filter((check) => check.status !== 'skip').length,
    checksPassed: checks.filter((check) => check.status === 'pass').length,
    checksWarned: checks.filter((check) => check.status === 'warn').length,
    checksFailed: checks.filter((check) => check.status === 'fail').length,
    checksSkipped: checks.filter((check) => check.status === 'skip').length,
  };
}

/** Decide the process exit code for a completed scan. */
export function exitCodeForSummary(
  summary: ScanSummary,
  failOn: Severity | 'none',
  checks: readonly CheckResult[],
): number {
  if (checks.some((check) => check.status === 'error')) return 2;
  if (failOn === 'none') return 0;
  const threshold = SEVERITIES.indexOf(failOn);
  const worst = SEVERITIES.findIndex((severity) => summary.counts[severity] > 0);
  if (worst === -1) return 0;
  return worst <= threshold ? 1 : 0;
}

/** Count findings at or above a severity, ignoring suppressed ones. */
export function countAtOrAbove(findings: readonly Finding[], severity: Severity): number {
  const threshold = SEVERITIES.indexOf(severity);
  return findings.filter(
    (finding) => !finding.suppressed && SEVERITIES.indexOf(finding.severity) <= threshold,
  ).length;
}
