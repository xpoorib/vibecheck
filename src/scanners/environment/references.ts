import {
  LineIndex,
  tokenize,
  extractScriptBlocks,
  maskOutsideScripts,
} from '../imports/tokenizer.js';
import { extensionOf } from '../../core/fileIndex.js';

export interface EnvReference {
  name: string;
  file: string;
  line: number;
  /** `process.env`, `import.meta.env` or `Deno.env`. */
  source: string;
}

function isPunct(value: { type: string; value: string } | undefined, char: string): boolean {
  return value?.type === 'punct' && value.value === char;
}

function isWord(value: { type: string; value: string } | undefined, word: string): boolean {
  return value?.type === 'word' && value.value === word;
}

/**
 * Extract environment variable references from source code using the
 * tokenizer, so mentions inside comments or plain strings are ignored.
 *
 * Detects:
 * - `process.env.NAME` / `process.env['NAME']`
 * - `const { NAME } = process.env`
 * - `import.meta.env.NAME` / `import.meta.env['NAME']`
 * - `Deno.env.get('NAME')`
 */
export function extractEnvReferences(code: string, file: string): EnvReference[] {
  let source = code;
  const extension = extensionOf(file);
  if (extension === '.vue' || extension === '.svelte' || extension === '.astro') {
    const blocks = extractScriptBlocks(code);
    if (blocks.length === 0) return [];
    source = maskOutsideScripts(code, blocks);
  }
  const tokens = tokenize(source);
  const lineIndex = new LineIndex(source);
  const references: EnvReference[] = [];
  const seen = new Set<string>();

  const add = (name: string, index: number, envSource: string) => {
    if (name === '' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return;
    const { line } = lineIndex.locate(index);
    const key = `${name}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    references.push({ name, file, line, source: envSource });
  };

  const readAccess = (envTokenIndex: number, envSource: string) => {
    let cursor = envTokenIndex + 1;
    // Allow optional chaining: process.env?.NAME (tokenized as `?.`)
    if (isPunct(tokens[cursor], '?.')) cursor += 1;
    else if (isPunct(tokens[cursor], '?') && isPunct(tokens[cursor + 1], '.')) cursor += 2;
    else if (isPunct(tokens[cursor], '.')) cursor += 1;
    else if (isPunct(tokens[cursor], '[')) {
      const key = tokens[cursor + 1];
      if (key?.type === 'string' && !key.value.includes('${')) {
        add(key.value, key.start, envSource);
      }
      return;
    } else {
      return;
    }
    const nameToken = tokens[cursor];
    if (nameToken?.type === 'word') add(nameToken.value, nameToken.start, envSource);
    else if (isPunct(nameToken, '[')) {
      const key = tokens[cursor + 1];
      if (key?.type === 'string' && !key.value.includes('${')) add(key.value, key.start, envSource);
    }
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type !== 'word') continue;

    // process.env
    if (token.value === 'process' && isPunct(tokens[i + 1], '.') && isWord(tokens[i + 2], 'env')) {
      readAccess(i + 2, 'process.env');

      // Destructuring: const { A, B } = process.env
      if (isPunct(tokens[i - 1], '=') && isPunct(tokens[i - 2], '}')) {
        let depth = 0;
        for (let j = i - 2; j >= 0; j -= 1) {
          if (isPunct(tokens[j], '}')) depth += 1;
          else if (isPunct(tokens[j], '{')) {
            depth -= 1;
            if (depth === 0) {
              // Collect top-level identifiers inside the braces.
              let innerDepth = 0;
              for (let k = j + 1; k < i - 2; k += 1) {
                const inner = tokens[k]!;
                if (isPunct(inner, '{') || isPunct(inner, '[') || isPunct(inner, '('))
                  innerDepth += 1;
                else if (isPunct(inner, '}') || isPunct(inner, ']') || isPunct(inner, ')'))
                  innerDepth -= 1;
                else if (innerDepth === 0 && inner.type === 'word') {
                  // Skip renamed keys (`FOO: bar`) and defaults (`FOO = "x"`).
                  const next = tokens[k + 1];
                  if (isPunct(next, ':') || isPunct(next, '=')) continue;
                  add(inner.value, inner.start, 'process.env');
                }
              }
              break;
            }
          }
        }
      }
      continue;
    }

    // import.meta.env
    if (
      token.value === 'import' &&
      isPunct(tokens[i + 1], '.') &&
      isWord(tokens[i + 2], 'meta') &&
      isPunct(tokens[i + 3], '.') &&
      isWord(tokens[i + 4], 'env')
    ) {
      readAccess(i + 4, 'import.meta.env');
      continue;
    }

    // Deno.env.get('NAME')
    if (
      token.value === 'Deno' &&
      isPunct(tokens[i + 1], '.') &&
      isWord(tokens[i + 2], 'env') &&
      isPunct(tokens[i + 3], '.') &&
      isWord(tokens[i + 4], 'get') &&
      isPunct(tokens[i + 5], '(')
    ) {
      const key = tokens[i + 6];
      if (key?.type === 'string' && !key.value.includes('${'))
        add(key.value, key.start, 'Deno.env');
    }
  }

  return references;
}
