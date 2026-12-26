import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  escapeHtml,
  getLineColumn,
  isPlaceholderValue,
  parseJsonTolerant,
  redactSecret,
  shannonEntropy,
  stripJsonComments,
} from '../../src/utils/text.js';
import { extractComments, findInComments } from '../../src/utils/comments.js';

describe('parseJsonTolerant', () => {
  it('parses plain JSON', () => {
    const result = parseJsonTolerant<{ a: number }>('{"a": 1}');
    assert.equal(result.ok, true);
    assert.equal(result.value?.a, 1);
  });

  it('parses JSONC with comments and trailing commas (tsconfig style)', () => {
    const raw = `{
      // compiler options
      "compilerOptions": {
        "strict": true, /* important */
      },
    }`;
    const result = parseJsonTolerant<{ compilerOptions: { strict: boolean } }>(raw);
    assert.equal(result.ok, true);
    assert.equal(result.value?.compilerOptions.strict, true);
  });

  it('keeps comment-like sequences inside strings', () => {
    const result = parseJsonTolerant<{ url: string }>('{"url": "https://example.com//path"}');
    assert.equal(result.ok, true);
    assert.equal(result.value?.url, 'https://example.com//path');
  });

  it('reports a line and column for broken JSON', () => {
    const result = parseJsonTolerant('{\n  "name": "x"\n  "version": "1.0.0"\n}');
    assert.equal(result.ok, false);
    assert.ok(result.error?.message);
    assert.equal(typeof result.error?.line, 'number');
    assert.equal(result.error?.line, 3);
  });

  it('rejects empty files', () => {
    const result = parseJsonTolerant('   ');
    assert.equal(result.ok, false);
    assert.match(result.error?.message ?? '', /empty/i);
  });

  it('strips a BOM', () => {
    const result = parseJsonTolerant<{ a: boolean }>('\uFEFF{"a":true}');
    assert.equal(result.ok, true);
    assert.equal(result.value?.a, true);
  });

  it('stripJsonComments leaves strings intact', () => {
    const input = '{"a": "// not a comment", "b": 2,}';
    const stripped = stripJsonComments(input);
    assert.match(stripped, /\/\/ not a comment/);
    assert.doesNotThrow(() => JSON.parse(stripped));
  });
});

describe('text helpers', () => {
  it('computes line and column from an offset', () => {
    const text = 'one\ntwo\nthree';
    assert.deepEqual(getLineColumn(text, 0), { line: 1, column: 1 });
    assert.deepEqual(getLineColumn(text, 4), { line: 2, column: 1 });
    assert.deepEqual(getLineColumn(text, 9), { line: 3, column: 2 });
  });

  it('detects placeholder values', () => {
    for (const value of [
      'your_api_key_here',
      'changeme',
      '<token>',
      '${TOKEN}',
      'xxxxxxxx',
      'example-key',
      '123',
    ]) {
      assert.equal(isPlaceholderValue(value), true, `${value} should be a placeholder`);
    }
    for (const value of [
      ['k9Fj', '2LmQ8xZr4TvB7yNc1WsD'].join(''),
      ['sk_', 'live_9f8a7b6c5d4e3f2a1b0c'].join(''),
    ]) {
      assert.equal(isPlaceholderValue(value), false, `${value} should look real`);
    }
  });

  it('never reveals a secret value when redacting', () => {
    const redacted = redactSecret('super-secret-value');
    assert.equal(redacted.includes('super'), false);
    assert.match(redacted, /hidden/);
  });

  it('computes a useful entropy score', () => {
    assert.equal(shannonEntropy('aaaaaaaa'), 0);
    assert.ok(shannonEntropy('a8Fj2LmQ9xZ') > 3);
  });

  it('escapes HTML for report embedding', () => {
    const escaped = escapeHtml('<img src=x onerror="alert(\'x\')">');
    assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;');
  });
});

describe('comment extraction', () => {
  it('finds comments but not strings or regex literals', () => {
    const code = [
      "const url = 'https://example.com';",
      '// TODO: real comment',
      'const pattern = /\\/\\/ not a comment/g;',
      '/* FIXME block comment */',
    ].join('\n');
    const comments = extractComments(code);
    const joined = comments.map((comment) => comment.text).join('\n');
    assert.match(joined, /TODO: real comment/);
    assert.match(joined, /FIXME block comment/);
    assert.equal(joined.includes('https://example.com'), false);
  });

  it('returns line numbers for matches inside comments', () => {
    const code = ['const a = 1;', '// TODO: improve this', 'const b = 2;'].join('\n');
    const matches = findInComments(code, /TODO/);
    assert.equal(matches.length, 1);
    assert.equal(matches[0]!.line, 2);
  });
});
