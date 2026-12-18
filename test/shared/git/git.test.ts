import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { DEFAULT_BOOKS_REMOTE, ensureBooksCheckout, GitMirror } from '#shared/git';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function originWithCommit(root: string, message: string, body: string): { origin: string; work: string } {
  const origin = join(root, 'origin.git');
  const work = join(root, 'work');
  mkdirSync(work);
  git(work, ['init', '-b', 'main']);
  git(work, ['config', 'user.email', 't@example.com']);
  git(work, ['config', 'user.name', 'T']);
  writeFileSync(join(work, 'README.md'), body);
  git(work, ['add', 'README.md']);
  git(work, ['commit', '-m', message]);
  git(root, ['clone', '--bare', work, origin]);
  return { origin, work };
}

describe('books git', { concurrency: false }, () => {
test('default books remote is the public repository', () => {
  assert.equal(DEFAULT_BOOKS_REMOTE, 'https://github.com/jrcligny/ai-generated-books');
});

test('empty directory is cloned and reconcile moves to the remote tip', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-git-'));
  const cache = join(root, 'cache');
  mkdirSync(cache);
  delete process.env.GIT_CONFIG_GLOBAL;
  const { origin, work } = originWithCommit(root, 'one', 'one\n');
  const dest = join(root, 'checkout');
  mkdirSync(dest);
  const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n';
  assert.equal(ensureBooksCheckout({ path: dest, cacheDir: cache, branch: 'main', remote: origin, deployKey: key }), 'cloned');
  const mode = statSync(join(cache, 'books_deploy_key')).mode & 0o777;
  assert.equal(mode, 0o600);
  assert.match(readFileSync(join(cache, 'books_deploy_key'), 'utf8'), /BEGIN OPENSSH PRIVATE KEY/);

  writeFileSync(join(work, 'README.md'), 'two\n');
  git(work, ['add', 'README.md']);
  git(work, ['commit', '-m', 'two']);
  git(work, ['remote', 'add', 'origin', origin]);
  git(work, ['push', 'origin', 'main']);
  const mirror = new GitMirror({ path: dest, cacheDir: cache, branch: 'main', remote: origin });
  const tip = mirror.moveToTip();
  assert.equal(process.env.GIT_CONFIG_GLOBAL, undefined, 'the process environment is not changed');
  assert.match(readFileSync(join(cache, 'gitconfig'), 'utf8'), /safe/);
  const head = git(dest, ['rev-parse', 'HEAD']).trim();
  assert.equal(head, tip);
  assert.equal(readFileSync(join(dest, 'README.md'), 'utf8'), 'two\n');
  rmSync(root, { recursive: true, force: true });
});

test('a local checkout with no remote is not reset', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-local-'));
  delete process.env.GIT_CONFIG_GLOBAL;
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 't@example.com']);
  git(root, ['config', 'user.name', 'T']);
  writeFileSync(join(root, 'note.txt'), 'keep\n');
  git(root, ['add', 'note.txt']);
  git(root, ['commit', '-m', 'local']);
  const before = git(root, ['rev-parse', 'HEAD']).trim();
  const mirror = new GitMirror({ path: root, cacheDir: join(root, 'cache'), branch: 'main' });
  assert.equal(mirror.moveToTip(), before);
  assert.equal(readFileSync(join(root, 'note.txt'), 'utf8'), 'keep\n');
  rmSync(root, { recursive: true, force: true });
});

test('production refuses to clone over a non-empty directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-dirty-'));
  const cacheDir = mkdtempSync(join(tmpdir(), 'books-dirty-cache-'));
  writeFileSync(join(root, 'file.txt'), 'x');
  assert.throws(() => ensureBooksCheckout({ path: root, cacheDir, snapshotIfDirty: false }), /not a git checkout/);
  assert.equal(ensureBooksCheckout({ path: root, cacheDir, snapshotIfDirty: true, branch: 'main' }), 'snapshot');
  assert.equal(git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim(), 'main');
  rmSync(root, { recursive: true, force: true });
  rmSync(cacheDir, { recursive: true, force: true });
});

test('git reads its environment from the options, and a known_hosts value pins the host key', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-env-'));
  const cacheDir = join(root, 'cache');
  const userConfig = join(root, 'user.gitconfig');
  writeFileSync(userConfig, '');
  const { origin } = originWithCommit(root, 'one', 'one\n');
  const dest = join(root, 'checkout');
  const opts = { path: dest, cacheDir, branch: 'main', remote: origin, knownHosts: 'github.com ssh-ed25519 AAAA', deployKey: 'key', env: { ...process.env, GIT_CONFIG_GLOBAL: userConfig } };
  assert.equal(ensureBooksCheckout(opts), 'cloned');
  assert.match(readFileSync(userConfig, 'utf8'), /safe/, 'safe.directory goes to the configured global file');
  assert.equal(readFileSync(join(cacheDir, 'books_known_hosts'), 'utf8'), 'github.com ssh-ed25519 AAAA\n');
  assert.throws(() => new GitMirror({ ...opts, deployKey: '/does/not/exist' }), /books_deploy_key path does not exist/);
  const mirror = new GitMirror(opts);
  assert.equal(mirror.exists(mirror.tip(), 'README.md'), true);
  assert.equal(mirror.exists(mirror.tip(), 'missing.md'), false);
  assert.equal(mirror.show(mirror.tip(), 'missing.md'), null);
  assert.equal(mirror.isAncestor(mirror.tip()), true);
  rmSync(root, { recursive: true, force: true });
});

test('archive extracts a tree larger than the 1 MiB execFileSync buffer', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-archive-'));
  const cacheDir = join(root, 'cache');
  mkdirSync(cacheDir);
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 't@example.com']);
  git(root, ['config', 'user.name', 'T']);
  // Incompressible content, so the archive stays above 1.2 MiB.
  const blob = randomBytes(1400 * 1024);
  writeFileSync(join(root, 'big.bin'), blob);
  writeFileSync(join(root, 'README.md'), 'books\n');
  git(root, ['add', '-A']);
  git(root, ['commit', '-m', 'big']);
  const mirror = new GitMirror({ path: root, cacheDir, branch: 'main' });
  const sha = mirror.tip();
  const archiveSize = execFileSync('git', ['archive', sha], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).length;
  assert.ok(archiveSize > 1.2 * 1024 * 1024, `archive is ${archiveSize} bytes`);
  const dest = join(root, 'extracted');
  mirror.archive(sha, dest);
  assert.equal(readFileSync(join(dest, '.extracted'), 'utf8'), sha);
  assert.equal(readFileSync(join(dest, 'README.md'), 'utf8'), 'books\n');
  assert.ok(readFileSync(join(dest, 'big.bin')).equals(blob));
  rmSync(root, { recursive: true, force: true });
});
});
