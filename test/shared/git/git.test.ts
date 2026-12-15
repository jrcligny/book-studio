import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { DEFAULT_BOOKS_REMOTE, ensureBooksCheckout, GitMirror } from '../../../src/shared/git/git.ts';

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
  process.env.ANNOT_CACHE = cache;
  process.env.GIT_CONFIG_GLOBAL = '';
  delete process.env.GIT_CONFIG_GLOBAL;
  const { origin, work } = originWithCommit(root, 'one', 'one\n');
  const dest = join(root, 'checkout');
  mkdirSync(dest);
  const key = '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n';
  assert.equal(ensureBooksCheckout({ path: dest, branch: 'main', remote: origin, deployKey: key }), 'cloned');
  const mode = statSync(join(cache, 'books_deploy_key')).mode & 0o777;
  assert.equal(mode, 0o600);
  assert.match(readFileSync(join(cache, 'books_deploy_key'), 'utf8'), /BEGIN OPENSSH PRIVATE KEY/);

  writeFileSync(join(work, 'README.md'), 'two\n');
  git(work, ['add', 'README.md']);
  git(work, ['commit', '-m', 'two']);
  git(work, ['remote', 'add', 'origin', origin]);
  git(work, ['push', 'origin', 'main']);
  const mirror = new GitMirror({ path: dest, branch: 'main', remote: origin });
  const tip = mirror.moveToTip();
  const head = git(dest, ['rev-parse', 'HEAD']).trim();
  assert.equal(head, tip);
  assert.equal(readFileSync(join(dest, 'README.md'), 'utf8'), 'two\n');
  rmSync(root, { recursive: true, force: true });
});

test('a local checkout with no remote is not reset', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-local-'));
  process.env.ANNOT_CACHE = join(root, 'cache');
  delete process.env.GIT_CONFIG_GLOBAL;
  git(root, ['init', '-b', 'main']);
  git(root, ['config', 'user.email', 't@example.com']);
  git(root, ['config', 'user.name', 'T']);
  writeFileSync(join(root, 'note.txt'), 'keep\n');
  git(root, ['add', 'note.txt']);
  git(root, ['commit', '-m', 'local']);
  const before = git(root, ['rev-parse', 'HEAD']).trim();
  const mirror = new GitMirror({ path: root, branch: 'main' });
  assert.equal(mirror.moveToTip(), before);
  assert.equal(readFileSync(join(root, 'note.txt'), 'utf8'), 'keep\n');
  rmSync(root, { recursive: true, force: true });
});

test('production refuses to clone over a non-empty directory', () => {
  const root = mkdtempSync(join(tmpdir(), 'books-dirty-'));
  writeFileSync(join(root, 'file.txt'), 'x');
  assert.throws(() => ensureBooksCheckout({ path: root, snapshotIfDirty: false }), /not a git checkout/);
  assert.equal(ensureBooksCheckout({ path: root, snapshotIfDirty: true, branch: 'main' }), 'snapshot');
  assert.equal(git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim(), 'main');
  rmSync(root, { recursive: true, force: true });
});
});
