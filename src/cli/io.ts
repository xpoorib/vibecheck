/** Injectable IO so the CLI can be tested without spawning a process. */
export interface CliIo {
  stdout: NodeJS.WriteStream & {
    columns?: number;
    getColorDepth?: () => number;
  };
  stderr: NodeJS.WriteStream;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

/** Default IO bound to the real process. */
export function processIo(): CliIo {
  return {
    stdout: process.stdout,
    stderr: process.stderr,
    cwd: process.cwd(),
    env: process.env,
  };
}
