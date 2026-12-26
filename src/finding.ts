import type { Confidence, Finding, Severity } from './types/index.js';

interface FindingOpts {
  ruleId: string;
  analyzer: string;
  severity: Severity;
  title: string;
  message: string;
  file?: string | undefined;
  line?: number | undefined;
  column?: number | undefined;
  evidence?: string | undefined;
  suggestion?: string | undefined;
  confidence?: Confidence;
}

export function makeFinding(o: FindingOpts): Finding {
  const sigParts = [
    o.ruleId,
    o.file ?? '',
    o.line !== undefined ? String(normalizeLine(o.message)) : '',
    normalizeLine(o.message),
  ];
  const signature = sigParts.join('|');
  const f: Finding = {
    id: o.ruleId,
    ruleId: o.ruleId,
    analyzer: o.analyzer,
    severity: o.severity,
    title: o.title,
    message: o.message,
    confidence: o.confidence ?? 'high',
    signature,
  };
  if (o.file !== undefined) f.file = o.file;
  if (o.line !== undefined) f.line = o.line;
  if (o.column !== undefined) f.column = o.column;
  if (o.evidence !== undefined) f.evidence = o.evidence;
  if (o.suggestion !== undefined) f.suggestion = o.suggestion;
  return f;
}

function normalizeLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim().slice(0, 160);
}
