import type { ScanReport } from '../../types/project.js';
import type { Finding, Severity } from '../../types/findings.js';
import { createPalette, NO_COLOR_PALETTE } from '../../utils/color.js';
import {
  formatDuration,
  padEndVisible,
  pluralize,
  progressBar,
  truncate,
  wrapText,
} from '../../utils/format.js';
import { gradeColor, severityColor, severityOrder, statusGlyph } from './theme.js';

export interface TerminalReportOptions {
  color?: boolean;
  verbose?: boolean;
  quiet?: boolean;
  unicode?: boolean;
  /** Extra report files to mention at the end. */
  writtenReports?: Array<{ format: string; path: string }>;
  /** Maximum findings printed in non-verbose mode. */
  maxFindings?: number;
  width?: number;
}

const SEVERITY_WIDTH = 9;

function formatLocation(finding: Finding): string {
  if (!finding.file) return '';
  if (finding.line === undefined) return finding.file;
  return `${finding.file}:${finding.line}${finding.column ? `:${finding.column}` : ''}`;
}

function scoreWord(score: number): string {
  if (score >= 90) return 'excellent';
  if (score >= 75) return 'good';
  if (score >= 50) return 'needs work';
  return 'risky';
}

function summaryCounts(report: ScanReport): string {
  const parts: string[] = [];
  for (const severity of severityOrder()) {
    const count = report.summary.counts[severity];
    if (count > 0) parts.push(`${count} ${severity}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'no issues';
}

function nextSteps(report: ScanReport): string[] {
  const steps: string[] = [];
  const blocking = report.findings.filter(
    (finding) =>
      !finding.suppressed && (finding.severity === 'critical' || finding.severity === 'high'),
  );
  if (blocking.length > 0) {
    steps.push(
      `Fix the ${blocking.length} critical/high ${pluralize(blocking.length, 'finding')} before shipping.`,
    );
  }
  const buildCheck = report.checks.find((check) => check.id === 'build');
  const hasBuildScript = Boolean(report.project.scripts.build);
  if (
    hasBuildScript &&
    buildCheck?.status === 'skip' &&
    !report.execution.commands.some((command) => /run build/.test(command.command))
  ) {
    steps.push('Validate the production build with `vibecheck scan . --build`.');
  }
  const envCheck = report.checks.find((check) => check.id === 'environment');
  if (envCheck?.status === 'warn' || envCheck?.status === 'fail') {
    steps.push(
      'Document required environment variables in `.env.example` (never commit real values).',
    );
  }
  if (!report.project.hasCi) {
    steps.push(
      'Add the VibeCheck workflow to run these checks on every pull request (`vibecheck init`).',
    );
  }
  if (report.summary.counts.low + report.summary.counts.medium > 0) {
    steps.push('Review medium/low findings — they are cheap to fix now and expensive later.');
  }
  return steps.slice(0, 3);
}

/**
 * Render the human readable terminal report. Pure function: returns a string so
 * it can be tested and reused (e.g. by wrappers).
 */
export function renderTerminalReport(
  report: ScanReport,
  options: TerminalReportOptions = {},
): string {
  const palette =
    options.color === false ? NO_COLOR_PALETTE : createPalette(options.color ?? false);
  const unicode = options.unicode ?? true;
  const width = Math.max(60, Math.min(options.width ?? 100, 160));
  const verbose = options.verbose ?? false;
  const quiet = options.quiet ?? false;
  const maxFindings = verbose ? Number.POSITIVE_INFINITY : (options.maxFindings ?? 30);
  const lines: string[] = [];
  const dot = unicode ? '·' : '|';

  const p = palette;
  const label = (text: string) => p.gray(padEndVisible(text, 12));

  // ------------------------------------------------------------------ header
  lines.push('');
  lines.push(`${p.bold(p.cyan('VIBECHECK'))} ${p.gray(`v${report.tool.version}`)}`);
  lines.push(p.gray("Don't trust the code. Verify it."));
  lines.push('');

  // ----------------------------------------------------------------- project
  const project = report.project;
  const stack = [
    project.frameworks.find((framework) => framework.kind !== 'tooling')?.name,
    project.primaryLanguage,
    project.packageManagers[0]?.name,
  ]
    .filter((value): value is string => Boolean(value))
    .join(` ${dot} `);

  lines.push(`${label('Project')}${project.name}`);
  lines.push(`${label('Path')}${report.target.path}`);
  lines.push(`${label('Stack')}${stack || 'Unknown'}`);
  const fileSummary = `${project.fileCount} files (${project.sourceFileCount} source)`;
  lines.push(`${label('Files')}${fileSummary}`);
  const when = new Date(report.generatedAt);
  const timestamp = Number.isNaN(when.getTime())
    ? report.generatedAt
    : when.toISOString().replace('T', ' ').slice(0, 19);
  lines.push(`${label('Scanned')}${timestamp} UTC ${dot} ${formatDuration(report.durationMs)}`);
  const declared =
    Object.keys(project.dependencies.dependencies).length +
    Object.keys(project.dependencies.devDependencies).length;
  const installNote =
    declared > 0 && !project.hasNodeModules ? ` ${dot} dependencies not installed` : '';
  lines.push(`${label('Mode')}${report.execution.mode}${installNote}`);
  lines.push('');

  // ------------------------------------------------------------------ checks
  if (!quiet) {
    lines.push(p.bold('Checks'));
    const titleWidth = Math.max(24, ...report.checks.map((check) => check.title.length + 2));
    for (const check of report.checks) {
      const glyph = statusGlyph(check.status);
      const tag = glyph.color(p, glyph.label);
      const title = padEndVisible(check.title, titleWidth);
      const summary = truncate(check.summary, Math.max(20, width - titleWidth - 18));
      lines.push(`  ${tag} ${title}${check.status === 'fail' ? p.bold(summary) : p.gray(summary)}`);
      if (verbose) {
        for (const note of check.notes ?? []) {
          for (const wrapped of wrapText(note, width - 12))
            lines.push(`        ${p.gray(wrapped)}`);
        }
        if (check.skippedReason && check.notes === undefined) {
          lines.push(`        ${p.gray(check.skippedReason)}`);
        }
      }
    }
    lines.push('');
  }

  // ------------------------------------------------------------------ issues
  const activeFindings = report.findings.filter((finding) => !finding.suppressed);
  if (!quiet) {
    if (activeFindings.length === 0) {
      lines.push(p.bold('Issues'));
      lines.push(`  ${p.green('None detected by the enabled checks.')}`);
      lines.push(
        `  ${p.gray('This is not a guarantee of correctness or security — review the notes above.')}`,
      );
      lines.push('');
    } else {
      lines.push(p.bold(`Issues ${p.gray(`(${activeFindings.length})`)}`));
      let printed = 0;
      for (const finding of activeFindings) {
        if (printed >= maxFindings) break;
        printed += 1;
        const color = severityColor(p, finding.severity);
        const severity = color(padEndVisible(finding.severity.toUpperCase(), SEVERITY_WIDTH));
        const confidence =
          finding.confidence === 'confirmed' ? '' : p.gray(` (${finding.confidence})`);
        lines.push(`  ${severity}${p.bold(finding.title)}${confidence}`);
        const location = formatLocation(finding);
        if (location) lines.push(`  ${' '.repeat(SEVERITY_WIDTH)}${p.cyan(location)}`);
        for (const wrapped of wrapText(finding.message, width - SEVERITY_WIDTH - 2)) {
          lines.push(`  ${' '.repeat(SEVERITY_WIDTH)}${wrapped}`);
        }
        if (finding.suggestion) {
          const wrapped = wrapText(finding.suggestion, width - SEVERITY_WIDTH - 7);
          wrapped.forEach((line, index) => {
            const prefix = index === 0 ? p.green('fix: ') : '     ';
            lines.push(`  ${' '.repeat(SEVERITY_WIDTH)}${prefix}${p.gray(line)}`);
          });
        }
        if (verbose && finding.evidence) {
          lines.push(
            `  ${' '.repeat(SEVERITY_WIDTH)}${p.gray(`evidence: ${truncate(finding.evidence, width - 20)}`)}`,
          );
        }
        if (verbose && finding.docs) {
          lines.push(`  ${' '.repeat(SEVERITY_WIDTH)}${p.gray(`docs: ${finding.docs}`)}`);
        }
        lines.push('');
      }
      if (activeFindings.length > printed) {
        lines.push(
          `  ${p.gray(`… ${activeFindings.length - printed} more ${pluralize(activeFindings.length - printed, 'finding')} — see the JSON or HTML report, or run with --verbose.`)}`,
        );
        lines.push('');
      }
    }
  }

  // ------------------------------------------------------------------- score
  const gradePaint = gradeColor(p, report.summary.grade);
  const bar = progressBar(report.summary.score, 20);
  const barPaint =
    report.summary.score >= 90 ? p.green : report.summary.score >= 70 ? p.yellow : p.red;
  lines.push(
    `${p.bold('Quality score')}  ${gradePaint(p.bold(`${report.summary.score}/100`))} ${p.gray(scoreWord(report.summary.score))}`,
  );
  lines.push(`  ${barPaint(bar)}  ${p.gray(summaryCounts(report))}`);
  const suppressed = report.summary.suppressedFindings;
  if (suppressed > 0)
    lines.push(
      `  ${p.gray(`${suppressed} ${pluralize(suppressed, 'finding')} suppressed by configuration`)}`,
    );
  lines.push('');

  // ----------------------------------------------------------------- reports
  if (options.writtenReports && options.writtenReports.length > 0) {
    lines.push(p.bold('Report generated'));
    for (const file of options.writtenReports) {
      lines.push(`  ${p.cyan(file.path)} ${p.gray(`(${file.format})`)}`);
    }
    lines.push('');
  }

  // ------------------------------------------------------------- next steps
  const steps = nextSteps(report);
  if (!quiet && steps.length > 0) {
    lines.push(p.bold('Next steps'));
    for (const step of steps) lines.push(`  ${p.gray('›')} ${step}`);
    lines.push('');
  }

  if (verbose && report.execution.commands.length > 0) {
    lines.push(p.bold('Commands executed'));
    for (const command of report.execution.commands) {
      lines.push(
        `  ${p.gray('$')} ${command.command} ${p.gray(`(exit ${command.exitCode ?? 'n/a'}, ${formatDuration(command.durationMs)})`)}`,
      );
    }
    lines.push('');
  }

  lines.push(p.gray(report.disclaimer));
  lines.push('');
  return lines.join('\n');
}

/** GitHub Actions workflow commands for inline annotations. */
export function renderGithubAnnotations(report: ScanReport, limit = 50): string {
  const escape = (value: string) =>
    value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const lines: string[] = [];
  const active = report.findings.filter((finding) => !finding.suppressed);
  for (const finding of active.slice(0, limit)) {
    if (!['critical', 'high', 'medium'].includes(finding.severity)) continue;
    const level =
      finding.severity === 'critical' || finding.severity === 'high' ? 'error' : 'warning';
    const properties = [`title=${escape(`VibeCheck: ${finding.title}`)}`];
    if (finding.file) properties.unshift(`file=${escape(finding.file)}`);
    if (finding.line) properties.push(`line=${finding.line}`);
    if (finding.column) properties.push(`col=${finding.column}`);
    const message = `${finding.message}${finding.suggestion ? ` — ${finding.suggestion}` : ''}`;
    lines.push(`::${level} ${properties.join(',')}::${escape(message)}`);
  }
  const blocked = report.summary.status === 'fail';
  lines.push(
    `::notice title=VibeCheck::Quality score ${report.summary.score}/100 (${report.summary.counts.critical} critical, ${report.summary.counts.high} high, ${report.summary.counts.medium} medium)${blocked ? ' — failing the build' : ''}.`,
  );
  return lines.join('\n');
}

export type { Severity };
