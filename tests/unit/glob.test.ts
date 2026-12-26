import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compilePattern, createMatcher, matchesGlob } from '../../src/utils/glob.js';

describe('glob matcher', () => {
  it('matches directory names at any depth', () => {
    const match = createMatcher(['node_modules/']);
    assert.equal(match('node_modules', true), true);
    assert.equal(match('packages/ui/node_modules', true), true);
    assert.equal(match('src/index.ts'), false);
  });

  it('matches files inside ignored directories (gitignore semantics)', () => {
    const match = createMatcher(['dist/']);
    assert.equal(match('dist', true), true);
    assert.equal(match('dist/index.js'), true);
    assert.equal(match('src/dist.js'), false);
  });

  it('supports ** globs', () => {
    assert.equal(matchesGlob('src/generated/types.ts', ['src/generated/**']), true);
    assert.equal(matchesGlob('src/other/types.ts', ['src/generated/**']), false);
  });

  it('supports single-star and question mark globs', () => {
    assert.equal(matchesGlob('logo.png', ['*.png']), true);
    assert.equal(matchesGlob('src/logo.svg', ['*.svg']), true);
    assert.equal(matchesGlob('a/b/c.ts', ['?.ts']), true, 'basename patterns match at any depth');
    assert.equal(matchesGlob('a/b/long.ts', ['?.ts']), false);
  });

  it('supports brace expansion', () => {
    assert.equal(matchesGlob('main.test.ts', ['*.{test,spec}.ts']), true);
    assert.equal(matchesGlob('main.other.ts', ['*.{test,spec}.ts']), false);
  });

  it('honours negation with the last pattern winning', () => {
    const match = createMatcher(['vendor/', '!vendor/keep.ts']);
    assert.equal(match('vendor/lib.js'), true);
    assert.equal(match('vendor', true), true);
    assert.equal(match('vendor/keep.ts'), false);
  });

  it('normalises windows separators', () => {
    assert.equal(matchesGlob('src\\generated\\a.ts', ['src/generated/**']), true);
  });

  it('compiles a basename pattern without anchoring the whole path', () => {
    const compiled = compilePattern('*.log');
    assert.equal(compiled.basenamePattern, true);
    assert.equal(compiled.regex.test('debug.log'), true);
    assert.equal(compiled.regex.test('debug.log.txt'), false);
  });

  it('ignores empty patterns', () => {
    const match = createMatcher(['', '   ']);
    assert.equal(match('anything'), false);
  });
});
