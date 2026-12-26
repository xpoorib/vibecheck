/**
 * Tiny glob matcher used for ignore patterns.
 *
 * Supports `*`, `**`, `?`, character classes and simple `{a,b}` alternation.
 * Patterns without a slash match a path segment at any depth (gitignore style),
 * patterns containing a slash are matched against the project-relative path.
 * A leading `!` re-includes a previously ignored path.
 */

export interface CompiledPattern {
  source: string;
  negated: boolean;
  directoryOnly: boolean;
  regex: RegExp;
  basenamePattern: boolean;
}

function escapeRegex(input: string): string {
  return input.replace(/[.+^$()|[\]\\]/g, '\\$&');
}

function expandBraces(pattern: string): string[] {
  const match = /\{([^{}]*)\}/.exec(pattern);
  if (!match) return [pattern];
  const full = match[0];
  const inner = match[1] ?? '';
  const options = inner.split(',');
  const prefix = pattern.slice(0, match.index);
  const suffix = pattern.slice(match.index + full.length);
  return options.flatMap((option) => expandBraces(`${prefix}${option}${suffix}`));
}

function globToRegex(glob: string): string {
  let regex = '';
  let i = 0;
  while (i < glob.length) {
    const char = glob[i]!;
    if (char === '*') {
      const isDouble = glob[i + 1] === '*';
      if (isDouble) {
        const isSegment = glob[i + 2] === '/';
        if (isSegment) {
          regex += '(?:.*/)?';
          i += 3;
          continue;
        }
        regex += '.*';
        i += 2;
        continue;
      }
      regex += '[^/]*';
      i += 1;
      continue;
    }
    if (char === '?') {
      regex += '[^/]';
      i += 1;
      continue;
    }
    if (char === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end !== -1) {
        const body = glob.slice(i + 1, end);
        regex += `[${body.startsWith('!') ? `^${body.slice(1)}` : body}]`;
        i = end + 1;
        continue;
      }
    }
    regex += escapeRegex(char);
    i += 1;
  }
  return regex;
}

export function compilePattern(rawPattern: string): CompiledPattern {
  let pattern = rawPattern.trim().replaceAll('\\', '/');
  let negated = false;
  if (pattern.startsWith('!')) {
    negated = true;
    pattern = pattern.slice(1);
  }
  let directoryOnly = false;
  if (pattern.endsWith('/')) {
    directoryOnly = true;
    pattern = pattern.slice(0, -1);
  }
  if (pattern.startsWith('./')) pattern = pattern.slice(2);
  if (pattern.startsWith('/')) pattern = pattern.slice(1);

  const basenamePattern = !pattern.includes('/');
  const source = basenamePattern ? pattern : pattern.replace(/^\.\//, '');
  const expanded = expandBraces(source);
  const alternatives = expanded.map((variant) => globToRegex(variant));
  const body = alternatives.length > 1 ? `(?:${alternatives.join('|')})` : alternatives[0]!;
  const regex = basenamePattern ? new RegExp(`^${body}$`) : new RegExp(`^${body}$`);

  return { source, negated, directoryOnly, regex, basenamePattern };
}

export type Matcher = (relativePath: string, isDirectory?: boolean) => boolean;

/**
 * Build a matcher from a list of patterns. Returns true when the path should
 * be ignored. Later patterns win, so `["dist/", "!dist/keep"]` re-includes the
 * given file.
 */
export function createMatcher(patterns: readonly string[]): Matcher {
  const compiled = patterns.filter((p) => p.trim() !== '').map(compilePattern);
  return (relativePath, _isDirectory = false) => {
    const path = relativePath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
    if (path === '' || path === '.') return false;
    const segments = path.split('/');
    let ignored = false;
    for (const pattern of compiled) {
      const matched = pattern.basenamePattern
        ? segments.some((segment) => pattern.regex.test(segment))
        : pattern.regex.test(path);
      if (matched) ignored = !pattern.negated;
    }
    return ignored;
  };
}

/** Convenience helper for one-off checks. */
export function matchesGlob(path: string, patterns: readonly string[]): boolean {
  return createMatcher(patterns)(path);
}
