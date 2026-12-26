import { execFile } from 'node:child_process';

export interface ExecResult {
  command: string[];
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  error?: string;
}

/** Execute a command without a shell, with timeout and output capture. Args are never string-interpolated. */
export function runCommand(args: string[], cwd: string, timeoutMs: number): Promise<ExecResult> {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    const [bin, ...rest] = args;
    if (!bin) {
      resolvePromise({
        command: args,
        exitCode: 1,
        stdout: '',
        stderr: '',
        timedOut: false,
        durationMs: 0,
        error: 'empty command',
      });
      return;
    }
    const child = execFile(
      bin,
      rest,
      { cwd, timeout: timeoutMs, shell: false, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        const timedOut = Boolean(
          err &&
          (err as unknown as { killed?: boolean }).killed &&
          Date.now() - started >= timeoutMs - 5,
        );
        let exitCode: number | null = null;
        if (err && typeof (err as { code?: unknown }).code === 'number')
          exitCode = (err as { code: number }).code;
        else if (!err) exitCode = 0;
        resolvePromise({
          command: args,
          exitCode,
          stdout: String(stdout ?? '').slice(-20000),
          stderr: String(stderr ?? '').slice(-20000),
          timedOut,
          durationMs: Date.now() - started,
          ...(err && exitCode === null ? { error: err.message } : {}),
        });
      },
    );
    child.on('error', () => {
      /* handled in callback */
    });
  });
}

export function npmScriptCommand(script: string, packageManager: string): string[] {
  // Use npm by default: `npm run <script>`. pnpm/yarn supported via their CLIs.
  if (packageManager === 'pnpm') return ['pnpm', 'run', script];
  if (packageManager === 'yarn') return ['yarn', script];
  return ['npm', 'run', script];
}
