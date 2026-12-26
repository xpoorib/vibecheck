import type { Palette } from '../../utils/color.js';
import type { CheckStatus, Severity } from '../../types/findings.js';

export function severityColor(palette: Palette, severity: Severity): (text: string) => string {
  switch (severity) {
    case 'critical':
      return (text) => palette.bold(palette.red(text));
    case 'high':
      return (text) => palette.red(text);
    case 'medium':
      return (text) => palette.yellow(text);
    case 'low':
      return (text) => palette.blue(text);
    default:
      return (text) => palette.gray(text);
  }
}

export function severityLabel(severity: Severity): string {
  return severity.toUpperCase();
}

export interface StatusGlyph {
  label: string;
  color: (palette: Palette, text: string) => string;
}

export function statusGlyph(status: CheckStatus): StatusGlyph {
  switch (status) {
    case 'pass':
      return { label: '[PASS]', color: (palette, text) => palette.green(text) };
    case 'warn':
      return { label: '[WARN]', color: (palette, text) => palette.yellow(text) };
    case 'fail':
      return { label: '[FAIL]', color: (palette, text) => palette.bold(palette.red(text)) };
    case 'skip':
      return { label: '[SKIP]', color: (palette, text) => palette.gray(text) };
    default:
      return { label: '[ERROR]', color: (palette, text) => palette.bold(palette.magenta(text)) };
  }
}

export function gradeColor(palette: Palette, grade: string): (text: string) => string {
  switch (grade) {
    case 'excellent':
      return (text) => palette.green(text);
    case 'good':
      return (text) => palette.green(text);
    case 'fair':
      return (text) => palette.yellow(text);
    default:
      return (text) => palette.red(text);
  }
}

export function severityOrder(): Severity[] {
  return ['critical', 'high', 'medium', 'low', 'info'];
}
