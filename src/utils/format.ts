import { visibleLength } from './color.js';

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

/** Pad a string (which may contain ANSI codes) to a visible width. */
export function padEndVisible(text: string, width: number): string {
  const length = visibleLength(text);
  return length >= width ? text : text + ' '.repeat(width - length);
}

export function padStartVisible(text: string, width: number): string {
  const length = visibleLength(text);
  return length >= width ? text : ' '.repeat(width - length) + text;
}

/** Truncate to `max` characters, appending an ellipsis when shortened. */
export function truncate(text: string, max: number): string {
  if (max <= 0) return '';
  if (text.length <= max) return text;
  if (max <= 3) return text.slice(0, max);
  return `${text.slice(0, max - 1)}…`;
}

/** Truncate the middle of long paths, keeping both ends readable. */
export function truncatePath(path: string, max = 60): string {
  if (path.length <= max) return path;
  const parts = path.split('/');
  if (parts.length <= 2) return truncate(path, max);
  const tail = parts.slice(-2).join('/');
  const head = parts[0] ?? '';
  const candidate = `${head}/…/${tail}`;
  return candidate.length <= max ? candidate : truncate(tail, max);
}

export function toPosixPath(path: string): string {
  return path.replaceAll('\\', '/');
}

export function formatPercent(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}

export function capitalize(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

/** Render a simple progress bar using block characters. */
export function progressBar(value: number, width = 12): string {
  const clamped = Math.max(0, Math.min(100, value));
  const filled = Math.round((clamped / 100) * width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`;
}

/** Indent every line of a block of text. */
export function indent(text: string, spaces = 2): string {
  const prefix = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => (line.length > 0 ? prefix + line : line))
    .join('\n');
}

/** Wrap text to a maximum width, preserving explicit line breaks. */
export function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph.length <= width) {
      lines.push(paragraph);
      continue;
    }
    let remaining = paragraph;
    while (remaining.length > width) {
      const slice = remaining.slice(0, width + 1);
      const breakAt = Math.max(slice.lastIndexOf(' '), slice.lastIndexOf('/'));
      const index = breakAt > width / 2 ? breakAt : width;
      lines.push(remaining.slice(0, index).trimEnd());
      remaining = remaining.slice(index).trimStart();
    }
    if (remaining.length > 0) lines.push(remaining);
  }
  return lines;
}
