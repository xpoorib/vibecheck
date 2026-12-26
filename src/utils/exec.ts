import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import type { CommandRecord } from '../types/project.js';

export interface ExecOptions {
  cwd?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  /** Maximum characters kept from stdout/stderr (the tail is kept). */
  maxOutputChars?: number;
}

export interface ExecResult {
  command: string;
  args: string[];
  displayCommand: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  aborted: boolean;
  spawnError?: string;
}

export class CommandNotFoundError extends Error {
  constructor(command: string) {
    super(`Command not found: ${command}`);
    this.name = 'CommandNotFoundError';
  }
}

const isWindows = process.platform === 'win32';

/** Build platform-specific candidate names, e.g. `npm` → `npm.cmd` on Windows. */
function executableNames(command: string): string[] {
  if (!isWindows) return [command];
  if (path.extname(command)) return [command];
  const extensions = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  return [command, ...extensions.map((extension) => `${command}${extension.toLowerCase()}`)];
}

function isExecutable(target: string): boolean {
  try {
    accessSync(target, constants.X_OK);
    return true;
  } catch {
    try {
      // Windows does not really use the executable bit.
      return isWindows && existsSync(target);
    } catch {
      return false;
    }
  }
}

/** Resolve a command against `node_modules/.bin` first, then `PATH`. */
export function resolveBinary(
  command: string,
  options: { cwd?: string; preferLocal?: boolean } = {},
): string | null {
  const cwd = options.cwd ?? process.cwd();
  const preferLocal = options.preferLocal ?? true;
  if (command.includes('/') || (isWindows && command.includes('\\'))) {
    return existsSync(command) ? command : null;
  }

  if (preferLocal) {
    let current = path.resolve(cwd);
    for (let depth = 0; depth < 12; depth += 1) {
      const binDir = path.join(current, 'node_modules', '.bin');
      for (const name of executableNames(command)) {
        const candidate = path.join(binDir, name);
        if (isExecutable(candidate)) return candidate;
      }
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }

  const pathEntries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const entry of pathEntries) {
    for (const name of executableNames(command)) {
      const candidate = path.join(entry, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

function killTree(pid: number, signal: NodeJS.Signals): void {
  if (isWindows) {
    try {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' }).unref();
    } catch (error) {
      // taskkill is best-effort; there is no other way to terminate the tree on Windows.
      void error;
    }
    return;
  }
  try {
    // The child is spawned in its own process group, so this kills its children too.
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // The process already exited between the two attempts.
      return;
    }
  }
}

function quoteArgument(argument: string): string {
  if (argument === '') return '""';
  if (/^[\w@%+=:,./-]+$/.test(argument)) return argument;
  return `"${argument.replaceAll('"', '\\"')}"`;
}

export function formatCommand(command: string, args: readonly string[]): string {
  return [command, ...args].map(quoteArgument).join(' ');
}

/**
 * Runs external commands with a hard timeout, stream capture and safe
 * process-tree termination. Every invocation is recorded so reports can show
 * exactly what VibeCheck executed.
 */
export class CommandRunner {
  readonly records: CommandRecord[] = [];
  private readonly defaultCwd: string;
  private readonly defaultTimeoutMs: number;
  private readonly signal?: AbortSignal;

  constructor(options: { cwd: string; timeoutMs?: number; signal?: AbortSignal }) {
    this.defaultCwd = options.cwd;
    this.defaultTimeoutMs = options.timeoutMs ?? 120_000;
    if (options.signal) this.signal = options.signal;
  }

  has(command: string, options: { cwd?: string } = {}): boolean {
    return resolveBinary(command, { cwd: options.cwd ?? this.defaultCwd }) !== null;
  }

  /** Run a command and capture its output. Never throws for non-zero exits. */
  async run(
    command: string,
    args: readonly string[] = [],
    options: ExecOptions = {},
  ): Promise<ExecResult> {
    const cwd = options.cwd ?? this.defaultCwd;
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const maxOutputChars = options.maxOutputChars ?? 100_000;
    const started = Date.now();
    const displayCommand = formatCommand(command, args);
    const resolved = resolveBinary(command, { cwd });

    if (!resolved) {
      const durationMs = Date.now() - started;
      this.records.push({
        command: displayCommand,
        cwd,
        exitCode: null,
        durationMs,
        timedOut: false,
      });
      return {
        command,
        args: [...args],
        displayCommand,
        exitCode: null,
        signal: null,
        stdout: '',
        stderr: '',
        durationMs,
        timedOut: false,
        aborted: false,
        spawnError: `Command not found: ${command}`,
      };
    }

    return new Promise<ExecResult>((resolveResult) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let aborted = false;
      let settled = false;
      let killTimer: NodeJS.Timeout | undefined;

      const child = spawn(resolved, args, {
        cwd,
        env: { ...process.env, ...options.env, FORCE_COLOR: '0', NO_COLOR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: !isWindows,
        windowsHide: true,
      });

      const append = (current: string, chunk: string): string => {
        const next = current + chunk;
        return next.length > maxOutputChars ? next.slice(-maxOutputChars) : next;
      };

      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        stdout = append(stdout, chunk);
      });
      child.stderr?.on('data', (chunk: string) => {
        stderr = append(stderr, chunk);
      });

      const stop = () => {
        if (child.pid === undefined) return;
        killTree(child.pid, 'SIGTERM');
        killTimer = setTimeout(() => {
          if (!settled && child.pid !== undefined) killTree(child.pid, 'SIGKILL');
        }, 3000);
        killTimer.unref?.();
      };

      const timeout = setTimeout(
        () => {
          timedOut = true;
          stop();
        },
        Math.max(1000, timeoutMs),
      );
      timeout.unref?.();

      const abortHandler = () => {
        aborted = true;
        stop();
      };
      const signal = options.signal ?? this.signal;
      if (signal) {
        if (signal.aborted) abortHandler();
        else signal.addEventListener('abort', abortHandler, { once: true });
      }

      const finalise = (
        exitCode: number | null,
        signalName: NodeJS.Signals | null,
        spawnError?: string,
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (killTimer) clearTimeout(killTimer);
        signal?.removeEventListener('abort', abortHandler);
        const durationMs = Date.now() - started;
        this.records.push({
          command: displayCommand,
          cwd,
          exitCode,
          durationMs,
          timedOut,
          stdoutTail: stdout.slice(-4000) || undefined,
          stderrTail: stderr.slice(-4000) || undefined,
        });
        resolveResult({
          command,
          args: [...args],
          displayCommand,
          exitCode,
          signal: signalName,
          stdout,
          stderr,
          durationMs,
          timedOut,
          aborted,
          ...(spawnError ? { spawnError } : {}),
        });
      };

      child.on('error', (error) => {
        finalise(null, null, error.message);
      });
      child.on('close', (code, signalName) => {
        finalise(code, signalName);
      });
    });
  }
}

/** Run a command once without recording it (used for quick environment probes). */
export async function runOnce(
  command: string,
  args: readonly string[],
  options: ExecOptions = {},
): Promise<ExecResult> {
  const runner = new CommandRunner({
    cwd: options.cwd ?? process.cwd(),
    timeoutMs: options.timeoutMs ?? 10_000,
  });
  return runner.run(command, args, options);
}
