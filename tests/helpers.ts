import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { CliIo } from '../src/cli/io.js';
import { vibecheck, type VibeCheckOptions } from '../src/index.js';
import type { ScanReport } from '../src/types/project.js';
import type { Finding } from '../src/types/findings.js';

/** Repository root, resolved from the compiled test location. */
export const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function fixturePath(name: string): string {
  return path.join(repoRoot, 'tests', 'fixtures', name);
}

/** Scan a fixture with tool execution disabled for deterministic tests. */
export async function scanFixture(
  name: string,
  options: VibeCheckOptions = {},
): Promise<ScanReport> {
  return vibecheck(fixturePath(name), {
    cwd: repoRoot,
    tools: false,
    audit: false,
    outdated: false,
    noConfig: true,
    color: false,
    ...options,
  });
}

export function rulesOf(findings: readonly Finding[]): string[] {
  return [
    ...new Set(findings.filter((finding) => !finding.suppressed).map((finding) => finding.rule)),
  ];
}

export function findingsFor(findings: readonly Finding[], rule: string): Finding[] {
  return findings.filter((finding) => finding.rule === rule && !finding.suppressed);
}

export interface TempProject {
  root: string;
  cleanup(): Promise<void>;
}

/** Create a throwaway project directory with the given files. */
export async function createTempProject(files: Record<string, string>): Promise<TempProject> {
  const root = await mkdtemp(path.join(tmpdir(), 'vibecheck-test-'));
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
  return {
    root,
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };
}

export interface Capture {
  io: CliIo;
  stdout(): string;
  stderr(): string;
  reset(): void;
}

/** Capture CLI output without touching the real terminal. */
export function captureIo(overrides: Partial<CliIo> = {}): Capture {
  let out = '';
  let err = '';
  const stream = (write: (chunk: string) => void) =>
    ({
      isTTY: false,
      columns: 120,
      getColorDepth: () => 1,
      write(chunk: string) {
        write(typeof chunk === 'string' ? chunk : String(chunk));
        return true;
      },
      on() {},
      off() {},
      once() {},
      emit() {},
      end() {},
      removeListener() {},
      addListener() {},
      listeners() {
        return [];
      },
    }) as unknown as CliIo['stdout'];

  const io: CliIo = {
    stdout: stream((chunk) => {
      out += chunk;
    }),
    stderr: stream((chunk) => {
      err += chunk;
    }) as unknown as CliIo['stderr'],
    cwd: repoRoot,
    env: { ...process.env, NO_COLOR: '1', CI: '' },
    ...overrides,
  };

  return {
    io,
    stdout: () => out,
    stderr: () => err,
    reset() {
      out = '';
      err = '';
    },
  };
}
