import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface GitOptions {
  /** Working clone or bare mirror. */
  path: string;
  branch?: string;
  /** When set, reconcile runs `git fetch` against this remote. */
  remote?: string;
  /** Path to a read-only deploy key. Optional: a local clone needs none. */
  deployKey?: string;
  knownHosts?: string;
}

export interface NameStatus {
  status: string;
  from: string;
  to?: string;
}

export interface CommitInfo {
  sha: string;
  message: string;
}

function gitEnv(opts: GitOptions): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (opts.deployKey) {
    const known = opts.knownHosts ? `-o UserKnownHostsFile=${opts.knownHosts} -o StrictHostKeyChecking=yes` : '-o StrictHostKeyChecking=accept-new';
    env.GIT_SSH_COMMAND = `ssh -i ${opts.deployKey} -o IdentitiesOnly=yes ${known}`;
  }
  return env;
}

function git(opts: GitOptions, args: string[], allowFail = false): string {
  try {
    return execFileSync('git', args, {
      cwd: opts.path,
      env: gitEnv(opts),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    if (allowFail) return '';
    const e = err as { stderr?: string; message?: string };
    throw new Error(`git ${args.join(' ')} failed: ${(e.stderr || e.message || '').trim()}`);
  }
}

export class GitMirror {
  opts: GitOptions;
  constructor(opts: GitOptions) {
    this.opts = opts;
    if (!existsSync(opts.path)) throw new Error(`books path does not exist: ${opts.path}`);
  }

  get path(): string {
    return this.opts.path;
  }

  get branch(): string {
    return this.opts.branch ?? 'main';
  }

  /** Fetch the remote when one is configured. A local clone with no remote is left as it is. */
  fetch(): void {
    if (!this.opts.remote) return;
    git(this.opts, ['fetch', '--prune', this.opts.remote, `+refs/heads/${this.branch}:refs/remotes/${this.opts.remote}/${this.branch}`]);
  }

  tip(): string {
    const remoteRef = this.opts.remote ? `refs/remotes/${this.opts.remote}/${this.branch}` : '';
    if (remoteRef) {
      const sha = git(this.opts, ['rev-parse', '--verify', remoteRef], true).trim();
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
    const code = (() => {
      try {
        execFileSync('git', ['cat-file', '-e', `${sha}:${file}`], { cwd: this.opts.path, stdio: 'ignore' });
        return true;
      } catch {
        return false;
      }
    })();
    return code;
  }

  isAncestor(sha: string, tip?: string): boolean {
    const head = tip ?? this.tip();
    if (sha === head) return true;
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', sha, head], { cwd: this.opts.path, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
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
    const tar = execFileSync('git', ['archive', sha], { cwd: this.opts.path });
    execFileSync('tar', ['-x', '-C', dest], { input: tar });
    writeFileSync(join(dest, '.extracted'), sha);
  }
}

export function ensureParent(file: string): void {
  mkdirSync(dirname(file), { recursive: true });
}
