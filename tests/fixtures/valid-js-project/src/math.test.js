import assert from 'node:assert/strict';
import test from 'node:test';
import { add, multiply } from './math.js';

test('adds numbers', () => {
  assert.equal(add(1, 2), 3);
});

test('multiplies numbers', () => {
  assert.equal(multiply(3, 4), 12);
});
