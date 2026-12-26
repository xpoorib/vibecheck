import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  renderTerminalReport,
  renderGithubAnnotations,
} from '../../src/reporters/terminal/index.js';
import { renderJsonReport, parseJsonReport } from '../../src/reporters/json/index.js';
import { renderHtmlReport } from '../../src/reporters/html/index.js';
import { findingsFor, scanFixture } from '../helpers.js';
import { stripAnsi } from '../../src/utils/color.js';

describe('terminal reporter', () => {
  it('renders a clean report with a perfect score', async () => {
    const report = await scanFixture('valid-js-project');
    const text = renderTerminalReport(report, { color: false });
    assert.match(text, /VIBECHECK/);
    assert.match(text, /100\/100/);
    assert.match(text, /\[PASS\] Project structure/);
    assert.match(text, /None detected by the enabled checks/);
    assert.match(text, /not a guarantee/i);
  });

  it('lists findings with locations and fixes', async () => {
    const report = await scanFixture('broken-ts-imports');
    const text = renderTerminalReport(report, { color: false });
    assert.match(text, /Import cannot be resolved/);
    assert.match(text, /src\/index\.ts:2/);
    assert.match(text, /fix: /);
    assert.match(text, /Quality score/);
  });

  it('hides findings in quiet mode but keeps the score', async () => {
    const report = await scanFixture('broken-ts-imports');
    const text = renderTerminalReport(report, { color: false, quiet: true });
    assert.match(text, /Quality score/);
    assert.equal(text.includes('Import cannot be resolved'), false);
  });

  it('shows notes and evidence in verbose mode', async () => {
    const report = await scanFixture('broken-ts-imports');
    const text = renderTerminalReport(report, { color: false, verbose: true });
    assert.match(text, /imports checked across/);
    assert.match(text, /docs: docs\/rules.md/);
  });

  it('emits ANSI colour only when enabled', async () => {
    const report = await scanFixture('valid-js-project');
    assert.equal(renderTerminalReport(report, { color: false }).includes('\u001B['), false);
    const colored = renderTerminalReport(report, { color: true });
    assert.ok(colored.includes('\u001B['));
    assert.equal(stripAnsi(colored).includes('\u001B['), false);
  });

  it('mentions written report files', async () => {
    const report = await scanFixture('valid-js-project');
    const text = renderTerminalReport(report, {
      color: false,
      writtenReports: [{ format: 'html', path: './vibecheck-report.html' }],
    });
    assert.match(text, /Report generated/);
    assert.match(text, /vibecheck-report\.html/);
  });

  it('truncates long finding lists outside verbose mode', async () => {
    const report = await scanFixture('security-issues');
    const text = renderTerminalReport(report, { color: false, maxFindings: 2 });
    assert.match(text, /more findings/);
  });

  it('produces GitHub annotations for actionable findings', async () => {
    const report = await scanFixture('broken-ts-imports');
    const annotations = renderGithubAnnotations(report);
    assert.match(annotations, /^::error /m);
    assert.match(annotations, /file=src\/index\.ts/);
    assert.match(annotations, /line=\d+/);
    assert.match(annotations, /::notice title=VibeCheck::Quality score/);
  });
});

describe('json reporter', () => {
  it('round-trips the report', async () => {
    const report = await scanFixture('broken-ts-imports');
    const json = renderJsonReport(report);
    const parsed = parseJsonReport(json);
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.tool.name, 'vibecheck');
    assert.equal(parsed.summary.score, report.summary.score);
    assert.deepEqual(
      parsed.findings.map((finding) => finding.rule),
      report.findings.map((finding) => finding.rule),
    );
    assert.equal(json.endsWith('\n'), true);
  });

  it('supports compact output', async () => {
    const report = await scanFixture('valid-js-project');
    const compact = renderJsonReport(report, { pretty: false });
    assert.equal(compact.includes('\n  '), false);
    assert.equal(JSON.parse(compact).tool.name, 'vibecheck');
  });
});

describe('html reporter', () => {
  it('renders a self-contained document', async () => {
    const report = await scanFixture('broken-ts-imports');
    const html = renderHtmlReport(report);
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<style>/);
    assert.equal(html.includes('<script src='), false, 'no external scripts');
    assert.match(html, new RegExp(`Quality score|${report.summary.score}`));
    assert.match(html, /data-severity="high"/);
    assert.match(html, /vibecheck/);
    assert.match(html, new RegExp(report.disclaimer.slice(0, 20)));
  });

  it('escapes user content to prevent HTML injection', async () => {
    const report = await scanFixture('valid-js-project');
    const injected = {
      ...report,
      findings: [
        {
          ...(report.findings[0] ?? {
            rule: 'test/rule',
            title: 'x',
            severity: 'high' as const,
            confidence: 'confirmed' as const,
            category: 'quality' as const,
            message: 'x',
          }),
          title: '<img src=x onerror=alert(1)>',
          message: '<script>alert("xss")</script>',
          file: 'src/<bad>.ts',
        },
      ],
    };
    const html = renderHtmlReport(injected);
    assert.equal(html.includes('<script>alert'), false);
    assert.equal(html.includes('<img src=x'), false);
    assert.match(html, /&lt;script&gt;alert/);
  });

  it('never includes secret values found by the security check', async () => {
    const report = await scanFixture('security-issues');
    const html = renderHtmlReport(report);
    const json = renderJsonReport(report);
    const terminal = renderTerminalReport(report, { color: false, verbose: true });
    assert.ok(findingsFor(report.findings, 'security/aws-access-key').length > 0);
    // Compose the fake credentials at runtime so this test file is not itself a
    // source of credential-shaped strings (VibeCheck scans its own source in CI).
    const secrets = [
      ['AKIA', 'ABCDEFGHIJKLMNOP'].join(''),
      ['ghp_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join(''),
      ['k9Fj', '2LmQ8xZr4TvB7yNc1WsD'].join(''),
      ['MIIEow', 'IBAAKCAQEA'].join(''),
    ];
    for (const value of secrets) {
      assert.equal(html.includes(value), false, 'html must not contain secret values');
      assert.equal(json.includes(value), false, 'json must not contain secret values');
      assert.equal(
        terminal.includes(value),
        false,
        'terminal output must not contain secret values',
      );
    }
  });
});
