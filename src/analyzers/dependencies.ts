import { join } from 'node:path';
import { makeFinding } from '../finding.js';
import { exists, readJson } from '../utils/fs.js';
import type { Analyzer, AnalyzerResult, Finding, ScanContext } from '../types/index.js';

const VALID_RANGE = /^(latest|\*|x|\d+|[\^~>=<\s\d.*xX+-]+|[a-z]+\s+)?$/i;

export function isPlausibleRange(v: string): boolean {
  if (!v || (v.includes('://') && !v.startsWith('http'))) {
    // file:/git: URLs are plausible but noteworthy separately
    if (/^(file|link|git|github):/.test(v)) return true;
    if (v.includes('://')) return false;
  }
  if (/^(npm:|workspace:|catalog:)/.test(v)) return true;
  return (
    VALID_RANGE.test(v.trim()) ||
    /^(\^|~|>=?|<=?|=)?\s*v?\d+(\.\d+)?(\.\d+)?([-\w.+]*)?(\s*\|\|\s*.*)?$/.test(v.trim())
  );
}

function versionSatisfies(installed: string, range: string): boolean | null {
  const clean = installed.replace(/^v/, '');
  const m = clean.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  const maj = m[1] ?? '0';
  const min = m[2] ?? '0';
  const patch = m[3] ?? '0';
  const M = Number(maj);
  const r = range.trim();
  if (r === '*' || r === 'latest' || r === 'x' || r === '') return true;
  const firstAlt = r.split('||')[0]?.trim() ?? r;
  const cmp = firstAlt.match(/^(\^|~|>=?|<=?|=)?\s*v?(\d+)(?:\.(\d+|x))?(?:\.(\d+|x))?/);
  if (!cmp) return null;
  const op = cmp[1] ?? '';
  const rmaj = Number(cmp[2]);
  const rmin = cmp[3] && cmp[3] !== 'x' ? Number(cmp[3]) : 0;
  if (op === '^') return M === rmaj ? M > 0 || Number(min) >= rmin : false;
  if (op === '~') return M === rmaj && Number(min) === rmin;
  if (op === '>=') return M > rmaj || (M === rmaj && Number(min) >= rmin);
  if (op === '>') return M > rmaj || (M === rmaj && Number(min) > rmin);
  if (op === '<=') return M < rmaj || (M === rmaj && Number(min) <= rmin);
  if (op === '<') return M < rmaj || (M === rmaj && Number(min) < rmin);
  // exact / bare
  if (cmp[3] === undefined || cmp[3] === 'x') return M === rmaj;
  if (cmp[4] === undefined || cmp[4] === 'x') return M === rmaj && Number(min) === rmin;
  return M === rmaj && Number(min) === rmin && Number(patch) === Number(cmp[4]);
}

function analyze(ctx: ScanContext): AnalyzerResult {
  const findings: Finding[] = [];
  const pkg = ctx.project.packageJson;
  if (!pkg) return { findings, note: 'No package.json found; dependency analysis skipped.' };

  const deps = pkg.dependencies ?? {};
  const devDeps = pkg.devDependencies ?? {};
  const peers = pkg.peerDependencies ?? {};

  for (const [name, range] of Object.entries({ ...deps, ...devDeps, ...peers })) {
    if (!isPlausibleRange(range)) {
      findings.push(
        makeFinding({
          ruleId: 'dependencies/invalid-version-range',
          analyzer: 'dependencies',
          severity: 'medium',
          title: 'Invalid version range',
          message: `Dependency '${name}' has a version specifier that could not be parsed: '${range}'.`,
          file: 'package.json',
          evidence: `${name}: ${range}`,
          suggestion:
            'Use a valid semver range (e.g. ^1.2.3) or an explicit npm:/workspace: specifier.',
        }),
      );
    }
    if (
      /^(file|link):/.test(range) ||
      (range.includes('://') && !range.startsWith('https://registry'))
    ) {
      findings.push(
        makeFinding({
          ruleId: 'dependencies/non-registry-source',
          analyzer: 'dependencies',
          severity: 'low',
          title: 'Non-registry dependency source',
          message: `Dependency '${name}' is sourced from '${range}' rather than the npm registry.`,
          file: 'package.json',
          evidence: `${name}: ${range}`,
          suggestion: 'Prefer registry versions for reproducibility and supply-chain safety.',
          confidence: 'medium',
        }),
      );
    }
    // duplicate across sections
    if (deps[name] !== undefined && devDeps[name] !== undefined) {
      findings.push(
        makeFinding({
          ruleId: 'dependencies/duplicate-declaration',
          analyzer: 'dependencies',
          severity: 'low',
          title: 'Dependency declared twice',
          message: `'${name}' appears in both dependencies and devDependencies.`,
          file: 'package.json',
          evidence: name,
          suggestion: 'Keep it in one section only.',
        }),
      );
    }
    // installed check (only when node_modules exists)
    const nmPkg = join(ctx.root, 'node_modules', name, 'package.json');
    if (exists(nmPkg)) {
      const installed = readJson<{ version?: string }>(nmPkg);
      const iv = installed?.version;
      if (iv) {
        const ok = versionSatisfies(iv, range);
        if (ok === false) {
          findings.push(
            makeFinding({
              ruleId: 'dependencies/version-mismatch',
              analyzer: 'dependencies',
              severity: 'medium',
              title: 'Installed version does not satisfy declared range',
              message: `Installed ${name}@${iv} does not satisfy declared range '${range}'.`,
              file: 'package.json',
              evidence: `${name}: declared ${range}, installed ${iv}`,
              suggestion:
                'Run your package manager install to sync node_modules with the manifest/lockfile.',
              confidence: 'medium',
            }),
          );
        }
      }
    }
  }

  if (
    Object.keys(deps).length + Object.keys(devDeps).length > 0 &&
    ctx.project.lockfiles.length === 0
  ) {
    findings.push(
      makeFinding({
        ruleId: 'dependencies/missing-lockfile',
        analyzer: 'dependencies',
        severity: 'low',
        title: 'No lockfile found',
        message:
          'Dependencies are declared but no lockfile (package-lock.json, pnpm-lock.yaml, yarn.lock) is present, so installs are not reproducible.',
        file: 'package.json',
        suggestion: 'Commit a lockfile generated by your package manager.',
      }),
    );
  }
  return { findings };
}

export const dependencyAnalyzer: Analyzer = {
  id: 'dependencies',
  name: 'Dependency Analyzer',
  description: 'Validates declared dependencies, version ranges, duplicates and lockfile presence.',
  run: analyze,
};
export { versionSatisfies };
