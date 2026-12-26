import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { main } from '../../src/cli/index.js';
import { captureIo, createTempProject, fixturePath } from '../helpers.js';
import type { ScanReport } from '../../src/types/project.js';

describe('CLI basics', () => {
  it('prints the version', async () => {
    const capture = captureIo();
    const code = await main(['--version'], capture.io);
    assert.equal(code, 0);
    assert.match(capture.stdout().trim(), /^\d+\.\d+\.\d+$/);
  });

  it('prints help for --help', async () => {
    const capture = captureIo();
    const code = await main(['--help'], capture.io);
    assert.equal(code, 0);
    assert.match(capture.stdout(), /Usage/);
    assert.match(capture.stdout(), /vibecheck scan \[path\]/);
    assert.match(capture.stdout(), /Exit codes/);
  });

  it('rejects unknown options with a suggestion and exit code 2', async () => {
    const capture = captureIo();
    const code = await main(['--formt', 'json'], capture.io);
    assert.equal(code, 2);
    assert.match(capture.stderr(), /Unknown option --formt/);
    assert.match(capture.stderr(), /--format/);
  });

  it('rejects a missing path with exit code 2', async () => {
    const capture = captureIo();
    const code = await main(['./definitely-not-a-real-directory'], capture.io);
    assert.equal(code, 2);
    assert.match(capture.stderr(), /Path does not exist/);
    assert.match(capture.stderr(), /hint:/);
  });

  it('lists rules', async () => {
    const capture = captureIo();
    const code = await main(['rules'], capture.io);
    assert.equal(code, 0);
    assert.match(capture.stdout(), /VIBECHECK RULES/);
    assert.match(capture.stdout(), /imports\/unresolved-relative/);
    assert.match(capture.stdout(), /IMPORTS/);
  });
});

describe('vibecheck scan (JSON)', () => {
  it('writes pure JSON to stdout and exits 0 for a clean project', async () => {
    const capture = captureIo();
    const code = await main(
      [
        fixturePath('valid-js-project'),
        '--format',
        'json',
        '--no-tools',
        '--no-audit',
        '--fail-on',
        'high',
      ],
      capture.io,
    );
    assert.equal(code, 0);
    const stdout = capture.stdout();
    assert.equal(stdout.includes('\u001B['), false, 'JSON output must not contain ANSI codes');
    const report = JSON.parse(stdout) as ScanReport;
    assert.equal(report.tool.name, 'vibecheck');
    assert.equal(report.summary.score, 100);
    assert.equal(
      report.findings.filter((finding) => !finding.suppressed && finding.severity !== 'info')
        .length,
      0,
    );
  });

  it('exits 1 when findings reach the fail-on threshold', async () => {
    const capture = captureIo();
    const code = await main(
      [fixturePath('broken-ts-imports'), '--format', 'json', '--no-tools', '--no-audit'],
      capture.io,
    );
    assert.equal(code, 1);
    const report = JSON.parse(capture.stdout()) as ScanReport;
    assert.ok(report.findings.some((finding) => finding.rule === 'imports/unresolved-relative'));
  });

  it('exits 0 with --fail-on none even when issues exist', async () => {
    const capture = captureIo();
    const code = await main(
      [
        fixturePath('broken-ts-imports'),
        '--format',
        'json',
        '--no-tools',
        '--no-audit',
        '--fail-on',
        'none',
      ],
      capture.io,
    );
    assert.equal(code, 0);
  });

  it('honours --checks and --skip', async () => {
    const capture = captureIo();
    await main(
      [
        fixturePath('broken-ts-imports'),
        '--format',
        'json',
        '--no-tools',
        '--no-audit',
        '--skip',
        'imports,quality',
        '--fail-on',
        'none',
      ],
      capture.io,
    );
    const report = JSON.parse(capture.stdout()) as ScanReport;
    const skipped = report.checks
      .filter((check) => check.status === 'skip')
      .map((check) => check.id);
    assert.ok(skipped.includes('imports'));
    assert.ok(skipped.includes('quality'));
    assert.equal(
      report.checks.find((check) => check.id === 'imports')?.skippedReason,
      'Skipped with --skip.',
    );
  });

  it('keeps stdout clean for file-based formats', async () => {
    const project = await createTempProject({ 'index.js': 'export const ok = true;\n' });
    const output = path.join(project.root, 'custom-report.json');
    try {
      const capture = captureIo();
      const code = await main(
        [
          fixturePath('valid-js-project'),
          '--format',
          'json',
          '--output',
          output,
          '--no-tools',
          '--no-audit',
        ],
        capture.io,
      );
      assert.equal(code, 0);
      const written = JSON.parse(await readFile(output, 'utf8')) as ScanReport;
      assert.equal(written.tool.name, 'vibecheck');
      assert.equal(capture.stdout().includes('"schemaVersion"'), false);
    } finally {
      await project.cleanup();
    }
  });
});

describe('vibecheck scan (terminal + HTML)', () => {
  it('renders the terminal report and writes an HTML file', async () => {
    const project = await createTempProject({});
    const output = path.join(project.root, 'vibecheck-report.html');
    try {
      const capture = captureIo();
      const code = await main(
        [
          fixturePath('broken-ts-imports'),
          '--format',
          'html',
          '--output',
          output,
          '--no-tools',
          '--no-audit',
        ],
        capture.io,
      );
      assert.equal(code, 1);
      const html = await readFile(output, 'utf8');
      assert.match(html, /<!doctype html>/);
      assert.match(html, /src\/index\.ts/);
      assert.match(capture.stdout(), /Report generated/);
      assert.match(capture.stdout(), /vibecheck-report\.html/);
    } finally {
      await project.cleanup();
    }
  });

  it('renders a human readable terminal report by default', async () => {
    const capture = captureIo();
    const code = await main(
      [fixturePath('valid-js-project'), '--no-tools', '--no-audit'],
      capture.io,
    );
    assert.equal(code, 0);
    assert.match(capture.stdout(), /VIBECHECK/);
    assert.match(capture.stdout(), /Quality score {2}100\/100/);
    assert.match(capture.stdout(), /\[PASS\] Imports/);
  });
});

describe('vibecheck init', () => {
  it('creates the workflow and config file without overwriting', async () => {
    const project = await createTempProject({
      'package.json': JSON.stringify({ name: 'init-fixture', version: '1.0.0' }),
      'index.js': 'export const a = 1;\n',
    });
    try {
      const first = captureIo();
      const code = await main(['init'], { ...first.io, cwd: project.root });
      assert.equal(code, 0);
      assert.match(first.stdout(), /created/);
      const workflow = await readFile(
        path.join(project.root, '.github/workflows/vibecheck.yml'),
        'utf8',
      );
      assert.match(workflow, /name: VibeCheck/);
      const config = JSON.parse(
        await readFile(path.join(project.root, 'vibecheck.config.json'), 'utf8'),
      ) as {
        failOn: string;
      };
      assert.equal(config.failOn, 'high');

      const second = captureIo();
      await main(['init'], { ...second.io, cwd: project.root });
      assert.match(second.stdout(), /exists/);
      assert.match(second.stdout(), /--force/);

      const third = captureIo();
      await main(['init', '--force'], { ...third.io, cwd: project.root });
      assert.match(third.stdout(), /created/);
    } finally {
      await project.cleanup();
    }
  });
});

describe('vibecheck doctor', () => {
  it('diagnoses a healthy project', async () => {
    const capture = captureIo();
    const code = await main(['doctor', fixturePath('valid-js-project')], capture.io);
    assert.equal(code, 0);
    const output = capture.stdout();
    assert.match(output, /VIBECHECK DOCTOR/);
    assert.match(output, /Node\.js/);
    assert.match(output, /External commands/);
    assert.match(output, /\[PASS\]/);
  });

  it('fails for an invalid project configuration', async () => {
    const capture = captureIo();
    const code = await main(['doctor', fixturePath('invalid-package-json')], capture.io);
    assert.equal(code, 1);
    assert.match(capture.stdout(), /\[FAIL\] package\.json/);
  });
});

describe('configuration file handling', () => {
  it('applies ignore rules and disabled checks from config', async () => {
    const project = await createTempProject({
      'package.json': JSON.stringify({ name: 'configured', version: '1.0.0', private: true }),
      'src/index.js': "import { missing } from './missing.js';\nexport const value = missing;\n",
      'vibecheck.config.json': JSON.stringify({
        failOn: 'none',
        ignoreRules: ['imports/unresolved-relative'],
        checks: { security: false },
        report: { formats: ['json'] },
      }),
    });
    try {
      const capture = captureIo();
      const code = await main(['scan', '.'], { ...capture.io, cwd: project.root });
      assert.equal(code, 0);
      const report = JSON.parse(capture.stdout()) as ScanReport;
      const unresolved = report.findings.filter(
        (finding) => finding.rule === 'imports/unresolved-relative',
      );
      assert.ok(unresolved.length > 0);
      assert.ok(unresolved.every((finding) => finding.suppressed === true));
      assert.equal(report.summary.suppressedFindings > 0, true);
      assert.equal(report.checks.find((check) => check.id === 'security')?.status, 'skip');
    } finally {
      await project.cleanup();
    }
  });

  it('reports an invalid config with exit code 2', async () => {
    const project = await createTempProject({
      'package.json': JSON.stringify({ name: 'broken-config', version: '1.0.0' }),
      'vibecheck.config.json': '{ "failOn": "high", } }',
      'index.js': 'export const a = 1;\n',
    });
    try {
      const capture = captureIo();
      const code = await main(['scan', '.'], { ...capture.io, cwd: project.root });
      assert.equal(code, 2);
      assert.match(capture.stderr(), /config error/);
      assert.match(capture.stderr(), /not valid JSON/);
    } finally {
      await project.cleanup();
    }
  });

  it('writes HTML into the configured output directory', async () => {
    const project = await createTempProject({
      'package.json': JSON.stringify({ name: 'report-dir', version: '1.0.0' }),
      'index.js': 'export const a = 1;\n',
      'vibecheck.config.json': JSON.stringify({
        report: { formats: ['html'], outputDir: 'artifacts' },
      }),
    });
    try {
      const capture = captureIo();
      const code = await main(['scan', '.'], { ...capture.io, cwd: project.root });
      assert.equal(code, 0);
      const generated = path.join(project.root, 'artifacts', 'vibecheck-report.html');
      const info = await stat(generated);
      assert.ok(info.size > 1000);
    } finally {
      await project.cleanup();
    }
  });
});
