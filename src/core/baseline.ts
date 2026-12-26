import { readFileSync, writeFileSync } from 'node:fs';
import type { Finding, ScanReport } from '../types/index.js';

export interface BaselineFile {
  version: 1;
  createdAt: string;
  signatures: string[];
}

export function writeBaseline(report: ScanReport, path: string): void {
  const data: BaselineFile = {
    version: 1,
    createdAt: new Date().toISOString(),
    signatures: [...new Set(report.findings.map((f) => f.signature))].sort(),
  };
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function readBaseline(path: string): Set<string> {
  const data = JSON.parse(readFileSync(path, 'utf8')) as BaselineFile;
  if (data.version !== 1 || !Array.isArray(data.signatures))
    throw new Error(`Unsupported baseline format in ${path}`);
  return new Set(data.signatures);
}

export function applyBaseline(
  report: ScanReport,
  baseline: Set<string>,
): { kept: Finding[]; baselined: Finding[] } {
  const kept: Finding[] = [];
  const baselined: Finding[] = [];
  for (const f of report.findings) (baseline.has(f.signature) ? baselined : kept).push(f);
  return { kept, baselined };
}
