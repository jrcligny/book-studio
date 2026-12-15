import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Public books repository. Used when an empty BOOKS_PATH is cloned and BOOKS_REMOTE is unset. */
export const DEFAULT_BOOKS_REMOTE = 'https://github.com/jrcligny/ai-generated-books';

export interface GitOptions {
  /** Working clone or bare mirror. */
  path: string;
  branch?: string;
  /** When set, reconcile fetches this remote and resets the local branch to its tip. */
  remote?: string;
  /**
   * Read-only deploy key: an existing file path, or the PEM text itself.
   * Optional. The public HTTPS remote needs none.
   */
  deployKey?: string;
  /** known_hosts file path, or the file contents. Optional. */
  knownHosts?: string;
}

export interface CheckoutOptions extends GitOptions {
  /** When the directory has files but no .git, commit them in place. Development mounts only. */
  snapshotIfDirty?: boolean;
}

export type CheckoutState = 'cloned' | 'snapshot' | 'present';

export interface NameStatus {
  status: string;
  from: string;
  to?: string;
}

export interface CommitInfo {
  sha: string;
  message: string;
}

function cacheDir(): string {
  const dir = process.env.ANNOT_CACHE || '/tmp/book-studio-cache';
  mkdirSync(dir, { recursive: true });
  return dir;
}

function quoteArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Copy a key or known_hosts value to a mode-0600 file. Accepts a path or inline text. */
function materializeCredential(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const dest = join(cacheDir(), name);
  let body: string;
  if (existsSync(value)) body = readFileSync(value, 'utf8');
  else if (value.startsWith('/') || value.startsWith('~')) throw new Error(`${name} path does not exist`);
  else body = value;
  if (!body.endsWith('\n')) body += '\n';
  writeFileSync(dest, body, { mode: 0o600 });
  chmodSync(dest, 0o600);
  return dest;
}

function gitEnv(opts: GitOptions): NodeJS.ProcessEnv {
  const currentConfig = process.env.GIT_CONFIG_GLOBAL;
  if (!currentConfig || !existsSync(currentConfig)) {
    const file = join(cacheDir(), 'gitconfig');
    if (!existsSync(file)) writeFileSync(file, '');
    process.env.GIT_CONFIG_GLOBAL = file;
  }
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const deployKey = materializeCredential(opts.deployKey, 'books_deploy_key');
  const knownHosts = materializeCredential(opts.knownHosts, 'books_known_hosts');
  if (deployKey) {
    const known = knownHosts
      ? `-o UserKnownHostsFile=${quoteArg(knownHosts)} -o StrictHostKeyChecking=yes`
      : '-o StrictHostKeyChecking=accept-new';
    env.GIT_SSH_COMMAND = `ssh -i ${quoteArg(deployKey)} -o IdentitiesOnly=yes ${known}`;
  }
  return env;
}

function markSafe(dir: string, opts: GitOptions): void {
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
