import { extensionOf } from '../../core/fileIndex.js';
import {
  extractScriptBlocks,
  LineIndex,
  maskOutsideScripts,
  tokenize,
  type Token,
} from './tokenizer.js';

export type ImportKind = 'static' | 'dynamic' | 'require' | 'export' | 'type-only';

export interface ImportRecord {
  specifier: string;
  line: number;
  column: number;
  kind: ImportKind;
  /** True for `import type` / `export type` (erased at runtime). */
  typeOnly: boolean;
}

const MAX_STATEMENT_TOKENS = 500;

function isPunct(token: Token | undefined, value: string): boolean {
  return token?.type === 'punct' && token.value === value;
}

function isWord(token: Token | undefined, value: string): boolean {
  return token?.type === 'word' && token.value === value;
}

/** A string token is static when it contains no template interpolation. */
function staticString(token: Token | undefined): string | null {
  if (token?.type !== 'string') return null;
  if (token.value.includes('${')) return null;
  return token.value;
}

/**
 * Find the module specifier of an `import ... from '...'` style statement.
 * Returns the index of the string token, or null.
 */
function findFromSpecifier(tokens: Token[], start: number): number | null {
  let depth = 0;
  const limit = Math.min(tokens.length, start + MAX_STATEMENT_TOKENS);
  for (let i = start; i < limit; i += 1) {
    const token = tokens[i]!;
    if (isPunct(token, '{')) depth += 1;
    else if (isPunct(token, '}')) depth -= 1;
    else if (isPunct(token, ';') && depth <= 0) return null;
    else if (isWord(token, 'from') && depth <= 0) {
      // `from` must be immediately followed by a string literal.
      if (tokens[i + 1]?.type === 'string') return i + 1;
      return null;
    } else if (isWord(token, 'import') || isWord(token, 'export')) {
      // A new statement started: the current one had no `from`.
      return null;
    } else if (isPunct(token, '(') && depth <= 0 && i > start + 1) {
      // Call expression, e.g. `import(foo)`: no static specifier.
      return null;
    }
  }
  return null;
}

/** Extract import/require/export-from specifiers from a source file. */
export function extractImports(code: string): ImportRecord[] {
  const tokens = tokenize(code);
  const lineIndex = new LineIndex(code);
  const records: ImportRecord[] = [];

  const push = (
    token: Token,
    specifier: string,
    kind: ImportKind,
    typeOnly: boolean,
    anchor: Token,
  ) => {
    const { line, column } = lineIndex.locate(anchor.start);
    records.push({
      specifier,
      line,
      column,
      kind: typeOnly ? 'type-only' : kind,
      typeOnly,
    });
    void token;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type !== 'word') continue;
    const next = tokens[i + 1];

    if (token.value === 'import') {
      if (isPunct(next, '.')) continue; // import.meta
      if (isPunct(next, '(')) {
        const specifier = staticString(tokens[i + 2]);
        if (specifier !== null) push(tokens[i + 2]!, specifier, 'dynamic', false, token);
        continue;
      }
      if (next?.type === 'string' && !next.value.includes('${')) {
        // Side-effect import: `import './styles.css'`
        push(next, next.value, 'static', false, token);
        continue;
      }
      const typeOnly = isWord(next, 'type') && !isWord(tokens[i + 2], 'from');
      const stringIndex = findFromSpecifier(tokens, i + 1);
      if (stringIndex !== null) {
        const specifier = staticString(tokens[stringIndex]);
        if (specifier !== null) push(tokens[stringIndex]!, specifier, 'static', typeOnly, token);
        continue;
      }
      // TypeScript `import x = require('...')`
      for (let j = i + 1; j < Math.min(tokens.length, i + 20); j += 1) {
        if (isPunct(tokens[j], ';')) break;
        if (isWord(tokens[j], 'require') && isPunct(tokens[j + 1], '(')) {
          const specifier = staticString(tokens[j + 2]);
          if (specifier !== null) {
            push(tokens[j + 2]!, specifier, 'require', false, token);
            // Skip past the require call so the require token is not counted twice.
            i = j;
          }
          break;
        }
      }
      continue;
    }

    if (token.value === 'export') {
      const stringIndex = findFromSpecifier(tokens, i + 1);
      if (stringIndex !== null) {
        const specifier = staticString(tokens[stringIndex]);
        const typeOnly = isWord(next, 'type');
        if (specifier !== null) push(tokens[stringIndex]!, specifier, 'export', typeOnly, token);
      }
      continue;
    }

    if (token.value === 'require') {
      // Ignore `require.resolve`, `foo.require` and `import.meta.require`.
      const previous = tokens[i - 1];
      if (isPunct(previous, '.') || isPunct(previous, '?')) continue;
      if (!isPunct(next, '(')) continue;
      const specifier = staticString(tokens[i + 2]);
      if (specifier !== null) push(tokens[i + 2]!, specifier, 'require', false, token);
      continue;
    }
  }

  return records;
}

/** Extract imports from a file, handling Vue/Svelte/Astro script blocks. */
export function extractImportsFromSource(code: string, relativePath: string): ImportRecord[] {
  const extension = extensionOf(relativePath);
  if (extension === '.vue' || extension === '.svelte' || extension === '.astro') {
    const blocks = extractScriptBlocks(code);
    if (blocks.length === 0) return [];
    const masked = maskOutsideScripts(code, blocks);
    return extractImports(masked);
  }
  return extractImports(code);
}
