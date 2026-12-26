import type { ScanReport } from '../../types/project.js';

export interface JsonReportOptions {
  /** Pretty-print with two-space indentation (default true). */
  pretty?: boolean;
}

/**
 * Render the JSON report. The structure is stable and versioned via
 * `schemaVersion`, so CI tooling can rely on it.
 */
export function renderJsonReport(report: ScanReport, options: JsonReportOptions = {}): string {
  const pretty = options.pretty ?? true;
  return `${JSON.stringify(report, null, pretty ? 2 : 0)}\n`;
}

/** Parse a JSON report (used by tests and integrations). */
export function parseJsonReport(raw: string): ScanReport {
  return JSON.parse(raw) as ScanReport;
}
