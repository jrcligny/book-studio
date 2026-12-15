import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitEnv } from './credentials.ts';
import { git, markSafe } from './run.ts';
import { DEFAULT_BOOKS_REMOTE, type CheckoutOptions, type CheckoutState } from './types.ts';

function directoryIsEmpty(path: string): boolean {
  if (!existsSync(path)) return true;
  return readdirSync(path).length === 0;
}

/**
 * Prepare BOOKS_PATH. An empty directory is cloned. A non-empty directory without
 * git is snapshotted only when snapshotIfDirty is set (local fixtures). An existing
 * checkout is left where it is: reconcile, not startup, fetches.
 */
export function ensureBooksCheckout(opts: CheckoutOptions): CheckoutState {
  mkdirSync(opts.path, { recursive: true });
  markSafe(opts.path, opts);
  if (existsSync(join(opts.path, '.git'))) return 'present';
  if (directoryIsEmpty(opts.path)) {
    const remote = opts.remote || DEFAULT_BOOKS_REMOTE;
    const branch = opts.branch ?? 'main';
    try {
      execFileSync('git', ['clone', '--branch', branch, '--single-branch', remote, opts.path], {
        cwd: dirname(opts.path),
        env: gitEnv(opts),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const e = err as { stderr?: string; message?: string };
      throw new Error(`git clone of the books repository failed: ${(e.stderr || e.message || '').trim()}`);
    }
    return 'cloned';
  }
  if (opts.snapshotIfDirty) {
    const branch = opts.branch ?? 'main';
    git(opts, ['init', '-b', branch]);
    git(opts, ['config', 'user.email', 'book-studio@localhost']);
    git(opts, ['config', 'user.name', 'book-studio']);
    git(opts, ['add', '-A']);
    git(opts, ['commit', '-m', 'local books snapshot']);
    return 'snapshot';
  }
  throw new Error(`${opts.path} is not empty and is not a git checkout; refusing to clone over it`);
}
