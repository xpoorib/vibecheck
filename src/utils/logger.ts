import { createPalette, type Palette, NO_COLOR_PALETTE, supportsColor } from './color.js';

export type LogLevel = 'quiet' | 'normal' | 'verbose';

export interface LoggerOptions {
  color?: boolean;
  level?: LogLevel;
  stdout?: NodeJS.WriteStream;
  stderr?: NodeJS.WriteStream;
}

/**
 * Small logger with three levels. `quiet` suppresses everything except errors
 * and explicit result output; `verbose` adds diagnostic detail.
 */
export interface Logger {
  readonly palette: Palette;
  readonly level: LogLevel;
  info(message?: string): void;
  detail(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  /** Raw output, still suppressed in quiet mode. */
  out(message: string): void;
  /** Always printed (report bodies, help text). */
  print(message: string): void;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level: LogLevel = options.level ?? 'normal';
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const colorEnabled = options.color ?? supportsColor(stdout);
  const palette = colorEnabled ? createPalette(true) : NO_COLOR_PALETTE;

  const write = (stream: NodeJS.WriteStream, message: string) => {
    stream.write(message.endsWith('\n') ? message : `${message}\n`);
  };

  return {
    palette,
    level,
    info(message = '') {
      if (level === 'quiet') return;
      write(stdout, message);
    },
    detail(message) {
      if (level !== 'verbose') return;
      write(stdout, palette.gray(message));
    },
    warn(message) {
      if (level === 'quiet') return;
      write(stderr, palette.yellow(`warning: ${message}`));
    },
    error(message) {
      write(stderr, palette.red(message));
    },
    out(message) {
      if (level === 'quiet') return;
      write(stdout, message);
    },
    print(message) {
      write(stdout, message);
    },
  };
}

/** Logger that discards everything; handy for tests and library use. */
export function createSilentLogger(): Logger {
  return {
    palette: NO_COLOR_PALETTE,
    level: 'quiet',
    info() {},
    detail() {},
    warn() {},
    error() {},
    out() {},
    print() {},
  };
}
