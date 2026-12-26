/**
 * Text helpers: tolerant JSON parsing (JSONC), line/column lookups, secret
 * redaction and small string utilities shared by scanners and reporters.
 */

export interface ParseResult<T> {
  ok: boolean;
  value?: T;
  error?: {
    message: string;
    line?: number;
    column?: number;
    position?: number;
  };
}

/** Remove trailing commas outside of strings, e.g. `{"a": 1,}`. */
function stripTrailingCommas(input: string): string {
  let result = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === ',') {
      let lookahead = i + 1;
      while (lookahead < input.length && /\s/.test(input[lookahead]!)) lookahead += 1;
      const next = input[lookahead];
      if (next === '}' || next === ']') {
        // Skip the trailing comma.
        continue;
      }
    }
    result += char;
  }
  return result;
}

/** Strip `//` and block comments plus trailing commas, preserving strings. */
export function stripJsonComments(input: string): string {
  let result = '';
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    const next = input[i + 1];

    if (inLineComment) {
      if (char === '\n') {
        inLineComment = false;
        result += char;
      }
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      } else if (char === '\n') {
        result += char;
      }
      continue;
    }
    if (inString) {
      result += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }
    if (char === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    result += char;
  }

  return stripTrailingCommas(result);
}

export function getLineColumn(text: string, position: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(position, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: clamped - lineStart + 1 };
}

function extractPosition(message: string): number | undefined {
  const match = /position\s+(\d+)/i.exec(message);
  if (match?.[1]) return Number.parseInt(match[1], 10);
  const atMatch = /at\s+(\d+)/i.exec(message);
  if (atMatch?.[1]) return Number.parseInt(atMatch[1], 10);
  return undefined;
}

/**
 * Parse JSON that may contain comments and trailing commas (tsconfig style).
 * Supports a UTF-8 BOM and reports line/column for syntax errors.
 */
export function parseJsonTolerant<T = unknown>(text: string): ParseResult<T> {
  const cleanedInput = text.replace(/^\uFEFF/, '');
  if (cleanedInput.trim() === '') {
    return { ok: false, error: { message: 'File is empty' } };
  }
  try {
    return { ok: true, value: JSON.parse(cleanedInput) as T };
  } catch (strictError) {
    const stripped = stripJsonComments(cleanedInput);
    try {
      return { ok: true, value: JSON.parse(stripped) as T };
    } catch {
      const message = strictError instanceof Error ? strictError.message : String(strictError);
      const position = extractPosition(message);
      const location = position !== undefined ? getLineColumn(cleanedInput, position) : {};
      return {
        ok: false,
        error: {
          message: message.replace(/\s*\(line \d+ column \d+\)$/, ''),
          ...location,
          ...(position !== undefined ? { position } : {}),
        },
      };
    }
  }
}

/** Read a numeric JSON pointer-ish value from an unknown object safely. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Mask a secret entirely, keeping only a length hint. */
export function redactSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return '****';
  return `******** (${trimmed.length} chars, value hidden)`;
}

const PLACEHOLDER_HINTS = [
  'your_',
  'your-',
  'yourkey',
  'changeme',
  'change-me',
  'placeholder',
  'example',
  'xxxx',
  'todo',
  'dummy',
  'sample',
  'replace',
  'insert_',
  'add_your',
  '<',
  '${',
  '...',
  'secret_here',
  'api_key_here',
  'undefined',
  'null',
  'redacted',
  'fake',
  'test',
];

/** Heuristic: does this string look like a documentation placeholder? */
export function isPlaceholderValue(value: string): boolean {
  const lower = value.trim().toLowerCase();
  if (lower.length === 0) return true;
  if (/^[a-z_]+$/i.test(lower) && lower.length < 4) return true;
  if (/^(process\.env|import\.meta\.env|env\.)/.test(lower)) return true;
  if (lower.includes('process.env')) return true;
  if (/^x+$/.test(lower) || /^\*+$/.test(lower) || /^0+$/.test(lower)) return true;
  if (/^\d{1,8}$/.test(lower)) return true;
  return PLACEHOLDER_HINTS.some((hint) => lower.includes(hint));
}

/**
 * Shannon entropy in bits per character. Used to avoid flagging obvious
 * placeholder tokens as leaked secrets.
 */
export function shannonEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const char of value) {
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const probability = count / value.length;
    entropy -= probability * Math.log2(probability);
  }
  return entropy;
}

/** Escape a string for safe embedding in HTML text or attributes. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Count lines in text (a trailing newline does not add an extra line). */
export function countLines(text: string): number {
  if (text.length === 0) return 0;
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') lines += 1;
  }
  if (text.endsWith('\n')) lines -= 1;
  return lines;
}

/** Normalise whitespace so messages compare reliably. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Find the line number of a marker (TODO, FIXME, ...) in a source file while
 * ignoring occurrences inside simple string literals is *not* attempted here:
 * markers are reported as low-severity informatics only.
 */
export function findMarkerLines(
  text: string,
  pattern: RegExp,
  limit: number,
): Array<{ line: number; text: string }> {
  const results: Array<{ line: number; text: string }> = [];
  const globalPattern = new RegExp(
    pattern.source,
    pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
  );
  let match: RegExpExecArray | null;
  while ((match = globalPattern.exec(text)) !== null && results.length < limit) {
    let line = 1;
    for (let i = 0; i < match.index; i += 1) {
      if (text[i] === '\n') line += 1;
    }
    const lineStart = text.lastIndexOf('\n', match.index) + 1;
    const lineEnd = text.indexOf('\n', match.index);
    const snippet = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd).trim();
    results.push({ line, text: snippet.slice(0, 160) });
    if (globalPattern.lastIndex === match.index) globalPattern.lastIndex += 1;
  }
  return results;
}

/** Convert an absolute path to a project-relative path with forward slashes. */
export function relativePath(root: string, absolutePath: string): string {
  const normalisedRoot = root.replaceAll('\\', '/').replace(/\/+$/, '');
  const normalised = absolutePath.replaceAll('\\', '/');
  if (normalised === normalisedRoot) return '.';
  if (normalised.startsWith(`${normalisedRoot}/`)) {
    return normalised.slice(normalisedRoot.length + 1);
  }
  return normalised;
}
