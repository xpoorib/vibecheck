import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeSummary, countAtOrAbove, exitCodeForSummary } from '../../src/core/scoring.js';
import { DEFAULT_SEVERITY_WEIGHTS } from '../../src/types/config.js';
import type { CheckResult, Finding, Severity } from '../../src/types/findings.js';
import { createFinding } from '../../src/core/finding.js';

function finding(
  severity: Severity,
  confidence: Finding['confidence'] = 'confirmed',
  rule = 'test/rule',
): Finding {
  const result = createFinding({ rule, message: 'test', severity, confidence });
  return result;
}

function check(status: CheckResult['status'], findings: Finding[] = []): CheckResult {
  return { id: 'test', title: 'Test', status, summary: '', findings, durationMs: 0 };
}

const base = { weights: DEFAULT_SEVERITY_WEIGHTS, passThreshold: 70 };

describe('computeSummary', () => {
  it('scores a clean project 100 and marks it as pass', () => {
    const summary = computeSummary({ findings: [], checks: [check('pass')], ...base });
    assert.equal(summary.score, 100);
    assert.equal(summary.grade, 'excellent');
    assert.equal(summary.status, 'pass');
    assert.equal(summary.totalFindings, 0);
  });

  it('deducts the full weight for a confirmed critical finding', () => {
    const summary = computeSummary({
      findings: [finding('critical')],
      checks: [check('fail')],
      ...base,
    });
    assert.equal(summary.score, 100 - DEFAULT_SEVERITY_WEIGHTS.critical);
    assert.equal(summary.status, 'fail');
  });

  it('scales deductions by confidence', () => {
    const confirmed = computeSummary({
      findings: [finding('high', 'confirmed')],
      checks: [],
      ...base,
    });
    const heuristic = computeSummary({
      findings: [finding('high', 'heuristic')],
      checks: [],
      ...base,
    });
    assert.ok(heuristic.score > confirmed.score, 'heuristic findings should cost less');
  });

  it('dampens repeated occurrences of the same rule', () => {
    const many = Array.from({ length: 10 }, () => finding('low', 'confirmed', 'quality/todo'));
    const summary = computeSummary({ findings: many, checks: [], ...base });
    assert.ok(
      summary.score >= 92,
      `10 low findings should not destroy the score (got ${summary.score})`,
    );
  });

  it('ignores info findings for scoring but counts them', () => {
    const summary = computeSummary({
      findings: [finding('info'), finding('info')],
      checks: [],
      ...base,
    });
    assert.equal(summary.score, 100);
    assert.equal(summary.counts.info, 2);
    assert.equal(summary.status, 'pass');
  });

  it('ignores suppressed findings and counts them separately', () => {
    const suppressed = { ...finding('critical'), suppressed: true };
    const summary = computeSummary({ findings: [suppressed], checks: [check('pass')], ...base });
    assert.equal(summary.score, 100);
    assert.equal(summary.suppressedFindings, 1);
    assert.equal(summary.totalFindings, 0);
  });

  it('grades bands correctly', () => {
    const summary = computeSummary({
      findings: [finding('medium'), finding('medium'), finding('medium')],
      checks: [],
      ...base,
    });
    assert.equal(summary.status, 'warn');
    assert.ok(summary.score < 100 && summary.score > 50);
  });

  it('counts checks by status', () => {
    const summary = computeSummary({
      findings: [],
      checks: [check('pass'), check('warn'), check('fail'), check('skip'), check('error')],
      ...base,
    });
    assert.equal(summary.checksPassed, 1);
    assert.equal(summary.checksWarned, 1);
    assert.equal(summary.checksFailed, 1);
    assert.equal(summary.checksSkipped, 1);
    assert.equal(summary.checksRun, 4);
  });
});

describe('exitCodeForSummary', () => {
  const summary = computeSummary({
    findings: [finding('high'), finding('low')],
    checks: [check('warn')],
    ...base,
  });

  it('returns 1 when findings meet the fail-on threshold', () => {
    assert.equal(exitCodeForSummary(summary, 'high', []), 1);
    assert.equal(exitCodeForSummary(summary, 'critical', []), 0);
    assert.equal(exitCodeForSummary(summary, 'medium', []), 1);
  });

  it('returns 0 when failOn is none', () => {
    assert.equal(exitCodeForSummary(summary, 'none', []), 0);
  });

  it('returns 2 when any check errored internally', () => {
    assert.equal(exitCodeForSummary(summary, 'none', [check('error')]), 2);
  });

  it('counts findings at or above a severity', () => {
    assert.equal(
      countAtOrAbove(
        [finding('critical'), finding('low'), { ...finding('high'), suppressed: true }],
        'high',
      ),
      1,
    );
  });
});
