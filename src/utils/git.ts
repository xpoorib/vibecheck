import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Read-only git helpers. All functions fail softly: when git is unavailable or
 * the directory is not a repository, they return `null`/empty values instead of
 * throwing, so scanning never breaks because of version control.
 */

function git(
  cwd: string,
  args: readonly string[],
): { ok: boolean; stdout: string; stderr: string } {
  try {
    const result = spawnSync('git', [...args], {
      cwd,
      encoding: 'utf8',
      timeout: 10_000,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (result.error || result.status === null) {
      return { ok: false, stdout: '', stderr: result.error?.message ?? 'git failed' };
    }
    return { ok: result.status === 0, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  } catch (error) {
    return {
      ok: false,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
    };
  }
}

export function isGitRepository(root: string): boolean {
  const result = git(root, ['rev-parse', '--is-inside-work-tree']);
  return result.ok && result.stdout.trim() === 'true';
}

/** Repository root (may be a parent of `root`). */
export function gitRoot(root: string): string | null {
  const result = git(root, ['rev-parse', '--show-toplevel']);
  if (!result.ok) return null;
  const output = result.stdout.trim();
  return output === '' ? null : path.resolve(output);
}

/** List tracked files (NUL separated to be safe with odd filenames). */
export function listTrackedFiles(root: string): string[] {
  const result = git(root, ['ls-files', '-z']);
  if (!result.ok) return [];
  return result.stdout.split('\u0000').filter((entry) => entry.length > 0);
}

/** Is a path ignored by git? */
export function isGitIgnored(root: string, relativePath: string): boolean {
  const result = git(root, ['check-ignore', '--quiet', '--', relativePath]);
  return result.ok;
}

/** Current branch name, or null when detached/unavailable. */
export function currentBranch(root: string): string | null {
  const result = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!result.ok) return null;
  const branch = result.stdout.trim();
  return branch === '' || branch === 'HEAD' ? null : branch;
}
