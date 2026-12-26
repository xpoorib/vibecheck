const SENSITIVE_NAME_PARTS = [
  'key',
  'secret',
  'token',
  'password',
  'passwd',
  'pwd',
  'auth',
  'credential',
];

/**
 * Redact likely secret material from a snippet before it reaches a report.
 * Regexes here are deliberately linear (disjoint character classes, no nested
 * quantifiers over overlapping classes): the input comes from scanned,
 * untrusted files, so a polynomial pattern would be a ReDoS vector — CodeQL
 * `js/polynomial-redos` flagged the previous single-regex form.
 */
export function redactSnippet(input: string): string {
  let s = input;
  // key = "value" / key: 'value' assignments. Step 1 matches any quoted
  // assignment (linear); step 2 (the replacer) checks the identifier name.
  s = s.replace(
    /\b([A-Za-z_][A-Za-z0-9_]*)(\s*[:=]\s*)(["'`])([^"'`\n]{4,})\3/g,
    (m, name: string, sep: string, q: string) => {
      const lower = name.toLowerCase();
      return SENSITIVE_NAME_PARTS.some((part) => lower.includes(part))
        ? `${name}${sep}${q}<redacted>${q}`
        : m;
    },
  );
  // Bearer tokens
  s = s.replace(/(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, '$1<redacted>');
  // well-known token shapes
  s = s.replace(
    /\b(?:sk-[A-Za-z0-9_\-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|AKIA[0-9A-Z]{12,}|xox[baprs]-[A-Za-z0-9-]{8,})\b/g,
    '<redacted>',
  );
  // long opaque strings in quotes
  s = s.replace(/(["'])[A-Za-z0-9+/=_.\-]{32,}\1/g, '$1<redacted>$1');
  return s.trim().slice(0, 200);
}

export function isEnvFileName(name: string): boolean {
  const base = name.split('/').pop() ?? name;
  return base === '.env' || base.startsWith('.env.');
}
