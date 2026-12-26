import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findingsFor, rulesOf, scanFixture } from '../helpers.js';
import { exitCodeForSummary } from '../../src/core/scoring.js';
import { renderJsonReport } from '../../src/reporters/json/index.js';

describe('healthy JavaScript project', () => {
  it('detects the project, framework and entry points', async () => {
    const report = await scanFixture('valid-js-project');
    assert.equal(report.project.name, 'valid-js-project');
    assert.equal(report.project.primaryLanguage, 'JavaScript');
    assert.equal(report.project.packageManagers[0]?.id, 'npm');
    assert.equal(report.project.hasLockfile, true);
    assert.ok(report.project.entryPoints.includes('index.js'));
    assert.equal(report.project.sourceFileCount, 4);
  });

  it('reports no actionable findings and scores 100', async () => {
    const report = await scanFixture('valid-js-project');
    const actionable = report.findings.filter(
      (finding) => !finding.suppressed && finding.severity !== 'info',
    );
    assert.deepEqual(
      actionable.map((finding) => `${finding.rule}@${finding.file}`),
      [],
    );
    assert.equal(report.summary.score, 100);
    assert.equal(report.summary.status, 'pass');
    assert.equal(report.checks.find((check) => check.id === 'imports')?.status, 'pass');
    assert.equal(report.checks.find((check) => check.id === 'build')?.status, 'skip');
  });

  it('resolves every import', async () => {
    const report = await scanFixture('valid-js-project');
    const imports = report.checks.find((check) => check.id === 'imports');
    assert.match(imports?.summary ?? '', /imports resolved/);
    assert.equal(imports?.findings.length, 0);
  });
});

describe('broken TypeScript imports', () => {
  it('finds unresolved relative imports with file and line', async () => {
    const report = await scanFixture('broken-ts-imports');
    const unresolved = findingsFor(report.findings, 'imports/unresolved-relative');
    assert.ok(unresolved.length >= 1);
    const missing = unresolved.find((finding) => finding.message.includes('./missing-module'));
    assert.ok(missing, 'expected ./missing-module to be reported');
    assert.equal(missing?.file, 'src/index.ts');
    assert.ok((missing?.line ?? 0) > 0);
    assert.match(missing?.suggestion ?? '', /Did you mean|relative path|correct/i);
  });

  it('reports unresolvable path aliases', async () => {
    const report = await scanFixture('broken-ts-imports');
    const alias = findingsFor(report.findings, 'imports/unresolved-alias');
    assert.equal(alias.length, 1);
    assert.match(alias[0]!.message, /@\/components\/Button/);
  });

  it('detects case-sensitivity problems that only fail on Linux', async () => {
    const report = await scanFixture('broken-ts-imports');
    const [mismatch] = findingsFor(report.findings, 'imports/case-mismatch');
    assert.ok(mismatch);
    assert.equal(mismatch?.file, 'src/index.ts');
    assert.match(mismatch?.message, /src\/helpers\.ts/);
    assert.equal(mismatch?.confidence, 'confirmed');
  });

  it('detects circular dependencies', async () => {
    const report = await scanFixture('broken-ts-imports');
    const cycles = findingsFor(report.findings, 'imports/circular');
    assert.equal(cycles.length, 1);
    assert.match(
      cycles[0]!.evidence ?? '',
      /cycle-a\.ts → src\/cycle-b\.ts|cycle-a\.ts → cycle-b\.ts|cycle-a/,
    );
  });

  it('reports undeclared packages as high severity', async () => {
    const report = await scanFixture('broken-ts-imports');
    const [finding] = findingsFor(report.findings, 'imports/missing-package');
    assert.ok(finding);
    assert.equal(finding?.severity, 'high');
    assert.match(finding?.message ?? '', /left-pad/);
  });

  it('finds files that nothing imports', async () => {
    const report = await scanFixture('broken-ts-imports');
    const unused = findingsFor(report.findings, 'quality/unused-file');
    assert.deepEqual(
      unused.map((finding) => finding.file),
      ['src/orphan.ts'],
    );
  });

  it('fails the imports check', async () => {
    const report = await scanFixture('broken-ts-imports');
    assert.equal(report.checks.find((check) => check.id === 'imports')?.status, 'fail');
    assert.equal(exitCodeForSummary(report.summary, 'high', report.checks), 1);
    assert.equal(exitCodeForSummary(report.summary, 'none', report.checks), 0);
  });
});

describe('invalid package configuration', () => {
  it('reports a critical finding and keeps scanning', async () => {
    const report = await scanFixture('invalid-package-json');
    const [finding] = findingsFor(report.findings, 'project/invalid-package-json');
    assert.ok(finding);
    assert.equal(finding?.severity, 'critical');
    assert.equal(finding?.file, 'package.json');
    assert.equal(finding?.confidence, 'confirmed');
    assert.match(finding?.message ?? '', /not valid JSON/);
    assert.ok((finding?.line ?? 0) > 0);
    assert.equal(report.checks.find((check) => check.id === 'dependencies')?.status, 'skip');
    assert.equal(report.summary.status, 'fail');
  });
});

describe('dependency problems', () => {
  it('flags invalid ranges and missing installations', async () => {
    const report = await scanFixture('missing-deps');
    const invalid = findingsFor(report.findings, 'deps/invalid-range');
    assert.equal(invalid.length, 1);
    assert.match(invalid[0]!.message, /lodash/);
    assert.equal(invalid[0]!.severity, 'medium');

    const notInstalled = findingsFor(report.findings, 'structure/missing-node-modules');
    assert.equal(notInstalled.length, 1);
    assert.match(notInstalled[0]!.message, /2 dependencies/);
  });

  it('does not claim vulnerabilities when the audit cannot run', async () => {
    const report = await scanFixture('missing-deps', { audit: true });
    const dependencies = report.checks.find((check) => check.id === 'dependencies');
    assert.ok(dependencies);
    assert.equal(findingsFor(report.findings, 'deps/vulnerability').length, 0);
    const unavailable = findingsFor(report.findings, 'deps/audit-unavailable');
    assert.equal(unavailable.length, 1);
    assert.equal(unavailable[0]!.severity, 'info');
  });
});

describe('environment configuration', () => {
  it('finds missing, undocumented and unsafe variables without exposing values', async () => {
    const report = await scanFixture('missing-env');
    const missing = findingsFor(report.findings, 'env/missing-variable').map((f) => f.message);
    assert.ok(missing.some((message) => message.includes('API_KEY')));
    assert.ok(missing.some((message) => message.includes('VITE_UNDOCUMENTED_FLAG')));

    const undocumented = findingsFor(report.findings, 'env/undocumented-variable');
    assert.ok(undocumented.some((finding) => finding.message.includes('UNDOCUMENTED_FLAG')));

    const publicSecret = findingsFor(report.findings, 'env/secret-exposed-to-client');
    assert.equal(publicSecret.length, 1);
    assert.match(publicSecret[0]!.message, /NEXT_PUBLIC_STRIPE_SECRET_KEY/);

    const serialised = renderJsonReport(report);
    assert.equal(
      serialised.includes('not-a-real-password'),
      false,
      'env values must never appear in reports',
    );
    assert.equal(
      serialised.includes('postgres://'),
      false,
      'env values must never appear in reports',
    );
  });

  it('remarks that .env is not ignored by git', async () => {
    const report = await scanFixture('missing-env');
    const gitignore = findingsFor(report.findings, 'structure/missing-gitignore-entries');
    assert.ok(gitignore.some((finding) => finding.message.includes('.env')));
  });
});

describe('security analysis', () => {
  it('detects credential formats without printing them', async () => {
    const report = await scanFixture('security-issues');
    const rules = rulesOf(report.findings);
    for (const rule of [
      'security/aws-access-key',
      'security/github-token',
      'security/private-key',
      'security/generic-secret',
      'security/tls-verification-disabled',
      'security/dangerous-eval',
      'security/new-function',
      'security/weak-hash',
      'security/curl-pipe-shell',
      'security/dangerous-html',
      'security/insecure-http',
    ]) {
      assert.ok(rules.includes(rule), `expected ${rule}, got: ${rules.join(', ')}`);
    }
    assert.equal(report.checks.find((check) => check.id === 'security')?.status, 'fail');
  });

  it('distinguishes confirmed and heuristic findings by confidence', async () => {
    const report = await scanFixture('security-issues');
    const aws = findingsFor(report.findings, 'security/aws-access-key')[0];
    assert.equal(aws?.confidence, 'confirmed');
    const generic = findingsFor(report.findings, 'security/generic-secret')[0];
    assert.equal(generic?.confidence, 'heuristic');
  });

  it('detects shell injection only in child_process exec helpers', async () => {
    const report = await scanFixture('security-issues');
    const injection = findingsFor(report.findings, 'security/child-process-injection');
    assert.equal(injection.length, 1);
    assert.equal(injection[0]!.file, 'src/hash.js');
    assert.match(injection[0]!.message, /exec/);
    assert.doesNotMatch(injection[0]!.message, /\.exec\(/);
  });
});

describe('build validation', () => {
  it('does not run project scripts without explicit consent', async () => {
    const report = await scanFixture('build-failure');
    const build = report.checks.find((check) => check.id === 'build');
    assert.equal(build?.status, 'skip');
    assert.equal(report.execution.commands.length, 0);
    assert.equal(findingsFor(report.findings, 'build/failed').length, 0);
  });

  it('captures a failing build and explains it', async () => {
    const report = await scanFixture('build-failure', { build: true });
    const [failure] = findingsFor(report.findings, 'build/failed');
    assert.ok(failure);
    assert.equal(failure?.severity, 'critical');
    assert.match(failure?.message, /failed with exit code 1/);
    assert.match(failure?.message, /TypeScript reported type errors|exited with a non-zero status/);
    assert.ok((failure?.evidence ?? '').length > 0);
    const build = report.checks.find((check) => check.id === 'build');
    assert.equal(build?.status, 'fail');
    assert.match(build?.summary ?? '', /Build failed/);
    assert.equal(report.execution.commands.length, 1);
    assert.match(report.execution.commands[0]!.command, /npm run build/);
    assert.equal(exitCodeForSummary(report.summary, 'critical', report.checks), 1);
  });
});

describe('project scoring', () => {
  it('never claims a project is secure', async () => {
    const report = await scanFixture('valid-js-project');
    assert.match(report.disclaimer, /not proof that a project is secure/);
  });

  it('keeps reports portable by using relative paths', async () => {
    const report = await scanFixture('valid-js-project');
    const serialised = renderJsonReport(report);
    assert.equal(serialised.includes(report.project.root.includes(':') ? 'C:\\' : '/home/'), false);
    assert.match(report.project.root, /valid-js-project$/);
  });
});
