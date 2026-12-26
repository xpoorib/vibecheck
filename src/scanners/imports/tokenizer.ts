/**
 * A deliberately small JavaScript/TypeScript tokenizer.
 *
 * VibeCheck only needs import specifiers, so this tokenizer ignores semantics
 * and focuses on correctly skipping comments, strings, template literals and
 * regular expressions. That is enough to avoid the classic "regex over source
 * code" false positives (imports inside comments or string literals).
 */

export type TokenType = 'word' | 'string' | 'punct';

export interface Token {
  type: TokenType;
  value: string;
  start: number;
  end: number;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'case',
  'delete',
  'void',
  'throw',
  'yield',
  'await',
  'new',
  'else',
  'do',
]);

const REGEX_PRECEDING_PUNCT = new Set([
  '(',
  ',',
  '=',
  ':',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  '}',
  ';',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '~',
  '^',
]);

function isIdentifierStart(char: string): boolean {
  return /[A-Za-z_$]/.test(char) || char.charCodeAt(0) > 0x7f;
}

function isIdentifierPart(char: string): boolean {
  return /[A-Za-z0-9_$]/.test(char) || char.charCodeAt(0) > 0x7f;
}

function canStartRegex(previous: Token | undefined): boolean {
  if (!previous) return true;
  if (previous.type === 'word') return REGEX_PRECEDING_KEYWORDS.has(previous.value);
  if (previous.type === 'punct') {
    if (previous.value === ')') return false;
    if (previous.value === ']') return false;
    return REGEX_PRECEDING_PUNCT.has(previous.value);
  }
  return false;
}

/** Tokenize source code. Never throws; malformed input yields partial tokens. */
export function tokenize(code: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;

  // Skip a shebang line.
  if (code.startsWith('#!')) {
    const newline = code.indexOf('\n');
    index = newline === -1 ? code.length : newline;
  }

  while (index < code.length) {
    const char = code[index]!;

    if (
      char === ' ' ||
      char === '\t' ||
      char === '\r' ||
      char === '\n' ||
      char === '\f' ||
      char === '\v'
    ) {
      index += 1;
      continue;
    }

    // Comments.
    if (char === '/' && code[index + 1] === '/') {
      const newline = code.indexOf('\n', index + 2);
      index = newline === -1 ? code.length : newline;
      continue;
    }
    if (char === '/' && code[index + 1] === '*') {
      const end = code.indexOf('*/', index + 2);
      index = end === -1 ? code.length : end + 2;
      continue;
    }

    // Strings.
    if (char === '"' || char === "'") {
      const quote = char;
      const start = index;
      index += 1;
      let value = '';
      while (index < code.length) {
        const current = code[index]!;
        if (current === '\\') {
          const next = code[index + 1];
          if (next !== undefined) {
            value += unescapeSimple(next);
            index += 2;
            continue;
          }
          index += 1;
          continue;
        }
        if (current === quote) {
          index += 1;
          break;
        }
        if (current === '\n') {
          // Unterminated string: stop at end of line to limit damage.
          break;
        }
        value += current;
        index += 1;
      }
      tokens.push({ type: 'string', value, start, end: index });
      continue;
    }

    // Template literals: keep the raw text, including `${...}` expressions.
    if (char === '`') {
      const start = index;
      index += 1;
      let value = '';
      while (index < code.length) {
        const current = code[index]!;
        if (current === '\\') {
          value += code[index + 1] ?? '';
          index += 2;
          continue;
        }
        if (current === '`') {
          index += 1;
          break;
        }
        value += current;
        index += 1;
      }
      tokens.push({ type: 'string', value, start, end: index });
      continue;
    }

    // Regular expressions (only when syntactically plausible).
    if (char === '/' && canStartRegex(tokens[tokens.length - 1])) {
      const start = index;
      index += 1;
      let inClass = false;
      let closed = false;
      while (index < code.length) {
        const current = code[index]!;
        if (current === '\\') {
          index += 2;
          continue;
        }
        if (current === '\n') break;
        if (current === '[') inClass = true;
        else if (current === ']') inClass = false;
        else if (current === '/' && !inClass) {
          index += 1;
          closed = true;
          break;
        }
        index += 1;
      }
      if (!closed) {
        // Not actually a regex: emit a punctuation token and continue.
        index = start + 1;
        tokens.push({ type: 'punct', value: '/', start, end: index });
        continue;
      }
      while (index < code.length && /[a-z]/i.test(code[index]!)) index += 1;
      tokens.push({ type: 'string', value: code.slice(start, index), start, end: index });
      continue;
    }

    if (isIdentifierStart(char)) {
      const start = index;
      index += 1;
      while (index < code.length && isIdentifierPart(code[index]!)) index += 1;
      tokens.push({ type: 'word', value: code.slice(start, index), start, end: index });
      continue;
    }

    if (char >= '0' && char <= '9') {
      const start = index;
      index += 1;
      while (index < code.length && /[0-9a-zA-Z_.]/.test(code[index]!)) index += 1;
      tokens.push({ type: 'word', value: code.slice(start, index), start, end: index });
      continue;
    }

    // Multi-character punctuation we care about.
    const three = code.slice(index, index + 3);
    if (['===', '!==', '...', '**=', '??=', '>>=', '<<=', '>>>', '&&=', '||='].includes(three)) {
      tokens.push({ type: 'punct', value: three, start: index, end: index + 3 });
      index += 3;
      continue;
    }
    const two = code.slice(index, index + 2);
    if (
      [
        '=>',
        '==',
        '!=',
        '>=',
        '<=',
        '&&',
        '||',
        '??',
        '?.',
        '**',
        '+=',
        '-=',
        '*=',
        '/=',
        '|=',
        '&=',
        '^=',
      ].includes(two)
    ) {
      tokens.push({ type: 'punct', value: two, start: index, end: index + 2 });
      index += 2;
      continue;
    }

    tokens.push({ type: 'punct', value: char, start: index, end: index + 1 });
    index += 1;
  }

  return tokens;
}

function unescapeSimple(char: string): string {
  switch (char) {
    case 'n':
      return '\n';
    case 't':
      return '\t';
    case 'r':
      return '\r';
    case '0':
      return '\0';
    default:
      return char;
  }
}

/** Precomputed line start offsets for fast offset → line/column conversion. */
export class LineIndex {
  private readonly lineStarts: number[];

  constructor(code: string) {
    const starts = [0];
    for (let i = 0; i < code.length; i += 1) {
      if (code[i] === '\n') starts.push(i + 1);
    }
    this.lineStarts = starts;
  }

  locate(offset: number): { line: number; column: number } {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (this.lineStarts[mid]! <= offset) low = mid;
      else high = mid - 1;
    }
    const lineStart = this.lineStarts[low]!;
    return { line: low + 1, column: offset - lineStart + 1 };
  }
}

export interface ScriptBlock {
  content: string;
  /** Offset of the block inside the original file. */
  offset: number;
}

/**
 * Extract `<script>` contents from single-file components (Vue, Svelte,
 * Astro). Line numbers are preserved by replacing everything outside the
 * script blocks with spaces/newlines.
 */
export function extractScriptBlocks(code: string): ScriptBlock[] {
  const blocks: ScriptBlock[] = [];
  const pattern = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    const content = match[1] ?? '';
    const offset = match.index + match[0].indexOf('>') + 1;
    blocks.push({ content, offset });
  }
  return blocks;
}

/** Replace markup with whitespace so tokenized offsets map back to the file. */
export function maskOutsideScripts(code: string, blocks: ScriptBlock[]): string {
  const characters = [...code];
  const keep = new Uint8Array(code.length);
  for (const block of blocks) {
    for (let i = 0; i < block.content.length; i += 1) {
      keep[block.offset + i] = 1;
    }
  }
  for (let i = 0; i < characters.length; i += 1) {
    if (keep[i] === 1) continue;
    if (characters[i] !== '\n') characters[i] = ' ';
  }
  return characters.join('');
}
