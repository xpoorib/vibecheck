import { findInComments } from '../../utils/comments.js';

export interface MarkerHit {
  kind: 'TODO' | 'FIXME' | 'HACK' | 'XXX';
  line: number;
  text: string;
}

/**
 * Find TODO/FIXME style markers inside comments only.
 *
 * Markers are informational: they are cheap to detect and useful for tracking
 * unfinished work, but they are not automatically defects.
 */
export function findMarkers(content: string, limit: number): MarkerHit[] {
  const pattern = /\b(TODO|FIXME|HACK|XXX)\b/;
  const matches = findInComments(content, pattern, { limit: limit * 4 });
  const results: MarkerHit[] = [];
  const seen = new Set<string>();
  for (const match of matches) {
    const kindMatch = /\b(TODO|FIXME|HACK|XXX)\b/.exec(match.text);
    if (!kindMatch) continue;
    const kind = kindMatch[1] as MarkerHit['kind'];
    const key = `${match.line}:${kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ kind, line: match.line, text: match.text.slice(0, 160) });
    if (results.length >= limit) break;
  }
  return results;
}

/** Find suppression directives such as ts-ignore or ts-expect-error (comments only). */
export function findSuppressionComments(
  content: string,
  limit: number,
): Array<{ line: number; text: string }> {
  const matches = findInComments(content, /@ts-(ignore|nocheck|expect-error)/, {
    limit: limit * 3,
  });
  const seen = new Set<number>();
  const results: Array<{ line: number; text: string }> = [];
  for (const match of matches) {
    if (seen.has(match.line)) continue;
    seen.add(match.line);
    results.push({ line: match.line, text: match.text });
    if (results.length >= limit) break;
  }
  return results;
}
