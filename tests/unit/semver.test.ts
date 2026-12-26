import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareVersions,
  looksLikeValidRange,
  minimumVersionOf,
  parseVersion,
  satisfiesRange,
} from '../../src/utils/semver.js';

describe('parseVersion', () => {
  it('parses versions with prefixes, prereleases and build metadata', () => {
    assert.deepEqual(parseVersion('v1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [] });
    assert.deepEqual(parseVersion('1.2.3-beta.1+build.5'), {
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: ['beta', '1'],
    });
  });

  it('rejects partial and nonsensical versions', () => {
    for (const value of ['1.2', 'latest', '1.2.3.4', '']) {
      assert.equal(parseVersion(value), null, `${value} should not parse`);
    }
  });
});

describe('compareVersions', () => {
  it('orders releases', () => {
    assert.equal(compareVersions('1.2.3', '1.2.4'), -1);
    assert.equal(compareVersions('2.0.0', '1.9.9'), 1);
    assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
  });

  it('orders prereleases before releases', () => {
    assert.equal(compareVersions('1.0.0-beta.2', '1.0.0'), -1);
    assert.equal(compareVersions('1.0.0-alpha', '1.0.0-beta'), -1);
  });
});

describe('looksLikeValidRange', () => {
  it('accepts common ranges', () => {
    for (const range of [
      '^18.2.0',
      '~1.2.3',
      '>=18 <21',
      '1.x',
      '*',
      'latest',
      'workspace:*',
      'file:../lib',
      'npm:other@^1.0.0',
      '1.2.3 - 2.0.0',
    ]) {
      assert.equal(looksLikeValidRange(range), true, `${range} should be valid`);
    }
  });

  it('rejects typos that break installs', () => {
    for (const range of ['', 'not-a-valid-range', '1.2.3.4', '^', '>=abc']) {
      assert.equal(looksLikeValidRange(range), false, `${range} should be invalid`);
    }
  });
});

describe('satisfiesRange', () => {
  it('handles caret ranges', () => {
    assert.equal(satisfiesRange('18.18.0', '^18.18.0'), true);
    assert.equal(satisfiesRange('19.0.0', '^18.18.0'), false);
    assert.equal(satisfiesRange('18.17.0', '^18.18.0'), false);
  });

  it('handles tilde ranges', () => {
    assert.equal(satisfiesRange('1.2.9', '~1.2.3'), true);
    assert.equal(satisfiesRange('1.3.0', '~1.2.3'), false);
  });

  it('handles comparators and alternations', () => {
    assert.equal(satisfiesRange('20.5.0', '>=18'), true);
    assert.equal(satisfiesRange('16.0.0', '>=18'), false);
    assert.equal(satisfiesRange('16.0.0', '^18 || ^20'), false);
    assert.equal(satisfiesRange('20.1.0', '^18 || ^20'), true);
  });

  it('treats wildcard and dist-tags as satisfied', () => {
    assert.equal(satisfiesRange('0.0.1', '*'), true);
    assert.equal(satisfiesRange('0.0.1', 'latest'), true);
  });
});

describe('minimumVersionOf', () => {
  it('extracts the floor of a range', () => {
    assert.equal(minimumVersionOf('^18.2.0'), '18.2.0');
    assert.equal(minimumVersionOf('>=21'), '21.0.0');
    assert.equal(minimumVersionOf('latest'), null);
  });
});
