#!/usr/bin/env node
import { Command } from 'commander';
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { runScan, shouldFail } from '../core/engine.js';
import { loadConfig, findConfigFile, DEFAULT_CONFIG_JSON } from '../core/config.js';
import { applyBaseline, readBaseline, writeBaseline } from '../core/baseline.js';
import { renderReport, type ReportFormat } from '../reporters/reporters.js';
import { VERSION } from '../version.js';
import { severityRank, SEVERITIES, type Severity } from '../types/index.js';
import { scanFiles } from '../core/scanner.js';
import { discoverProject } from '../core/discovery.js';

function useColor(): boolean {
  return (
    Boolean(process.stdout.isTTY) && !process.env['NO_COLOR'] && process.env['TERM'] !== 'dumb'
  );
}

export async function scanCommand(target: string, opts: Record<string, unknown>): Promise<number> {
  const root = resolve(target);
  const format = (opts['format'] as string | undefined) ?? (opts['ci'] ? 'github' : 'terminal');
  const formats: ReportFormat[] = ['terminal', 'json', 'html', 'markdown', 'github'];
  if (!formats.includes(format as ReportFormat)) {
    console.error(`Unknown format '${format}'. Expected one of: ${formats.join(', ')}`);
    return 2;
  }
  let changedFiles: string[] | null = null;
  if (opts['changed']) {
    try {
      const out = execFileSync('git', ['diff', '--name-only', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
        shell: false,
      });
      changedFiles = out
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      // also staged/untracked
      try {
        const out2 = execFileSync('git', ['status', '--porcelain'], {
          cwd: root,
          encoding: 'utf8',
          shell: false,
        });
        for (const line of out2.split('\n')) {
          const p = line.slice(3).trim().split(' -> ').pop();
          if (p && !changedFiles.includes(p)) changedFiles.push(p);
        }
      } catch {
        /* not a git repo */
      }
    } catch {
      changedFiles = [];
    }
  }
  const { report } = await runScan({ root, execute: Boolean(opts['execute']), changedFiles });

  // baseline handling
  if (opts['writeBaseline']) {
    const p = resolve(root, String(opts['writeBaseline']));
    writeBaseline(report, p);
    console.error(`Baseline written to ${p} (${report.findings.length} signature(s)).`);
  }
  if (opts['baseline']) {
    const p = resolve(root, String(opts['baseline']));
    try {
      const baseline = readBaseline(p);
      const { kept, baselined } = applyBaseline(report, baseline);
      report.findings = kept;
      report.baselinedCount = baselined.length;
      const summary = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
      for (const f of kept) summary[f.severity]++;
      report.summary = summary;
      report.total = kept.length;
    } catch (e) {
      console.error(`Could not load baseline ${p}: ${e instanceof Error ? e.message : String(e)}`);
      return 2;
    }
  }

  const outputPath = opts['output'] as string | undefined;
  const rendered = renderReport(report, format as ReportFormat, useColor());
  if (outputPath) {
    writeFileSync(resolve(root, outputPath), rendered, 'utf8');
    console.error(`Report written to ${resolve(root, outputPath)}`);
  } else {
    process.stdout.write(rendered);
  }

  const failOn = (opts['failOn'] as Severity | undefined) ?? loadConfigBestEffort(root);
  const ci =
    Boolean(opts['ci']) || outputPath !== undefined || format !== 'terminal' || baselineUsed(opts);
  if (shouldFail(report, failOn) && (ci || true)) {
    // CLI contract: non-zero exit when findings meet the configured threshold.
    // Terminal interactive scans surface this too so scripts/agents can rely on it.
    return 1;
  }
  return 0;
}

function baselineUsed(opts: Record<string, unknown>): boolean {
  return Boolean(opts['baseline']);
}
function loadConfigBestEffort(root: string): Severity {
  try {
    return loadConfig(root).config.failOn;
  } catch {
    return 'high';
  }
}

export function doctorCommand(target: string): number {
  const root = resolve(target);
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const nodeMajor = Number(process.versions.node.split('.')[0] ?? 0);
  checks.push({ name: 'Node.js >= 18', ok: nodeMajor >= 18, detail: `v${process.versions.node}` });
  checks.push({
    name: 'package.json present',
    ok: existsSync(join(root, 'package.json')),
    detail: join(root, 'package.json'),
  });
  let configOk = true;
  let configDetail = 'no config file (defaults will be used)';
  try {
    const { source } = loadConfig(root);
    if (source) configDetail = source;
  } catch (e) {
    configOk = false;
    configDetail = e instanceof Error ? e.message : String(e);
  }
  checks.push({ name: 'VibeCheck configuration valid', ok: configOk, detail: configDetail });
  const files = scanFiles(root, []);
  const project = discoverProject(root, files);
  checks.push({
    name: 'Source files discoverable',
    ok: files.length > 0,
    detail: `${files.length} file(s)`,
  });
  checks.push({
    name: 'Project detected',
    ok: project.frameworks.length > 0 || project.languages.length > 0,
    detail: [...project.frameworks, ...project.languages].join(', ') || 'none',
  });
  checks.push({
    name: 'Lockfile present',
    ok: project.lockfiles.length > 0,
    detail: project.lockfiles.join(', ') || 'none found',
  });
  // git availability (best effort, no shell)
  let gitOk = false;
  try {
    execFileSync('git', ['--version'], { encoding: 'utf8', shell: false });
    gitOk = true;
  } catch {
    gitOk = false;
  }
  checks.push({
    name: 'git available (for --changed)',
    ok: gitOk,
    detail: gitOk ? 'found' : 'not found',
  });

  const color = useColor();
  const lines = ['VibeCheck Doctor', ''];
  for (const ch of checks) {
    const mark = ch.ok ? (color ? '\x1b[92m✓\x1b[0m' : '✓') : color ? '\x1b[91m✗\x1b[0m' : '✗';
    lines.push(`${mark} ${ch.name} — ${ch.detail}`);
  }
  lines.push('');
  const failed = checks.filter((c) => !c.ok).length;
  lines.push(
    failed === 0
      ? 'All critical checks passed.'
      : `${failed} check(s) need attention (see above; some are informational).`,
  );
  // vibecheck-disable-next-line quality/console-log
  console.log(lines.join('\n'));
  return failed === 0 ? 0 : 1;
}

export function initCommand(target: string): number {
  const root = resolve(target);
  const existing = findConfigFile(root);
  if (existing) {
    // vibecheck-disable-next-line quality/console-log
    console.log(`Configuration already exists at ${existing}; leaving it unchanged.`);
    return 0;
  }
  const dest = join(root, '.vibecheckrc.json');
  writeFileSync(dest, DEFAULT_CONFIG_JSON + '\n', 'utf8');
  // vibecheck-disable-next-line quality/console-log
  console.log(`Created ${dest}`);
  // vibecheck-disable-next-line quality/console-log
  console.log(
    'Edit it to tune ignore patterns, disabled analyzers, failOn severity and execution permission.',
  );
  return 0;
}

export function configCommand(target: string): number {
  const root = resolve(target);
  try {
    const { config, source } = loadConfig(root);
    // vibecheck-disable-next-line quality/console-log
    console.log(JSON.stringify({ source: source ?? '(defaults)', config }, null, 2));
    return 0;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 2;
  }
}

export function main(argv: string[] = process.argv): void {
  const program = new Command();
  program
    .name('vibecheck')
    .description("The quality gate for AI-generated code. Don't Trust the Code. Verify It.")
    .version(VERSION, '-v, --version', 'output the version number');

  program
    .command('scan')
    .description(
      'Scan a project and report quality, dependency, import, configuration and security issues.',
    )
    .argument('[path]', 'project directory to scan', '.')
    .option('--format <format>', 'output format: terminal | json | html | markdown | github')
    .option('--ci', 'CI mode: GitHub annotation output and threshold-based exit code')
    .option('-o, --output <file>', 'write the report to a file instead of stdout')
    .option(
      '--execute',
      "allow running the project's tsc/build/test scripts (explicit opt-in; off by default)",
    )
    .option(
      '--fail-on <severity>',
      'minimum severity that fails the scan: ' + SEVERITIES.join(' | '),
    )
    .option('--changed', 'only report findings in files changed vs git HEAD')
    .option('--baseline <file>', 'load a baseline file and hide known findings')
    .option('--write-baseline <file>', 'write current findings to a baseline file')
    .action(async (target: string, opts: Record<string, unknown>) => {
      if (opts['failOn'] && !SEVERITIES.includes(opts['failOn'] as Severity)) {
        console.error(
          `Invalid --fail-on '${String(opts['failOn'])}. Expected one of: ${SEVERITIES.join(', ')}`,
        );
        process.exitCode = 2;
        return;
      }
      void severityRank;
      try {
        process.exitCode = await scanCommand(target, opts);
      } catch (e) {
        console.error(`vibecheck: scan failed: ${e instanceof Error ? e.message : String(e)}`);
        process.exitCode = 2;
      }
    });

  program
    .command('doctor')
    .description('Check the local environment and project prerequisites.')
    .argument('[path]', 'project directory', '.')
    .action((target: string) => {
      process.exitCode = doctorCommand(target);
    });

  program
    .command('init')
    .description('Create a default .vibecheckrc.json configuration file.')
    .argument('[path]', 'project directory', '.')
    .action((target: string) => {
      process.exitCode = initCommand(target);
    });

  program
    .command('config')
    .description('Print the effective configuration and where it was loaded from.')
    .argument('[path]', 'project directory', '.')
    .action((target: string) => {
      process.exitCode = configCommand(target);
    });

  program.parseAsync(argv).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 2;
  });
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    // Resolve symlinks: when invoked via an npm-installed bin shim, argv[1] is the
    // symlink path while import.meta.url is the real path.
    return realpathSync(resolve(entry)) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMainModule()) main();
