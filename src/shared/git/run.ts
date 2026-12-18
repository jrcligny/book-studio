import { execFileSync } from 'node:child_process';
import { gitEnv } from './credentials.ts';
import type { GitOptions } from './types.ts';

/** Captured git output may exceed Node's default 1 MiB maxBuffer (large diffs, file lists). */
export const GIT_MAX_BUFFER = 256 * 1024 * 1024;

/** Run git in opts.path. allowFail returns '' instead of throwing. */
export function git(opts: GitOptions, args: string[], allowFail = false): string {
  try {
    return execFileSync('git', args, {
      cwd: opts.path,
      env: gitEnv(opts),
      encoding: 'utf8',
      maxBuffer: GIT_MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    if (allowFail) return '';
    const e = err as { stderr?: string; message?: string };
    throw new Error(`git ${args.join(' ')} failed: ${(e.stderr || e.message || '').trim()}`);
  }
}

/** True when git exits 0. */
export function gitSucceeds(opts: GitOptions, args: string[]): boolean {
  try {
    execFileSync('git', args, { cwd: opts.path, env: gitEnv(opts), stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Add the checkout to safe.directory in the child git config. */
export function markSafe(dir: string, opts: GitOptions): void {
  const env = gitEnv(opts);
  let listed = '';
  try {
    listed = execFileSync('git', ['config', '--global', '--get-all', 'safe.directory'], { encoding: 'utf8', env });
  } catch {
    listed = '';
  }
  if (listed.split('\n').includes(dir)) return;
  execFileSync('git', ['config', '--global', '--add', 'safe.directory', dir], { env, stdio: 'ignore' });
}
