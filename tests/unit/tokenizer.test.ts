import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractScriptBlocks,
  maskOutsideScripts,
  tokenize,
} from '../../src/scanners/imports/tokenizer.js';
import { extractImports, extractImportsFromSource } from '../../src/scanners/imports/extract.js';
import { extractEnvReferences } from '../../src/scanners/environment/references.js';

describe('tokenizer', () => {
  it('skips comments and keeps string values', () => {
    const tokens = tokenize("// import x from 'nope'\nconst a = 'b';\n/* import y from 'nope2' */");
    assert.deepEqual(
      tokens.filter((token) => token.type === 'string').map((token) => token.value),
      ['b'],
    );
  });

  it('handles template literals with escapes', () => {
    const tokens = tokenize('const x = `a ${b} \\` c`;');
    const strings = tokens.filter((token) => token.type === 'string');
    assert.equal(strings.length, 1);
    assert.match(strings[0]!.value, /a \$\{b\}/);
  });

  it('does not treat division as a regex', () => {
    const tokens = tokenize('const half = total / 2; // comment');
    assert.ok(tokens.some((token) => token.type === 'punct' && token.value === '/'));
  });

  it('recognises regex literals containing quotes', () => {
    const tokens = tokenize('const re = /[\'"]/g; const value = 1;');
    assert.ok(tokens.some((token) => token.type === 'word' && token.value === 'value'));
  });

  it('tokenizes three-character operators', () => {
    const tokens = tokenize('a === b !== c');
    assert.deepEqual(
      tokens.filter((token) => token.type === 'punct').map((token) => token.value),
      ['===', '!=='],
    );
  });
});

describe('import extraction', () => {
  it('extracts static, side-effect, type-only and namespace imports', () => {
    const code = [
      "import React, { useState } from 'react';",
      "import './styles.css';",
      "import type { Shape } from './types';",
      "import * as path from 'node:path';",
    ].join('\n');
    const records = extractImports(code);
    assert.deepEqual(
      records.map((record) => record.specifier),
      ['react', './styles.css', './types', 'node:path'],
    );
    assert.equal(records[2]!.kind, 'type-only');
    assert.equal(records[0]!.line, 1);
  });

  it('extracts multi-line imports', () => {
    const code = "import {\n  a,\n  b,\n} from './multi';\n";
    const records = extractImports(code);
    assert.deepEqual(
      records.map((record) => record.specifier),
      ['./multi'],
    );
  });

  it('extracts dynamic imports, require calls and re-exports', () => {
    const code = [
      "const lazy = import('./lazy');",
      "const legacy = require('legacy-package');",
      "export { thing } from './thing';",
      "export * from './all';",
      'const meta = import.meta.url;',
      "require.resolve('ignored-resolution');",
    ].join('\n');
    const records = extractImports(code);
    assert.deepEqual(
      records.map((record) => record.specifier),
      ['./lazy', 'legacy-package', './thing', './all'],
    );
  });

  it('ignores imports inside comments and strings', () => {
    const code = [
      "// import fake from './commented';",
      'const text = "import fake from \'./string\'";',
      "const real = require('./real');",
    ].join('\n');
    const records = extractImports(code);
    assert.deepEqual(
      records.map((record) => record.specifier),
      ['./real'],
    );
  });

  it('handles TypeScript import equals require', () => {
    const records = extractImports("import legacy = require('./legacy');");
    assert.deepEqual(
      records.map((record) => record.specifier),
      ['./legacy'],
    );
  });

  it('skips dynamic specifiers built from expressions', () => {
    const records = extractImports('const name = `./${page}`; import(name); import(`./${page}`);');
    assert.deepEqual(records, []);
  });

  it('extracts imports from Vue script blocks with original line numbers', () => {
    const sfc = [
      '<template>',
      '  <div>{{ msg }}</div>',
      '</template>',
      '',
      '<script setup lang="ts">',
      "import { ref } from 'vue';",
      "import { helper } from './helper';",
      'const msg = ref(helper());',
      '</script>',
    ].join('\n');
    const records = extractImportsFromSource(sfc, 'src/App.vue');
    assert.deepEqual(
      records.map((record) => record.specifier),
      ['vue', './helper'],
    );
    assert.deepEqual(
      records.map((record) => record.line),
      [6, 7],
    );
  });

  it('masks markup but preserves line count', () => {
    const sfc = '<template>\n<div />\n</template>\n<script>const a = 1;</script>';
    const blocks = extractScriptBlocks(sfc);
    const masked = maskOutsideScripts(sfc, blocks);
    assert.equal(masked.split('\n').length, sfc.split('\n').length);
    assert.match(masked, /const a = 1/);
    assert.equal(masked.includes('<template>'), false);
  });
});

describe('environment reference extraction', () => {
  it('finds process.env forms and destructuring', () => {
    const code = [
      'const a = process.env.DATABASE_URL;',
      "const b = process.env['API_KEY'];",
      'const { STRIPE_SECRET, PORT } = process.env;',
      'const c = process.env?.OPTIONAL_FLAG;',
    ].join('\n');
    const names = extractEnvReferences(code, 'src/config.ts').map((reference) => reference.name);
    assert.deepEqual(names.sort(), [
      'API_KEY',
      'DATABASE_URL',
      'OPTIONAL_FLAG',
      'PORT',
      'STRIPE_SECRET',
    ]);
  });

  it('finds import.meta.env and Deno.env.get', () => {
    const code = "const a = import.meta.env.VITE_API_URL;\nconst b = Deno.env.get('TOKEN');";
    const names = extractEnvReferences(code, 'src/env.ts').map((reference) => reference.name);
    assert.deepEqual(names.sort(), ['TOKEN', 'VITE_API_URL']);
  });

  it('ignores mentions in comments and strings', () => {
    const code = "// process.env.COMMENT_ONLY\nconst text = 'process.env.STRING_ONLY';";
    assert.deepEqual(extractEnvReferences(code, 'a.ts'), []);
  });

  it('reports the line number of the first access', () => {
    const code = 'const a = 1;\n\nconst b = process.env.MISSING;';
    const [reference] = extractEnvReferences(code, 'a.ts');
    assert.equal(reference?.line, 3);
  });
});
