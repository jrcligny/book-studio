import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';

const root = new URL('../../', import.meta.url).pathname;
const baseUrl = process.env.DATABASE_URL || 'postgres://annot:annot@127.0.0.1:5432/annot';
const dbName = 'annot_home_page_test';
const work = mkdtempSync(join(tmpdir(), 'home-books-'));

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

function booksRepo(name: string, withBooks: boolean): string {
  const dir = join(work, name);
  if (withBooks) cpSync(join(root, 'fixtures/books'), dir, { recursive: true });
  else execFileSync('mkdir', ['-p', dir]);
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 't@example.com']);
  git(dir, ['config', 'user.name', 'T']);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '--allow-empty', '-m', 'books']);
  return dir;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });
}

interface Served {
  status: number;
  body: string;
  log: string;
}

async function serveHome(booksPath: string, cacheDir: string): Promise<Served> {
  const port = await freePort();
  const db = new URL(baseUrl);
  db.pathname = '/' + dbName;
  const child: ChildProcess = spawn(process.execPath, ['--experimental-strip-types', 'serve.ts'], {
    cwd: root,
    env: {
      ...process.env,
      BOOKS_PATH: booksPath,
      BOOKS_BRANCH: 'main',
      ANNOT_CACHE: cacheDir,
      DATABASE_URL: db.toString(),
      AUTH_MODE: 'dev',
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout?.on('data', (c) => (log += c));
  child.stderr?.on('data', (c) => (log += c));
  try {
    const deadline = Date.now() + 30000;
    for (;;) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/`, { headers: { accept: 'text/html' } });
        return { status: res.status, body: await res.text(), log };
      } catch (err) {
        if (Date.now() > deadline || child.exitCode !== null) throw new Error(`server did not start: ${log} ${String(err)}`);
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  } finally {
    child.kill('SIGTERM');
  }
}

before(async () => {
  if (!existsSync(join(root, 'dist/server/entry.mjs'))) execFileSync('npx', ['astro', 'build'], { cwd: root, stdio: 'ignore' });
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
});

after(async () => {
  const admin = new pg.Client({ connectionString: baseUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.end();
  rmSync(work, { recursive: true, force: true });
});

test('home page lists the books of a repository with books', async () => {
  const repo = booksRepo('with-books', true);
  const cache = mkdtempSync(join(work, 'cache-'));
  const res = await serveHome(repo, cache);
  assert.equal(res.status, 200, res.log);
  assert.doesNotMatch(res.body, /No books at the default-branch tip/);
  assert.doesNotMatch(res.body, /Could not load the books/);
});

test('home page shows the empty state when the repository genuinely has no books', async () => {
  const repo = booksRepo('empty', false);
  const cache = mkdtempSync(join(work, 'cache-'));
  const res = await serveHome(repo, cache);
  assert.equal(res.status, 200, res.log);
  assert.match(res.body, /No books at the default-branch tip/);
});

test('home page returns 500 and logs when the books cannot be extracted', async () => {
  const repo = booksRepo('broken', true);
  const cache = mkdtempSync(join(work, 'cache-'));
  // The extraction directory for the tip cannot be created: a file sits where it must be a directory.
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  writeFileSync(join(cache, sha), 'not a directory');
  const res = await serveHome(repo, cache);
  assert.equal(res.status, 500, res.log);
  assert.match(res.body, /Could not load the books/);
  assert.doesNotMatch(res.body, /No books at the default-branch tip/);
  assert.match(res.log, /"message":"failed to load books"/);
  assert.match(res.log, /EEXIST/);
});
