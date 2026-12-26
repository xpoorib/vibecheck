import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../src/slugify.js';

test('lowercases and hyphenates words', () => {
  assert.equal(slugify('Hello World'), 'hello-world');
});

test('removes punctuation and accents', () => {
  assert.equal(slugify('Café déjà vu!'), 'cafe-deja-vu');
});

test('collapses repeated separators', () => {
  assert.equal(slugify('  a __ b -- c  '), 'a-b-c');
});

test('returns an empty string for punctuation only', () => {
  assert.equal(slugify('!!!'), '');
});
