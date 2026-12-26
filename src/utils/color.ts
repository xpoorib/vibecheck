/**
 * Minimal, dependency-free ANSI colour support.
 *
 * Colour is only emitted when the target stream supports it. `NO_COLOR` and
 * `FORCE_COLOR` are honoured, as is `TERM=dumb`. On Windows we rely on the
 * modern console host (Windows 10+) which supports ANSI escape sequences.
 */

export interface Palette {
  enabled: boolean;
  bold(text: string): string;
  dim(text: string): string;
  italic(text: string): string;
  underline(text: string): string;
  red(text: string): string;
  green(text: string): string;
  yellow(text: string): string;
  blue(text: string): string;
  magenta(text: string): string;
  cyan(text: string): string;
  gray(text: string): string;
  white(text: string): string;
  bgRed(text: string): string;
  bgGreen(text: string): string;
  bgYellow(text: string): string;
  bgBlue(text: string): string;
}

const CODES = {
  reset: 0,
  bold: 1,
  dim: 2,
  italic: 3,
  underline: 4,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  gray: 90,
  white: 37,
  bgRed: 41,
  bgGreen: 42,
  bgYellow: 43,
  bgBlue: 44,
} as const;

type ColorName = keyof typeof CODES;

function wrap(text: string, code: number, enabled: boolean): string {
  if (!enabled) return text;
  return `\u001B[${code}m${text}\u001B[0m`;
}

export function createPalette(enabled: boolean): Palette {
  const make = (name: ColorName) => (text: string) => wrap(text, CODES[name], enabled);
  return {
    enabled,
    bold: make('bold'),
    dim: make('dim'),
    italic: make('italic'),
    underline: make('underline'),
    red: make('red'),
    green: make('green'),
    yellow: make('yellow'),
    blue: make('blue'),
    magenta: make('magenta'),
    cyan: make('cyan'),
    gray: make('gray'),
    white: make('white'),
    bgRed: make('bgRed'),
    bgGreen: make('bgGreen'),
    bgYellow: make('bgYellow'),
    bgBlue: make('bgBlue'),
  };
}

export const NO_COLOR_PALETTE: Palette = createPalette(false);

export interface ColorSupportInput {
  isTTY?: boolean;
  getColorDepth?: () => number;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

/**
 * Decide whether ANSI colours should be used for a stream.
 */
export function supportsColor(input: ColorSupportInput = {}): boolean {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;

  const force = env.FORCE_COLOR;
  if (typeof force === 'string' && force !== '' && force !== '0' && force !== 'false') {
    return true;
  }
  if (force === '0' || force === 'false') return false;

  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return false;
  if (env.TERM === 'dumb') return false;
  if (env.CI === 'true' && env.VIBECHECK_FORCE_COLOR !== '1') {
    // Most CI logs render colours fine, but respect explicit NO_COLOR above and
    // keep CI logs plain unless colour is force-enabled.
    return false;
  }
  if (env.TERM_PROGRAM === 'Apple_Terminal' && !input.isTTY) return false;

  if (input.getColorDepth) {
    let depth = 1;
    try {
      depth = input.getColorDepth();
    } catch {
      // Colour support could not be determined; fall back to the TTY checks below.
      depth = 1;
    }
    if (depth > 1) return true;
  }

  if (input.isTTY !== true) return false;

  if (platform === 'win32') {
    // Windows 10+ terminals and VS Code support ANSI.
    return Boolean(env.WT_SESSION || env.TERM_PROGRAM || env.COLORTERM || env.ANSICON);
  }
  return true;
}

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001B\[[0-9;]*m/g;

/** Strip ANSI escapes, e.g. to measure visible width. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '');
}

/** Visible length of a string that may contain ANSI escapes. */
export function visibleLength(text: string): number {
  return stripAnsi(text).length;
}
