import { LineIndex, tokenize, type Token } from '../scanners/imports/tokenizer.js';

export interface CommentSegment {
  text: string;
  start: number;
}

/**
 * Extract only the comments from a source file.
 *
 * The tokenizer discards comments, so every gap between two tokens is a
 * candidate. Gaps are inspected for `//` and block comments, which makes marker
 * and suppression detection immune to matches inside string literals.
 */
export function extractComments(code: string, tokens: Token[] = tokenize(code)): CommentSegment[] {
  const segments: CommentSegment[] = [];
  let cursor = 0;

  const inspectGap = (gap: string, offset: number) => {
    let index = 0;
    while (index < gap.length) {
      const lineComment = gap.indexOf('//', index);
      const blockComment = gap.indexOf('/*', index);
      if (lineComment === -1 && blockComment === -1) return;
      const useLine = lineComment !== -1 && (blockComment === -1 || lineComment < blockComment);
      if (useLine) {
        const end = gap.indexOf('\n', lineComment);
        const text = gap.slice(lineComment + 2, end === -1 ? gap.length : end);
        segments.push({ text, start: offset + lineComment });
        index = end === -1 ? gap.length : end;
        continue;
      }
      const end = gap.indexOf('*/', blockComment + 2);
      const text = gap.slice(blockComment + 2, end === -1 ? gap.length : end);
      segments.push({ text, start: offset + blockComment });
      index = end === -1 ? gap.length : end + 2;
    }
  };

  for (const token of tokens) {
    if (token.start > cursor) inspectGap(code.slice(cursor, token.start), cursor);
    cursor = token.end;
  }
  if (cursor < code.length) inspectGap(code.slice(cursor), cursor);
  return segments;
}

export interface CommentMatch {
  line: number;
  text: string;
}

/** Find a regex inside comments, returning line numbers relative to the file. */
export function findInComments(
  code: string,
  pattern: RegExp,
  options: { limit?: number } = {},
): CommentMatch[] {
  const tokens = tokenize(code);
  const comments = extractComments(code, tokens);
  const lineIndex = new LineIndex(code);
  const limit = options.limit ?? 100;
  const results: CommentMatch[] = [];
  for (const comment of comments) {
    const regex = new RegExp(
      pattern.source,
      pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`,
    );
    let match: RegExpExecArray | null;
    while ((match = regex.exec(comment.text)) !== null) {
      const lineStart = code.lastIndexOf('\n', comment.start) + 1;
      const lineEnd = code.indexOf('\n', comment.start);
      const snippet = code.slice(lineStart, lineEnd === -1 ? code.length : lineEnd).trim();
      results.push({ line: lineIndex.locate(comment.start).line, text: snippet.slice(0, 200) });
      if (results.length >= limit) return results;
      if (regex.lastIndex === match.index) regex.lastIndex += 1;
    }
  }
  return results;
}
