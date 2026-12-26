import type { Severity } from '../../types/findings.js';
import { isPlainObject } from '../../utils/text.js';
import type { ScanContext } from '../../types/context.js';

export interface AuditVulnerability {
  name: string;
  severity: Severity;
  title: string;
  range?: string;
  fixAvailable: string | null;
  url?: string;
  direct: boolean;
}

export type AuditResult =
  | { status: 'ok'; vulnerabilities: AuditVulnerability[]; totalDependencies: number }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; reason: string };

function mapSeverity(value: unknown): Severity {
  switch (value) {
    case 'critical':
      return 'critical';
    case 'high':
      return 'high';
    case 'moderate':
    case 'medium':
      return 'medium';
    case 'low':
      return 'low';
    default:
      return 'info';
  }
}

interface NpmAuditVia {
  source?: unknown;
  title?: unknown;
  url?: unknown;
  severity?: unknown;
  range?: unknown;
}

/** Interpret npm audit's JSON output. Exported for tests. */
export function parseAuditJson(raw: string): AuditResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return {
      status: 'failed',
      reason: 'npm audit did not return JSON (offline, private registry or npm error).',
    };
  }
  if (!isPlainObject(json)) {
    return { status: 'failed', reason: 'Unexpected npm audit output.' };
  }
  if (json.error && isPlainObject(json.error)) {
    const message =
      typeof json.error.summary === 'string' ? json.error.summary : 'npm audit reported an error';
    return { status: 'failed', reason: message };
  }

  const metadata = isPlainObject(json.metadata) ? json.metadata : undefined;
  const totalDependencies =
    metadata && typeof metadata.dependencies === 'number' ? metadata.dependencies : 0;

  const vulnerabilities: AuditVulnerability[] = [];
  if (isPlainObject(json.vulnerabilities)) {
    for (const [name, value] of Object.entries(json.vulnerabilities)) {
      if (!isPlainObject(value)) continue;
      const via = Array.isArray(value.via)
        ? (value.via.filter(isPlainObject) as NpmAuditVia[])
        : [];
      const primary = via[0];
      const title =
        (primary && typeof primary.title === 'string' && primary.title) ||
        (typeof value.name === 'string'
          ? `Vulnerability in ${value.name}`
          : `Vulnerability in ${name}`);
      const url = primary && typeof primary.url === 'string' ? primary.url : undefined;
      const range = typeof value.range === 'string' ? value.range : undefined;
      const fixAvailable = value.fixAvailable;
      let fix: string | null = null;
      if (fixAvailable === true) fix = 'yes';
      else if (isPlainObject(fixAvailable)) {
        const fixName = typeof fixAvailable.name === 'string' ? fixAvailable.name : name;
        const fixVersion =
          typeof fixAvailable.version === 'string' ? fixAvailable.version : 'latest';
        fix = `${fixName}@${fixVersion}`;
      }
      vulnerabilities.push({
        name,
        severity: mapSeverity(value.severity),
        title: title.length > 200 ? `${title.slice(0, 197)}...` : title,
        ...(range ? { range } : {}),
        fixAvailable: fix,
        ...(url ? { url } : {}),
        direct: value.isDirect === true,
      });
    }
  } else if (isPlainObject(json.advisories)) {
    // npm v6 fallback.
    for (const value of Object.values(json.advisories)) {
      if (!isPlainObject(value)) continue;
      const moduleName = typeof value.module_name === 'string' ? value.module_name : 'unknown';
      vulnerabilities.push({
        name: moduleName,
        severity: mapSeverity(value.severity),
        title: typeof value.title === 'string' ? value.title : `Vulnerability in ${moduleName}`,
        ...(typeof value.vulnerable_versions === 'string'
          ? { range: value.vulnerable_versions }
          : {}),
        fixAvailable: null,
        ...(typeof value.url === 'string' ? { url: value.url } : {}),
        direct: false,
      });
    }
  }

  return { status: 'ok', vulnerabilities, totalDependencies };
}

/**
 * Run `npm audit --json` against the project. This is the only network access
 * VibeCheck performs, it is opt-out (`--no-audit`) and results are never
 * invented: when the audit cannot run, the check says so.
 */
export async function runAudit(ctx: ScanContext): Promise<AuditResult> {
  const hasPackageLock = ctx.files.has('package-lock.json') || ctx.files.has('npm-shrinkwrap.json');
  if (!hasPackageLock) {
    return {
      status: 'skipped',
      reason:
        'No npm lockfile found, so `npm audit` cannot be used. Run it with your own package manager if supported.',
    };
  }
  if (!ctx.project.hasNodeModules) {
    return {
      status: 'skipped',
      reason: 'node_modules is missing; install dependencies before running a vulnerability audit.',
    };
  }
  if (!ctx.exec.has('npm')) {
    return { status: 'skipped', reason: 'npm is not available on this machine.' };
  }

  ctx.progress('Running npm audit (network access)');
  const result = await ctx.exec.run('npm', ['audit', '--json'], {
    timeoutMs: Math.min(ctx.config.commandTimeoutMs, 120_000),
  });

  if (result.spawnError) {
    return { status: 'failed', reason: result.spawnError };
  }
  if (result.timedOut) {
    return { status: 'failed', reason: 'npm audit timed out.' };
  }
  if (result.aborted) {
    return { status: 'failed', reason: 'npm audit was cancelled.' };
  }
  if (result.stdout.trim() === '') {
    const detail = result.stderr.trim().split('\n')[0] ?? 'no output';
    return { status: 'failed', reason: `npm audit produced no output (${detail}).` };
  }
  return parseAuditJson(result.stdout);
}

export interface OutdatedEntry {
  name: string;
  current?: string;
  wanted?: string;
  latest?: string;
}

/** Run `npm outdated --json`; opt-in because it also uses the network. */
export async function runOutdated(
  ctx: ScanContext,
): Promise<{ status: 'ok'; entries: OutdatedEntry[] } | { status: 'skipped'; reason: string }> {
  if (!ctx.project.hasNodeModules) {
    return { status: 'skipped', reason: 'node_modules is missing.' };
  }
  if (!ctx.exec.has('npm')) return { status: 'skipped', reason: 'npm is not available.' };
  const result = await ctx.exec.run('npm', ['outdated', '--json'], {
    timeoutMs: Math.min(ctx.config.commandTimeoutMs, 120_000),
  });
  if (result.timedOut || result.aborted)
    return { status: 'skipped', reason: 'npm outdated did not finish.' };
  const raw = result.stdout.trim();
  if (raw === '' || raw === '{}') return { status: 'ok', entries: [] };
  try {
    const json: unknown = JSON.parse(raw);
    if (!isPlainObject(json))
      return { status: 'skipped', reason: 'Unexpected npm outdated output.' };
    const entries: OutdatedEntry[] = [];
    for (const [name, value] of Object.entries(json)) {
      if (!isPlainObject(value)) continue;
      entries.push({
        name,
        ...(typeof value.current === 'string' ? { current: value.current } : {}),
        ...(typeof value.wanted === 'string' ? { wanted: value.wanted } : {}),
        ...(typeof value.latest === 'string' ? { latest: value.latest } : {}),
      });
    }
    return { status: 'ok', entries };
  } catch {
    return { status: 'skipped', reason: 'npm outdated did not return JSON.' };
  }
}
