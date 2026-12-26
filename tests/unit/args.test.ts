import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { helpText, parseArgs } from '../../src/cli/args.js';

describe('parseArgs', () => {
  it('defaults to the scan command with the current directory', () => {
    const parsed = parseArgs([]);
    assert.equal(parsed.command, 'scan');
    assert.equal(parsed.target, undefined);
    assert.deepEqual(parsed.errors, []);
  });

  it('treats a bare path as the scan target (vibecheck .)', () => {
    const parsed = parseArgs(['.']);
    assert.equal(parsed.command, 'scan');
    assert.equal(parsed.target, '.');
  });

  it('accepts an explicit scan command and target', () => {
    const parsed = parseArgs(['scan', './app', '--format', 'json']);
    assert.equal(parsed.command, 'scan');
    assert.equal(parsed.target, './app');
    assert.equal(parsed.overrides.format, 'json');
  });

  it('supports --flag=value syntax', () => {
    const parsed = parseArgs(['--format=html', '--fail-on=medium']);
    assert.equal(parsed.overrides.format, 'html');
    assert.equal(parsed.overrides.failOn, 'medium');
  });

  it('parses boolean flags', () => {
    const parsed = parseArgs(['--ci', '--build', '--no-tools', '--no-audit', '--quiet', '--color']);
    assert.equal(parsed.overrides.ci, true);
    assert.equal(parsed.overrides.build, true);
    assert.equal(parsed.overrides.tools, false);
    assert.equal(parsed.overrides.audit, false);
    assert.equal(parsed.overrides.quiet, true);
    assert.equal(parsed.overrides.color, true);
  });

  it('parses short flags', () => {
    const parsed = parseArgs(['-f', 'json', '-q', '-o', 'out.json']);
    assert.equal(parsed.overrides.format, 'json');
    assert.equal(parsed.overrides.quiet, true);
    assert.equal(parsed.overrides.output, 'out.json');
  });

  it('parses comma separated and repeated lists', () => {
    const parsed = parseArgs([
      '--checks',
      'imports,security',
      '--ignore',
      'dist/**',
      '--ignore',
      'vendor',
    ]);
    assert.deepEqual(parsed.overrides.checks, ['imports', 'security']);
    assert.deepEqual(parsed.overrides.ignore, ['dist/**', 'vendor']);
  });

  it('converts seconds to milliseconds for timeouts', () => {
    const parsed = parseArgs(['--timeout', '45', '--build-timeout', '600']);
    assert.equal(parsed.overrides.commandTimeoutMs, 45_000);
    assert.equal(parsed.overrides.buildTimeoutMs, 600_000);
  });

  it('rejects an unknown format', () => {
    const parsed = parseArgs(['--format', 'xml']);
    assert.equal(parsed.errors.length, 1);
    assert.match(parsed.errors[0]!, /Unknown format/);
  });

  it('suggests a correction for misspelled flags', () => {
    const parsed = parseArgs(['--formt', 'json']);
    assert.equal(parsed.errors.length, 1);
    assert.match(parsed.errors[0]!, /--format/);
  });

  it('reports a missing flag value', () => {
    const parsed = parseArgs(['--format']);
    assert.equal(parsed.errors.length, 1);
    assert.match(parsed.errors[0]!, /Missing value/);
  });

  it('reports too many positionals', () => {
    const parsed = parseArgs(['.', './other']);
    assert.match(parsed.errors[0]!, /Too many paths/);
  });

  it('recognises commands and version/help flags', () => {
    assert.equal(parseArgs(['doctor']).command, 'doctor');
    assert.equal(parseArgs(['init', '.']).command, 'init');
    assert.equal(parseArgs(['--version']).version, true);
    assert.equal(parseArgs(['--help']).command, 'help');
    assert.equal(parseArgs(['-h']).help, true);
  });

  it('rejects negative timeouts', () => {
    const parsed = parseArgs(['--timeout', '-5']);
    assert.ok(parsed.errors.length > 0);
  });

  it('documents every public flag in the help text', () => {
    const text = helpText('9.9.9');
    for (const flag of [
      '--format',
      '--output',
      '--fail-on',
      '--ci',
      '--build',
      '--no-audit',
      '--config',
    ]) {
      assert.ok(text.includes(flag), `help should mention ${flag}`);
    }
    assert.ok(text.includes('Exit codes'));
  });
});
