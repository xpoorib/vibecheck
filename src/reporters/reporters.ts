import type { Finding, ScanReport, Severity } from '../types/index.js';
import { severityRank, SEVERITIES } from '../types/index.js';

export type ReportFormat = 'terminal' | 'json' | 'html' | 'markdown' | 'github';

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const d = severityRank[b.severity] - severityRank[a.severity];
    if (d !== 0) return d;
    return (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0);
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function escapeMd(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

export function formatTerminal(report: ScanReport, color: boolean): string {
  const c = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const sevColor: Record<Severity, string> = {
    critical: '91',
    high: '91',
    medium: '93',
    low: '96',
    info: '90',
  };
  const lines: string[] = [];
  lines.push(c('1', "VibeCheck — Don't Trust the Code. Verify It."));
  lines.push(
    `Project: ${report.project.name ?? '(unnamed)'}${report.project.version ? '@' + report.project.version : ''}  Root: ${report.root}`,
  );
  lines.push(
    `Frameworks: ${report.project.frameworks.join(', ') || 'none detected'}  Languages: ${report.project.languages.join(', ') || 'none'}  Files scanned: ${report.project.fileCount}`,
  );
  lines.push('');
  const counts = SEVERITIES.map((s) => `${s}: ${report.summary[s]}`).join('  ');
  lines.push(
    c('1', `Summary — ${report.total} finding(s)  (${counts})  in ${report.durationMs}ms`),
  );
  if (report.baselinedCount > 0)
    lines.push(`(${report.baselinedCount} finding(s) hidden by baseline)`);
  lines.push('');
  if (report.findings.length === 0) {
    lines.push(c('92', '✓ No issues found.'));
  }
  for (const f of sortFindings(report.findings)) {
    const loc = f.file
      ? `${f.file}${f.line ? ':' + f.line : ''}${f.column ? ':' + f.column : ''}`
      : '(project)';
    lines.push(
      `${c(sevColor[f.severity], '[' + f.severity.toUpperCase().padEnd(8) + ']')} ${c('1', f.title)}  ${c('90', loc)}`,
    );
    lines.push(`    ${f.ruleId} (${f.confidence} confidence) — ${f.message}`);
    if (f.evidence) lines.push(`    evidence: ${f.evidence.split('\n')[0]}`);
    if (f.suggestion) lines.push(`    fix: ${f.suggestion}`);
  }
  lines.push('');
  lines.push('Analyzers:');
  for (const a of report.analyzers) {
    lines.push(
      `  ${a.status === 'ok' ? '✓' : a.status === 'skipped' ? '-' : '✗'} ${a.id} (${a.durationMs}ms, ${a.findingCount} findings)${a.message ? ' — ' + a.message : ''}`,
    );
  }
  if (report.executedCommands.length) {
    lines.push('');
    lines.push('Executed commands:');
    for (const cmd of report.executedCommands) lines.push(`  $ ${cmd}`);
  }
  return lines.join('\n') + '\n';
}

export function formatJson(report: ScanReport): string {
  return JSON.stringify({ ...report, findings: sortFindings(report.findings) }, null, 2) + '\n';
}

export function formatMarkdown(report: ScanReport): string {
  const lines: string[] = [];
  lines.push('# VibeCheck Report');
  lines.push('');
  lines.push(
    `- **Project:** ${report.project.name ?? '(unnamed)'}${report.project.version ? ' v' + report.project.version : ''}`,
  );
  lines.push(`- **Root:** \`${report.root}\``);
  lines.push(
    `- **Generated:** ${report.generatedAt} (vibecheck ${report.version}, ${report.durationMs}ms)`,
  );
  lines.push(`- **Frameworks:** ${report.project.frameworks.join(', ') || 'none detected'}`);
  lines.push(`- **Languages:** ${report.project.languages.join(', ') || 'none'}`);
  lines.push(`- **Files scanned:** ${report.project.fileCount}`);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push('| Severity | Count |');
  lines.push('| --- | --- |');
  for (const s of SEVERITIES) lines.push(`| ${s} | ${report.summary[s]} |`);
  lines.push(`| **total** | **${report.total}** |`);
  if (report.baselinedCount > 0)
    lines.push('', `${report.baselinedCount} finding(s) hidden by baseline.`);
  lines.push('');
  lines.push('## Findings');
  lines.push('');
  if (report.findings.length === 0) lines.push('No issues found. ✓');
  courses: {
    lines.push('| Severity | Rule | Location | Title |');
    lines.push('| --- | --- | --- | --- |');
    for (const f of sortFindings(report.findings)) {
      const loc = f.file ? `\`${f.file}${f.line ? ':' + f.line : ''}\`` : '—';
      lines.push(`| ${f.severity} | \`${f.ruleId}\` | ${loc} | ${escapeMd(f.title)} |`);
    }
    lines.push('');
    for (const f of sortFindings(report.findings)) {
      const loc = f.file ? `${f.file}${f.line ? ':' + f.line : ''}` : '(project)';
      lines.push(`### [${f.severity}] ${f.title} — \`${loc}\``);
      lines.push('');
      lines.push(f.message);
      if (f.evidence) lines.push('', `Evidence: \`${escapeMd(f.evidence)}\``);
      if (f.suggestion) lines.push('', `**Suggested fix:** ${f.suggestion}`);
      lines.push('');
    }
  }
  lines.push('## Analyzer status');
  lines.push('');
  lines.push('| Analyzer | Status | Duration | Findings |');
  lines.push('| --- | --- | --- | --- |');
  for (const a of report.analyzers)
    lines.push(`| ${a.id} | ${a.status} | ${a.durationMs}ms | ${a.findingCount} |`);
  lines.push('');
  lines.push('_Generated by VibeCheck. A clean report is not a security guarantee._');
  return lines.join('\n') + '\n';
}

export function formatGithub(report: ScanReport): string {
  const lines: string[] = [];
  for (const f of sortFindings(report.findings)) {
    const level =
      f.severity === 'critical' || f.severity === 'high'
        ? 'error'
        : f.severity === 'medium'
          ? 'warning'
          : 'notice';
    const props: string[] = [];
    if (f.file) props.push(`file=${f.file}`);
    if (f.line) props.push(`line=${f.line}`);
    if (f.column) props.push(`col=${f.column}`);
    props.push(`title=${f.title.replace(/[\n\r]/g, ' ')}`);
    lines.push(`::${level} ${props.join(',')}::${f.message} [${f.ruleId}]`);
  }
  lines.push(
    `VibeCheck: ${report.total} finding(s) — ${SEVERITIES.map((s) => `${s}=${report.summary[s]}`).join(', ')}`,
  );
  return lines.join('\n') + '\n';
}

export function formatHtml(report: ScanReport): string {
  const rows = sortFindings(report.findings)
    .map((f) => {
      const loc = f.file ? `${escapeHtml(f.file)}${f.line ? ':' + f.line : ''}` : '(project)';
      return `<tr><td class="sev sev-${f.severity}">${f.severity}</td><td><code>${escapeHtml(f.ruleId)}</code></td><td>${loc}</td><td><strong>${escapeHtml(f.title)}</strong><br>${escapeHtml(f.message)}${f.evidence ? `<br><code class="ev">${escapeHtml(f.evidence)}</code>` : ''}${f.suggestion ? `<br><em>Fix: ${escapeHtml(f.suggestion)}</em>` : ''}</td></tr>`;
    })
    .join('\n');
  const counts = SEVERITIES.map(
    (s) => `<span class="chip sev-${s}">${s}: ${report.summary[s]}</span>`,
  ).join(' ');
  const analyzers = report.analyzers
    .map(
      (a) =>
        `<li>${escapeHtml(a.id)} — ${a.status} (${a.durationMs}ms, ${a.findingCount})${a.message ? ' — ' + escapeHtml(a.message) : ''}</li>`,
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VibeCheck Report — ${escapeHtml(report.project.name ?? 'project')}</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:2rem auto;max-width:1000px;padding:0 1rem;color:#111}h1{margin-bottom:.2rem}.sub{color:#555}table{border-collapse:collapse;width:100%;margin:1rem 0}th,td{border:1px solid #ddd;padding:.5rem;text-align:left;vertical-align:top}th{background:#f6f6f6}.ev{background:#f3f3f3;padding:.1rem .3rem}.chip{padding:.15rem .5rem;border-radius:999px;background:#eee;font-size:.85rem}.sev-critical{color:#b00020}.sev-high{color:#c0392b}.sev-medium{color:#b7791f}.sev-low{color:#2471a3}.sev-info{color:#666}code{font-family:ui-monospace,monospace;font-size:.9em}</style></head>
<body><h1>VibeCheck Report</h1>
<p class="sub">Don't Trust the Code. Verify It. · ${escapeHtml(report.project.name ?? '(unnamed)')}${report.project.version ? ' v' + escapeHtml(report.project.version) : ''} · ${escapeHtml(report.generatedAt)} · ${report.durationMs}ms</p>
<p>${counts} <strong>Total: ${report.total}</strong></p>
<p>Frameworks: ${escapeHtml(report.project.frameworks.join(', ') || 'none detected')} · Languages: ${escapeHtml(report.project.languages.join(', ') || 'none')} · Files: ${report.project.fileCount}</p>
<table><thead><tr><th>Severity</th><th>Rule</th><th>Location</th><th>Finding</th></tr></thead><tbody>
${rows || '<tr><td colspan="4">No issues found. ✓</td></tr>'}
</tbody></table>
<h2>Analyzer status</h2><ul>${analyzers}</ul>
<p><small>Generated by VibeCheck v${escapeHtml(report.version)}. A clean report is not a security guarantee.</small></p>
</body></html>\n`;
}

export function renderReport(report: ScanReport, format: ReportFormat, color: boolean): string {
  switch (format) {
    case 'json':
      return formatJson(report);
    case 'html':
      return formatHtml(report);
    case 'markdown':
      return formatMarkdown(report);
    case 'github':
      return formatGithub(report);
    default:
      return formatTerminal(report, color);
  }
}
