/** Redact likely secret material from a snippet before it reaches a report. */
export function redactSnippet(input: string): string {
  let s = input;
  // key = "value" / key: 'value' assignments
  s = s.replace(
    /([A-Za-z0-9_]*(?:key|secret|token|password|passwd|pwd|auth|credential)[A-Za-z0-9_]*\s*[:=]\s*)(["'`])([^"'`\n]{4,})\2/gi,
    (_m, pre: string, q: string) => `${pre}${q}<redacted>${q}`,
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
