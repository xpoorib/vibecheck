import type { ScanReport } from '../../types/project.js';
import type { CheckResult, Finding, Severity } from '../../types/findings.js';
import { escapeHtml } from '../../utils/text.js';
import { formatDuration, truncate } from '../../utils/format.js';

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

function esc(value: string): string {
  return escapeHtml(value);
}

function statusClass(status: CheckResult['status']): string {
  return `status-${status}`;
}

function location(finding: Finding): string {
  if (!finding.file) return '';
  return finding.line
    ? `${finding.file}:${finding.line}${finding.column ? `:${finding.column}` : ''}`
    : finding.file;
}

function renderChips(values: string[]): string {
  if (values.length === 0) return '<span class="muted">none</span>';
  return values.map((value) => `<span class="chip">${esc(value)}</span>`).join('');
}

function renderCheckRows(checks: CheckResult[]): string {
  return checks
    .map((check) => {
      const notes =
        check.notes && check.notes.length > 0
          ? `<details class="check-notes"><summary>${check.notes.length} note${check.notes.length === 1 ? '' : 's'}</summary><ul>${check.notes
              .map((note) => `<li>${esc(note)}</li>`)
              .join('')}</ul></details>`
          : '';
      return `<tr>
      <td><span class="badge ${statusClass(check.status)}">${esc(check.status.toUpperCase())}</span></td>
      <td><strong>${esc(check.title)}</strong>${notes}</td>
      <td>${esc(check.summary)}</td>
      <td class="num">${formatDuration(check.durationMs)}</td>
    </tr>`;
    })
    .join('');
}

function renderFinding(finding: Finding): string {
  const evidence = finding.evidence
    ? `<pre class="evidence">${esc(truncate(finding.evidence, 800))}</pre>`
    : '';
  const suggestion = finding.suggestion
    ? `<p class="suggestion"><span>Fix</span> ${esc(finding.suggestion)}</p>`
    : '';
  const file = location(finding);
  return `<article class="finding sev-${finding.severity}${finding.suppressed ? ' is-suppressed' : ''}" data-severity="${finding.severity}" data-confidence="${finding.confidence}">
    <div class="finding-head">
      <span class="severity ${finding.severity}">${esc(finding.severity)}</span>
      <h3>${esc(finding.title)}</h3>
      <span class="confidence" title="How sure VibeCheck is about this finding">${esc(finding.confidence)}</span>
      ${finding.suppressed ? '<span class="suppressed-tag">suppressed</span>' : ''}
    </div>
    ${file ? `<p class="path">${esc(file)}</p>` : ''}
    <p class="message">${esc(finding.message)}</p>
    ${suggestion}
    ${evidence}
    <p class="rule">rule: <code>${esc(finding.rule)}</code>${finding.docs ? ` · <a href="https://github.com/xpoorib/vibecheck/blob/main/${esc(finding.docs)}">documentation</a>` : ''}</p>
  </article>`;
}

function renderFindings(report: ScanReport): string {
  const findings = report.findings;
  if (findings.length === 0) {
    return `<div class="empty">
      <p><strong>No issues detected by the enabled checks.</strong></p>
      <p class="muted">That is not a guarantee that the project is secure or correct. Review the check notes and test your application before shipping.</p>
    </div>`;
  }
  return `<div class="finding-list">${findings.map(renderFinding).join('')}</div>`;
}

function renderProjectDetails(report: ScanReport): string {
  const project = report.project;
  const rows: Array<[string, string]> = [
    ['Name', esc(project.name)],
    ['Version', project.version ? esc(project.version) : '<span class="muted">not set</span>'],
    ['Path', `<code>${esc(report.target.path)}</code>`],
    ['Primary language', esc(project.primaryLanguage)],
    [
      'Languages',
      renderChips(
        project.languages.slice(0, 6).map((language) => `${language.name} (${language.files})`),
      ),
    ],
    [
      'Frameworks',
      renderChips(
        project.frameworks.map(
          (framework) => `${framework.name}${framework.version ? ` ${framework.version}` : ''}`,
        ),
      ),
    ],
    ['Package managers', renderChips(project.packageManagers.map((manager) => manager.name))],
    ['Lockfiles', renderChips(project.lockfiles)],
    [
      'Node.js requirement',
      project.nodeEngine ? esc(project.nodeEngine) : '<span class="muted">not specified</span>',
    ],
    [
      'Test framework',
      project.testFramework
        ? esc(project.testFramework)
        : '<span class="muted">none detected</span>',
    ],
    [
      'Entry points',
      project.entryPoints.length > 0
        ? renderChips(project.entryPoints.slice(0, 8))
        : '<span class="muted">none</span>',
    ],
    [
      'Config files',
      project.configFiles.length > 0
        ? renderChips(project.configFiles.slice(0, 10))
        : '<span class="muted">none</span>',
    ],
    [
      'Scripts',
      Object.keys(project.scripts).length > 0
        ? `<div class="scripts">${Object.entries(project.scripts)
            .map(
              ([name, command]) =>
                `<div><code>${esc(name)}</code> <span class="muted">${esc(truncate(command, 90))}</span></div>`,
            )
            .join('')}</div>`
        : '<span class="muted">none</span>',
    ],
  ];
  return `<dl class="details">${rows
    .map(([key, value]) => `<div class="detail-row"><dt>${key}</dt><dd>${value}</dd></div>`)
    .join('')}</dl>`;
}

function renderCommands(report: ScanReport): string {
  if (report.execution.commands.length === 0) {
    return `<p class="muted">No external commands were executed during this scan.</p>`;
  }
  return `<div class="table-wrap"><table>
    <thead><tr><th>Command</th><th>Exit</th><th>Duration</th></tr></thead>
    <tbody>${report.execution.commands
      .map(
        (command) => `<tr>
          <td><code>${esc(command.command)}</code></td>
          <td>${command.exitCode ?? 'n/a'}${command.timedOut ? ' (timeout)' : ''}</td>
          <td>${formatDuration(command.durationMs)}</td>
        </tr>`,
      )
      .join('')}</tbody>
  </table></div>`;
}

/**
 * Render a fully self-contained HTML report. No external assets, no fonts, no
 * scripts other than the small filter helper embedded below.
 */
export function renderHtmlReport(report: ScanReport): string {
  const summary = report.summary;
  const totalFindings = report.findings.length;
  const circumference = 2 * Math.PI * 52;
  const dashOffset = circumference * (1 - summary.score / 100);
  const generated = new Date(report.generatedAt);
  const generatedText = Number.isNaN(generated.getTime())
    ? report.generatedAt
    : `${generated.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
  const statusText =
    summary.status === 'fail'
      ? 'Blocking issues found'
      : summary.status === 'warn'
        ? 'Warnings found'
        : 'No blocking issues';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="VibeCheck ${esc(report.tool.version)}">
<title>VibeCheck report · ${esc(report.project.name)}</title>
<style>
:root{
  color-scheme: dark light;
  --bg:#0b1020; --bg-soft:#121a30; --card:#151f38; --card-2:#1b2745;
  --text:#e8ecf8; --muted:#93a0bd; --line:#26314f; --accent:#6ee7ff; --accent-2:#a78bfa;
  --critical:#ff5d7a; --high:#ff8a5c; --medium:#ffd166; --low:#7cc4ff; --info:#95a3c4;
  --pass:#3ddc97; --warn:#ffd166; --fail:#ff5d7a; --skip:#7c89a8;
  --radius:14px;
}
@media (prefers-color-scheme: light){
  :root{--bg:#f4f6fb;--bg-soft:#eef2f9;--card:#ffffff;--card-2:#f7f9fd;--text:#16203a;--muted:#5c6b8a;--line:#dde4f1;}
}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 10% -10%,rgba(110,231,255,.12),transparent),radial-gradient(900px 500px at 90% 0%,rgba(167,139,250,.12),transparent),var(--bg);color:var(--text);font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;}
a{color:var(--accent)}
code,pre,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
.wrap{max-width:1080px;margin:0 auto;padding:32px 20px 64px}
.hero{display:flex;flex-wrap:wrap;gap:24px;align-items:center;justify-content:space-between;margin-bottom:24px}
.brand h1{font-size:26px;letter-spacing:.35em;margin:0;font-weight:800}
.brand .version{font-size:12px;letter-spacing:.1em;color:var(--muted);font-weight:500;vertical-align:middle;margin-left:8px}
.tagline{margin:6px 0 0;color:var(--muted)}
.ring{position:relative;width:150px;height:150px;flex:0 0 auto}
.ring svg{transform:rotate(-90deg)}
.ring .track{stroke:var(--line);fill:none;stroke-width:10}
.ring .value{fill:none;stroke-width:10;stroke-linecap:round;transition:stroke-dashoffset .6s ease}
.ring[data-status="pass"] .value{stroke:var(--pass)}
.ring[data-status="warn"] .value{stroke:var(--warn)}
.ring[data-status="fail"] .value{stroke:var(--fail)}
.ring-text{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.ring-text strong{font-size:30px;line-height:1}
.ring-text small{color:var(--muted);text-transform:uppercase;letter-spacing:.12em;font-size:10px;margin-top:4px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:20px 0}
.card{background:linear-gradient(180deg,var(--card),var(--card-2));border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px}
.card .k{display:block;color:var(--muted);font-size:11px;letter-spacing:.12em;text-transform:uppercase}
.card .v{font-size:24px;font-weight:700;margin-top:4px}
.card.critical .v{color:var(--critical)}.card.high .v{color:var(--high)}.card.medium .v{color:var(--medium)}.card.low .v{color:var(--low)}.card.info .v{color:var(--info)}
.panel{background:linear-gradient(180deg,var(--card),var(--card-2));border:1px solid var(--line);border-radius:16px;padding:20px;margin:18px 0}
.panel h2{margin:0 0 14px;font-size:17px;letter-spacing:.02em;display:flex;align-items:center;gap:10px}
.panel h2 .hint{font-size:12px;color:var(--muted);font-weight:400}
.meta-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}
.meta-grid .k{display:block;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.1em}
.meta-grid .v{font-weight:600;margin-top:2px;overflow-wrap:anywhere}
.table-wrap{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:14px}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:600}
td.num{text-align:right;color:var(--muted);white-space:nowrap}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.06em}
.status-pass{background:rgba(61,220,151,.14);color:var(--pass)}
.status-warn{background:rgba(255,209,102,.14);color:var(--warn)}
.status-fail{background:rgba(255,93,122,.16);color:var(--fail)}
.status-skip{background:rgba(124,137,168,.16);color:var(--skip)}
.status-error{background:rgba(167,139,250,.18);color:var(--accent-2)}
.check-notes{margin-top:6px}
.check-notes summary{cursor:pointer;color:var(--muted);font-size:12px}
.check-notes ul{margin:8px 0 0;padding-left:18px;color:var(--muted);font-size:13px}
.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
.chip,.filter{background:var(--bg-soft);border:1px solid var(--line);border-radius:999px;padding:3px 10px;font-size:12px;color:var(--text)}
.filter{cursor:pointer;font-weight:600;letter-spacing:.03em}
.filter[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:#04121f}
.search{flex:1 1 200px;min-width:180px;background:var(--bg-soft);border:1px solid var(--line);border-radius:10px;padding:8px 12px;color:var(--text);font-size:14px}
.finding{border:1px solid var(--line);border-left:4px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:12px;background:rgba(255,255,255,.015)}
.finding.sev-critical{border-left-color:var(--critical)}
.finding.sev-high{border-left-color:var(--high)}
.finding.sev-medium{border-left-color:var(--medium)}
.finding.sev-low{border-left-color:var(--low)}
.finding.sev-info{border-left-color:var(--info)}
.finding.is-suppressed{opacity:.45}
.finding.head{display:flex}
.finding-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.finding-head h3{font-size:15px;margin:0;flex:1 1 auto}
.severity{font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;padding:3px 8px;border-radius:6px;background:var(--bg-soft)}
.severity.critical{color:var(--critical)}.severity.high{color:var(--high)}.severity.medium{color:var(--medium)}.severity.low{color:var(--low)}.severity.info{color:var(--info)}
.confidence,.suppressed-tag{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);border:1px solid var(--line);padding:2px 7px;border-radius:999px}
.path{margin:6px 0 2px;color:var(--accent);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;overflow-wrap:anywhere}
.message{margin:6px 0}
.suggestion{margin:10px 0 0;padding:10px 12px;border-radius:10px;background:rgba(61,220,151,.08);font-size:14px}
.suggestion span{display:inline-block;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--pass);margin-right:8px}
.evidence{margin:10px 0 0;padding:10px 12px;background:var(--bg-soft);border:1px solid var(--line);border-radius:10px;font-size:12.5px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto}
.rule{margin:10px 0 0;font-size:12px;color:var(--muted)}
.rule code{color:var(--text)}
.details{display:grid;gap:8px;margin:0}
.detail-row{display:grid;grid-template-columns:190px 1fr;gap:12px;padding:6px 0;border-bottom:1px dashed var(--line)}
.detail-row dt{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.detail-row dd{margin:0;overflow-wrap:anywhere}
.scripts div{margin-bottom:4px}
.muted{color:var(--muted)}
.empty{padding:18px;border:1px dashed var(--line);border-radius:12px}
footer{margin-top:26px;color:var(--muted);font-size:12.5px;border-top:1px solid var(--line);padding-top:16px}
.hidden{display:none !important}
@media (max-width:640px){.detail-row{grid-template-columns:1fr}.ring{width:120px;height:120px}}
@media print{body{background:#fff;color:#000}.panel,.card,.finding{break-inside:avoid}}
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div class="brand">
      <h1>VIBECHECK<span class="version">v${esc(report.tool.version)}</span></h1>
      <p class="tagline">Don't trust the code. Verify it.</p>
      <p class="muted">Report for <strong>${esc(report.project.name)}</strong> · ${esc(generatedText)} · scanned in ${formatDuration(report.durationMs)}</p>
    </div>
    <div class="ring" data-status="${summary.status}" role="img" aria-label="Quality score ${summary.score} out of 100, ${esc(summary.grade)}">
      <svg width="150" height="150" viewBox="0 0 120 120" aria-hidden="true">
        <circle class="track" cx="60" cy="60" r="52"></circle>
        <circle class="value" cx="60" cy="60" r="52" stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"></circle>
      </svg>
      <div class="ring-text"><strong>${summary.score}</strong><small>${esc(summary.grade)}</small></div>
    </div>
  </header>

  <section class="cards" aria-label="Summary">
    ${SEVERITIES.map(
      (severity) =>
        `<div class="card ${severity}"><span class="k">${severity}</span><span class="v">${summary.counts[severity]}</span></div>`,
    ).join('')}
    <div class="card"><span class="k">Status</span><span class="v" style="font-size:16px">${esc(statusText)}</span></div>
  </section>

  <section class="panel">
    <h2>Overview <span class="hint">${summary.checksRun} checks run · ${summary.checksSkipped} skipped · ${summary.suppressedFindings} findings suppressed</span></h2>
    <div class="meta-grid">
      <div><span class="k">Project path</span><div class="v"><code>${esc(report.target.path)}</code></div></div>
      <div><span class="k">Stack</span><div class="v">${esc(
        [
          report.project.frameworks.find((f) => f.kind !== 'tooling')?.name,
          report.project.primaryLanguage,
          report.project.packageManagers[0]?.name,
        ]
          .filter(Boolean)
          .join(' · ') || 'unknown',
      )}</div></div>
      <div><span class="k">Files</span><div class="v">${report.project.fileCount} (${report.project.sourceFileCount} source)</div></div>
      <div><span class="k">Execution mode</span><div class="v">${esc(report.execution.mode)}</div></div>
      <div><span class="k">Environment</span><div class="v">Node ${esc(report.environment.nodeVersion)} · ${esc(report.environment.platform)}/${esc(report.environment.arch)}</div></div>
      <div><span class="k">CI</span><div class="v">${report.environment.ci ? esc(report.environment.providers[0] ?? 'yes') : 'no'}</div></div>
    </div>
  </section>

  <section class="panel">
    <h2>Checks</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Status</th><th>Check</th><th>Result</th><th>Time</th></tr></thead>
      <tbody>${renderCheckRows(report.checks)}</tbody>
    </table></div>
  </section>

  <section class="panel">
    <h2>Findings <span class="hint">${totalFindings} total · sorted by severity</span></h2>
    <div class="toolbar" role="group" aria-label="Filter findings">
      <button class="filter" data-filter="all" aria-pressed="true">All</button>
      ${SEVERITIES.map(
        (severity) =>
          `<button class="filter" data-filter="${severity}" aria-pressed="false">${severity} (${report.findings.filter((f) => f.severity === severity && !f.suppressed).length})</button>`,
      ).join('')}
      <input class="search" type="search" placeholder="Filter by file, rule or message…" aria-label="Search findings">
    </div>
    <div id="findings">${renderFindings(report)}</div>
    <p class="muted" id="no-match" hidden>No findings match the current filter.</p>
  </section>

  <section class="panel">
    <h2>Project details</h2>
    ${renderProjectDetails(report)}
  </section>

  <section class="panel">
    <h2>Commands executed <span class="hint">VibeCheck only runs read-only tooling unless you pass --build</span></h2>
    ${renderCommands(report)}
  </section>

  <footer>
    <p><strong>${esc(report.disclaimer)}</strong></p>
    <p>Generated by VibeCheck v${esc(report.tool.version)} · report schema v${report.schemaVersion}. Findings are limited to what can be checked locally; confirmed findings are mechanically verified, heuristic findings need human review.</p>
  </footer>
</div>
<script>
(function () {
  var findings = Array.prototype.slice.call(document.querySelectorAll('#findings .finding'));
  var filters = Array.prototype.slice.call(document.querySelectorAll('.filter'));
  var search = document.querySelector('.search');
  var noMatch = document.getElementById('no-match');
  var active = 'all';

  function apply() {
    var term = (search && search.value ? search.value : '').toLowerCase();
    var visible = 0;
    findings.forEach(function (el) {
      var matchesSeverity = active === 'all' || el.dataset.severity === active;
      var matchesText = term === '' || el.textContent.toLowerCase().indexOf(term) !== -1;
      var show = matchesSeverity && matchesText;
      el.classList.toggle('hidden', !show);
      if (show) visible += 1;
    });
    if (noMatch) noMatch.hidden = visible !== 0 || findings.length === 0;
  }

  filters.forEach(function (button) {
    button.addEventListener('click', function () {
      active = button.dataset.filter;
      filters.forEach(function (other) { other.setAttribute('aria-pressed', other === button ? 'true' : 'false'); });
      apply();
    });
  });
  if (search) search.addEventListener('input', apply);
})();
</script>
</body>
</html>
`;
}
