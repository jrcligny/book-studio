import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitEnv } from './credentials.ts';
import { git, gitSucceeds, markSafe } from './run.ts';
import type { CommitInfo, GitOptions, NameStatus } from './types.ts';

export class GitMirror {
  opts: GitOptions;
  constructor(opts: GitOptions) {
    this.opts = opts;
    if (!existsSync(opts.path)) throw new Error(`books path does not exist: ${opts.path}`);
    markSafe(opts.path, opts);
  }

  get path(): string {
    return this.opts.path;
  }

  get branch(): string {
    return this.opts.branch ?? 'main';
  }

  /** URL configured for this process, or the checkout's origin when one exists. */
  remoteUrl(): string | undefined {
    if (this.opts.remote) return this.opts.remote;
    const origin = git(this.opts, ['remote', 'get-url', 'origin'], true).trim();
    return origin || undefined;
  }

  /** Point origin at the configured remote. A checkout with no remote is left alone. */
  ensureOrigin(): void {
    if (!this.opts.remote) return;
    const current = git(this.opts, ['remote', 'get-url', 'origin'], true).trim();
    if (!current) git(this.opts, ['remote', 'add', 'origin', this.opts.remote]);
    else if (current !== this.opts.remote) git(this.opts, ['remote', 'set-url', 'origin', this.opts.remote]);
  }

  /** Fetch the remote when the checkout has one. A local clone with no remote is left as it is. */
  fetch(): void {
    if (!this.remoteUrl()) return;
    this.ensureOrigin();
    git(this.opts, ['fetch', '--prune', 'origin', `+refs/heads/${this.branch}:refs/remotes/origin/${this.branch}`]);
  }

  /**
   * Fetch and move the local default branch to the remote tip.
   * No remote: return the local tip and do not reset the worktree.
   */
  moveToTip(): string {
    const remote = this.remoteUrl();
    this.fetch();
    const tip = this.tip();
    if (remote) {
      git(this.opts, ['checkout', '-B', this.branch, tip]);
      git(this.opts, ['reset', '--hard', tip]);
    }
    return tip;
  }

  tip(): string {
    if (this.remoteUrl()) {
      const sha = git(this.opts, ['rev-parse', '--verify', `refs/remotes/origin/${this.branch}`], true).trim();
      if (sha) return sha;
    }
    return git(this.opts, ['rev-parse', this.branch]).trim();
  }

  show(sha: string, file: string): string | null {
    const out = git(this.opts, ['show', `${sha}:${file}`], true);
    if (!out && !this.exists(sha, file)) return null;
    return out.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  }

  exists(sha: string, file: string): boolean {
    return gitSucceeds(this.opts, ['cat-file', '-e', `${sha}:${file}`]);
  }

  isAncestor(sha: string, tip?: string): boolean {
    const head = tip ?? this.tip();
    if (sha === head) return true;
    return gitSucceeds(this.opts, ['merge-base', '--is-ancestor', sha, head]);
  }

  nameStatus(from: string, to: string): NameStatus[] {
    const raw = git(this.opts, ['diff', '--name-status', '-M50%', from, to], true);
    const out: NameStatus[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      const parts = line.split('\t');
      const status = parts[0];
      if (status.startsWith('R') || status.startsWith('C')) out.push({ status, from: parts[1], to: parts[2] });
      else out.push({ status, from: parts[1] });
    }
    return out;
  }

  log(from: string, to: string): CommitInfo[] {
    const raw = git(this.opts, ['log', '--reverse', '--format=%H%x1e%B%x1e', `${from}..${to}`], true);
    const out: CommitInfo[] = [];
    const records = raw.split('\u001e').filter((s) => s.trim());
    for (let i = 0; i < records.length; i += 2) {
      const sha = records[i].trim();
      const message = (records[i + 1] ?? '').replace(/\n$/, '');
      if (/^[0-9a-f]{40}$/.test(sha)) out.push({ sha, message });
    }
    return out;
  }

  diff(from: string, to: string, file?: string): string {
    const args = ['diff', '-U0', from, to];
    if (file) args.push('--', file);
    return git(this.opts, args, true);
  }

  /** Extract a tree to dest. Cached by the caller. */
  archive(sha: string, dest: string): void {
    mkdirSync(dest, { recursive: true });
    // git writes the tar straight to a file, so the archive is never buffered in Node
    // (a piped execFileSync fails with ENOBUFS once the output passes 1 MiB).
    const tmp = mkdtempSync(join(tmpdir(), 'books-archive-'));
    const tar = join(tmp, 'tree.tar');
    try {
      execFileSync('git', ['archive', '--format=tar', '--output=' + tar, sha], {
        cwd: this.opts.path,
        env: gitEnv(this.opts),
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      execFileSync('tar', ['-x', '-f', tar, '-C', dest], { stdio: ['ignore', 'ignore', 'pipe'] });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    writeFileSync(join(dest, '.extracted'), sha);
  }
}
