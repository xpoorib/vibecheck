import path from 'node:path';
import { writeTextFile } from '../utils/fs.js';
import type { ScanReport } from '../types/project.js';
import type { ReportFormat } from '../types/config.js';
import type { ResolvedScanOptions } from '../types/config.js';
import { renderJsonReport } from '../reporters/json/index.js';
import { renderHtmlReport } from '../reporters/html/index.js';

export interface WrittenReport {
  format: ReportFormat;
  path: string;
}

export interface WriteReportsOptions {
  /** Print the JSON report to stdout instead of writing a file. */
  jsonToStdout?: boolean;
  output?: string;
}

export function defaultReportPath(
  format: Exclude<ReportFormat, 'terminal'>,
  options: ResolvedScanOptions,
): string {
  return path.join(
    options.outputDir,
    format === 'json' ? 'vibecheck-report.json' : 'vibecheck-report.html',
  );
}

/** Serialise the report in the requested formats and write the files. */
export async function writeReports(
  report: ScanReport,
  options: ResolvedScanOptions,
  writeOptions: WriteReportsOptions = {},
): Promise<{ written: WrittenReport[]; jsonText?: string }> {
  const written: WrittenReport[] = [];
  const formats = options.formats.filter((format) => format !== 'terminal');

  for (const format of formats) {
    if (format === 'json') {
      const jsonText = renderJsonReport(report);
      if (writeOptions.jsonToStdout) {
        return { written, jsonText };
      }
      const target =
        writeOptions.output && formats.length === 1
          ? path.resolve(options.cwd, writeOptions.output)
          : defaultReportPath('json', options);
      await writeTextFile(target, jsonText);
      written.push({ format: 'json', path: displayPath(target, options) });
      continue;
    }
    const target =
      writeOptions.output && formats.length === 1
        ? path.resolve(options.cwd, writeOptions.output)
        : defaultReportPath('html', options);
    await writeTextFile(target, renderHtmlReport(report));
    written.push({ format: 'html', path: displayPath(target, options) });
  }

  return { written };
}

function displayPath(absolute: string, options: ResolvedScanOptions): string {
  const relative = path.relative(options.cwd, absolute).replaceAll('\\', '/');
  if (relative === '') return '.';
  if (relative.startsWith('..')) return absolute.replaceAll('\\', '/');
  return relative.startsWith('.') ? relative : `./${relative}`;
}
