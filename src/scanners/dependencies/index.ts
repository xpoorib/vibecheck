import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createCheckResult, createFinding, createSkippedCheck } from '../../core/finding.js';
import type { Scanner } from '../../types/findings.js';
import type { ScanContext } from '../../types/context.js';
import type { Finding } from '../../types/findings.js';
import { looksLikeValidRange, minimumVersionOf, parseVersion } from '../../utils/semver.js';
import {
  allDeclaredDependencies,
  dependencyCount,
  type PackageManifest,
} from '../project/packageJson.js';
import { PackageScopes } from '../imports/packageScopes.js';
import { readLockfile } from './lockfile.js';
import { runAudit, runOutdated } from './audit.js';

interface DependencyEntry {
  name: string;
  range: string;
  type: 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';
  scope: string;
}

const PRIMARY_LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];

async function installedPackages(ctx: ScanContext, names: string[]): Promise<Set<string>> {
  const installed = new Set<string>();
  await Promise.all(
    names.map(async (name) => {
      const target = path.join(ctx.root, 'node_modules', ...name.split('/'), 'package.json');
      try {
        await fs.access(target);
        installed.add(name);
      } catch {
        return;
      }
    }),
  );
  return installed;
}

function collectDeclared(manifest: PackageManifest, scope: string): DependencyEntry[] {
  const entries: DependencyEntry[] = [];
  for (const type of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ] as const) {
    for (const [name, range] of Object.entries(manifest[type])) {
      entries.push({ name, range, type, scope });
    }
  }
  return entries;
}

function isMonorepoWorkspaceProtocol(range: string): boolean {
  return range.startsWith('workspace:');
}

export const dependenciesScanner: Scanner = {
  id: 'dependencies',
  title: 'Dependencies',
  category: 'dependencies',
  async run(ctx) {
    const started = Date.now();
    if (!ctx.manifest.exists || !ctx.manifest.valid) {
      return createSkippedCheck(
        'dependencies',
        'Dependencies',
        'package.json is missing or invalid, so dependencies cannot be analysed.',
        Date.now() - started,
      );
    }

    const findings: Finding[] = [];
    const notes: string[] = [];
    const scopes = await PackageScopes.create(ctx.files, ctx.manifest);
    const entries = scopes
      .allManifests()
      .flatMap(({ directory, manifest }) => collectDeclared(manifest, directory));

    const seen = new Set<string>();
    const uniqueEntries = entries.filter((entry) => {
      const key = `${entry.scope}:${entry.name}:${entry.type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // ---------------------------------------------------------- range checks
    const invalidRanges: DependencyEntry[] = [];
    const wildcards: DependencyEntry[] = [];
    const localPaths: DependencyEntry[] = [];

    for (const entry of uniqueEntries) {
      if (isMonorepoWorkspaceProtocol(entry.range)) continue;
      if (!looksLikeValidRange(entry.range)) {
        invalidRanges.push(entry);
        continue;
      }
      if (entry.range.trim() === '*' || entry.range.trim().toLowerCase() === 'x') {
        wildcards.push(entry);
        continue;
      }
      if (/^(file|link|portal|patch):/.test(entry.range)) localPaths.push(entry);
    }

    for (const entry of invalidRanges) {
      findings.push(
        createFinding({
          rule: 'deps/invalid-range',
          message: `\`${entry.name}\` has an invalid version range: \`${entry.range}\`.`,
          file: entry.scope === '' ? 'package.json' : `${entry.scope}/package.json`,
          suggestion: `Use a valid semver range such as \`^1.2.3\`, \`~1.2.3\`, \`1.x\` or a dist-tag like \`latest\`. Run \`npm install ${entry.name}\` to write a valid range.`,
        }),
      );
    }

    for (const entry of wildcards.slice(0, 10)) {
      findings.push(
        createFinding({
          rule: 'deps/wildcard-range',
          message: `\`${entry.name}\` is pinned to \`${entry.range}\`, so any version (including a breaking major) may be installed.`,
          file: entry.scope === '' ? 'package.json' : `${entry.scope}/package.json`,
          suggestion:
            'Pin the dependency to a caret range (e.g. `^1.2.3`) and commit the lockfile.',
        }),
      );
    }

    for (const entry of localPaths.slice(0, 5)) {
      findings.push(
        createFinding({
          rule: 'deps/local-path',
          message: `\`${entry.name}\` points to a local path (\`${entry.range}\`).`,
          file: entry.scope === '' ? 'package.json' : `${entry.scope}/package.json`,
          suggestion:
            'Local paths require the referenced directory to exist and are a frequent cause of broken CI installs. Use a workspace (`workspace:*`) or publish the package.',
        }),
      );
    }

    // ------------------------------------------------------- installed check
    const rootEntries = uniqueEntries.filter((entry) => entry.scope === '');
    const installed =
      ctx.project.hasNodeModules && rootEntries.length > 0
        ? await installedPackages(
            ctx,
            rootEntries.map((entry) => entry.name),
          )
        : new Set<string>();

    if (ctx.project.hasNodeModules) {
      const missing = rootEntries.filter(
        (entry) => entry.type !== 'peerDependencies' && !installed.has(entry.name),
      );
      if (missing.length > 0) {
        const names = missing.map((entry) => entry.name);
        const listed = names.slice(0, 12).join(', ');
        findings.push(
          createFinding({
            rule: 'deps/not-installed',
            message: `${names.length} declared ${names.length === 1 ? 'dependency is' : 'dependencies are'} not installed: ${listed}${names.length > 12 ? `, +${names.length - 12} more` : ''}.`,
            file: 'package.json',
            suggestion: `Run \`${ctx.project.packageManagers[0]?.id ?? 'npm'} install\` to restore node_modules before building or deploying.`,
          }),
        );
      }
    } else {
      notes.push('node_modules is missing, so installed-package checks were skipped.');
    }

    // ------------------------------------------------- lockfile consistency
    const lockfile = PRIMARY_LOCKFILES.find((candidate) => ctx.files.has(candidate));
    if (lockfile) {
      const info = await readLockfile(ctx.files, lockfile);
      if (info) {
        notes.push(`Lockfile: ${info.file} (${info.format}, ${info.count} packages).`);
        for (const note of info.notes) notes.push(note);
        if (info.reliable && rootEntries.length > 0) {
          const missingFromLock = rootEntries.filter(
            (entry) =>
              entry.type !== 'peerDependencies' &&
              !isMonorepoWorkspaceProtocol(entry.range) &&
              !info.packages.has(entry.name),
          );
          if (missingFromLock.length > 0 && missingFromLock.length < rootEntries.length) {
            const names = missingFromLock.map((entry) => entry.name);
            findings.push(
              createFinding({
                rule: 'deps/lockfile-out-of-sync',
                message: `${names.length} declared ${names.length === 1 ? 'dependency is' : 'dependencies are'} missing from ${info.file}: ${names.slice(0, 10).join(', ')}${names.length > 10 ? ', …' : ''}.`,
                file: lockfile,
                suggestion: `Run \`${ctx.project.packageManagers[0]?.id ?? 'npm'} install\` and commit the updated lockfile so CI and local installs resolve the same versions.`,
              }),
            );
          }
        }
      }
    }

    // ---------------------------------------------------------- npm audit
    let auditSummary = 'Vulnerability audit disabled.';
    if (ctx.config.tools.audit) {
      const audit = await runAudit(ctx);
      if (audit.status === 'ok') {
        if (audit.vulnerabilities.length === 0) {
          auditSummary = 'npm audit: no known vulnerabilities reported.';
          notes.push(auditSummary);
        } else {
          auditSummary = `npm audit: ${audit.vulnerabilities.length} known vulnerabilit${audit.vulnerabilities.length === 1 ? 'y' : 'ies'}.`;
          notes.push(auditSummary);
          for (const vulnerability of audit.vulnerabilities) {
            const fix =
              vulnerability.fixAvailable === null
                ? 'No automatic fix is available. Check the advisory and consider replacing the package.'
                : vulnerability.fixAvailable === 'yes'
                  ? 'Run `npm audit fix` (review the diff before committing).'
                  : `Upgrade to \`${vulnerability.fixAvailable}\`.`;
            findings.push(
              createFinding({
                rule: 'deps/vulnerability',
                severity: vulnerability.severity,
                message: `${vulnerability.title}${vulnerability.range ? ` (affected range: ${vulnerability.range})` : ''} — package \`${vulnerability.name}\`${vulnerability.direct ? ' (direct dependency)' : ' (transitive dependency)'}.`,
                file: lockfile ?? 'package.json',
                suggestion: fix,
                ...(vulnerability.url ? { evidence: `advisory: ${vulnerability.url}` } : {}),
              }),
            );
          }
        }
      } else {
        // Never invent vulnerability results: report that the audit could not run.
        auditSummary = `Vulnerability audit unavailable: ${audit.reason}`;
        notes.push(auditSummary);
        findings.push(
          createFinding({
            rule: 'deps/audit-unavailable',
            message: `Could not check for known vulnerabilities: ${audit.reason}`,
            suggestion:
              'Run your package manager audit manually (e.g. `npm audit`) or re-run VibeCheck with network access. This scan does not claim the dependencies are free of known vulnerabilities.',
          }),
        );
      }
    } else {
      notes.push('Vulnerability audit skipped (--no-audit).');
    }

    // --------------------------------------------------------- outdated
    if (ctx.config.tools.outdated) {
      const outdated = await runOutdated(ctx);
      if (outdated.status === 'ok') {
        const major = outdated.entries.filter((entry) => {
          if (!entry.current || !entry.latest) return false;
          const current = parseVersion(entry.current);
          const latest = parseVersion(entry.latest);
          if (!current || !latest) return false;
          return latest.major > current.major;
        });
        notes.push(
          `Outdated check: ${outdated.entries.length} outdated, ${major.length} major updates.`,
        );
        for (const entry of major.slice(0, 15)) {
          findings.push(
            createFinding({
              rule: 'deps/outdated',
              message: `\`${entry.name}\` is on ${entry.current ?? 'an old version'}; the latest major is ${entry.latest}.`,
              file: 'package.json',
              suggestion: `Review the changelog and upgrade (\`npm install ${entry.name}@${entry.latest}\`). Major upgrades may contain breaking changes.`,
            }),
          );
        }
        if (major.length > 15) notes.push(`${major.length - 15} further major updates not listed.`);
      } else {
        notes.push(`Outdated check skipped: ${outdated.reason}`);
      }
    }

    const declaredCount = dependencyCount(ctx.manifest);
    const summaryProblems = findings.filter(
      (finding) =>
        !finding.suppressed && (finding.severity === 'critical' || finding.severity === 'high'),
    ).length;
    notes.unshift(
      `${declaredCount} dependencies declared (${Object.keys(ctx.manifest.dependencies).length} runtime, ${Object.keys(ctx.manifest.devDependencies).length} dev).`,
    );

    return createCheckResult('dependencies', 'Dependencies', findings, Date.now() - started, {
      summary:
        summaryProblems > 0
          ? `${declaredCount} dependencies · ${summaryProblems} blocking ${summaryProblems === 1 ? 'problem' : 'problems'}`
          : `${declaredCount} dependencies · ${findings.length === 0 ? 'configuration OK' : `${findings.length} advisory ${findings.length === 1 ? 'note' : 'notes'}`}`,
      notes,
    });
  },
};

export { readLockfile } from './lockfile.js';
export { runAudit, parseAuditJson, runOutdated } from './audit.js';
export type { AuditVulnerability, AuditResult } from './audit.js';
export { allDeclaredDependencies, minimumVersionOf };
