import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const repo = mkdtempSync(join(tmpdir(), 'annot-books-'));
const cache = mkdtempSync(join(tmpdir(), 'annot-cache-'));
cpSync(new URL('../../fixtures/books/', import.meta.url), repo, { recursive: true });
execFileSync('git', ['init', '-b', 'main'], { cwd: repo });
execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });

function commit(message: string): string {
  execFileSync('git', ['add', '-A'], { cwd: repo });
  execFileSync('git', ['commit', '-m', message], { cwd: repo });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
}

const chapterPath = join(repo, 'echantillon/02-tirage.md');
const original = readFileSync(chapterPath, 'utf8');
const exact = 'Cette préférence locale peut conduire à des textes ternes et répétitifs.';
const start = Array.from(original).join('').indexOf(exact);
const end = start + Array.from(exact).length;
commit('initial chapter');

process.env.BOOKS_PATH = repo;
process.env.BOOKS_BRANCH = 'main';
process.env.BOOKS_OWNER = 'jrcligny';
process.env.BOOKS_NAME = 'ai-generated-books';
process.env.AUTH_MODE = 'dev';
process.env.NODE_ENV = 'test';
process.env.ANNOT_CACHE = cache;
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://annot:annot@127.0.0.1:5432/annot';

const { handleRequest } = await import('../../src/modules/annotation/interface/http.ts');
const { resetDatabase, closePool, getPool } = await import('../../src/modules/annotation/infrastructure/db.ts');
const { config } = await import('../../src/config/config.ts');
const { clearTreeCache } = await import('../../src/modules/annotation/infrastructure/books.ts');
const cfg = config();

let server: Server;
let port = 0;

function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; text: string }> {
  const data = body == null ? null : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          'x-annot-request': '1',
          ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: any = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode ?? 0, json, text });
        });
      },
    );
    req.setTimeout(15000, () => {
      req.destroy(new Error(`timeout ${method} ${path}`));
    });
    req.on('error', reject);
    req.end(data ?? undefined);
  });
}

test.before(async () => {
  clearTreeCache();
  await resetDatabase(cfg);
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk as Buffer));
    req.on('end', () => {
      void (async () => {
        try {
          const raw = Buffer.concat(chunks);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (Array.isArray(value)) headers.set(key, value.join(', '));
            else if (value) headers.set(key, value);
          }
          const request = new Request(`http://127.0.0.1${req.url}`, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : raw,
          });
          const response = await handleRequest(request, cfg);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          res.statusCode = 500;
          res.end((err as Error).stack || String(err));
        }
      })();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
});

test.after(async () => {
  server?.close();
  await closePool();
  rmSync(repo, { recursive: true, force: true });
  rmSync(cache, { recursive: true, force: true });
});

test.describe('annotation lifecycle', { concurrency: false }, () => {
let id = '';
let edited = '';

test('the first reconcile reports an empty checkout', async () => {
  const first = await call('POST', '/api/v1/reconcile', {});
  assert.equal(first.status, 200, first.text);
  assert.equal(first.json.first, true);
});

test('a passage annotation is created and listed', async () => {
  const created = await call('POST', '/api/v1/annotations', {
    source: 'echantillon/02-tirage.md',
    scope: 'passage',
    start,
    end,
    category: 'clarify',
    action: 'rewrite',
    severity: 'major',
    body: '« Textes ternes » est opaque : dire que le choix du jeton le plus probable se répète.',
  });
  assert.equal(created.status, 201, created.text);
  id = created.json.annotation.annotation_id;
  assert.equal(created.json.annotation.anchor_state, 'exact');
  assert.equal(created.json.annotation.status, 'open');
  assert.equal(created.json.annotation.target.selector.quote.exact, exact);
  assert.equal(created.json.annotation.book, 'echantillon');

  const listed = await call('GET', '/api/v1/annotations?book=echantillon');
  assert.equal(listed.status, 200);
  assert.equal(listed.json.annotations.length, 1);
});

test('a planning file is not annotatable', async () => {
  const plan = await call('POST', '/api/v1/annotations', {
    source: 'echantillon/PLAN.md',
    scope: 'chapter',
    category: 'structure',
    action: 'move',
    severity: 'minor',
    body: 'Le plan ne se commente pas ici.',
  });
  assert.equal(plan.status, 422, plan.text);
});

test('reconcile re-anchors a drifted passage and triage keeps it', async () => {
  writeFileSync(chapterPath, original.replace('ternes et répétitifs', 'plats et répétitifs'));
  edited = commit('edit the annotated sentence');
  clearTreeCache();
  const second = await call('POST', '/api/v1/reconcile', {
    pr: 7,
    pr_url: 'https://github.com/jrcligny/ai-generated-books/pull/7',
    merge_sha: edited,
    merged_by: 'jrcligny',
  });
  assert.equal(second.status, 200, second.text);
  assert.equal(second.json.reanchored, 1);
  assert.equal(second.json.merged_pull_requests, 1);

  const drifted = await call('GET', `/api/v1/annotations/${id}`);
  assert.equal(drifted.json.annotation.anchor_state, 'drifted', JSON.stringify(drifted.json.annotation));
  assert.equal(drifted.json.annotation.triage, 'needed');
  assert.equal(drifted.json.annotation.status, 'open');
  assert.match(drifted.json.annotation.target.selector.quote.exact, /plats et répétitifs/);

  const queue = await call('GET', '/api/v1/triage');
  assert.equal(queue.json.annotations.length, 1);

  const kept = await call('POST', `/api/v1/annotations/${id}/events`, {
    type: 'triaged',
    decision: 'keep',
    note: 'La remarque tient encore.',
  });
  assert.equal(kept.status, 201, kept.text);
  assert.equal(kept.json.annotation.triage, 'none');
  assert.equal(kept.json.annotation.anchor_state, 'exact');
  assert.equal(kept.json.annotation.status, 'open');
});

test('an AI verdict does not resolve, and a human resolve does', async () => {
  const verdict = await call('POST', '/mcp', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'record_verdict',
      arguments: { annotation_id: id, verdict: 'addressed', body: 'La phrase dit maintenant que le choix se répète.', proposed_resolved_in_sha: edited },
    },
  }, { 'x-annot-dev-role': 'ai-writer' });
  assert.equal(verdict.status, 200, verdict.text);
  const verdictBody = JSON.parse(verdict.json.result.content[0].text);
  assert.equal(verdictBody.status, 'open');

  const waiting = await call('GET', '/api/v1/verdicts');
  assert.equal(waiting.json.verdicts.length, 1);

  const aiResolve = await call('POST', `/api/v1/annotations/${id}/events`, {
    type: 'resolved',
    resolution_type: 'fixed',
    resolved_in_sha: edited,
  }, { 'x-annot-dev-role': 'ai-writer' });
  assert.equal(aiResolve.status, 403, aiResolve.text);

  const resolved = await call('POST', `/api/v1/annotations/${id}/events`, {
    type: 'resolved',
    resolution_type: 'fixed',
    resolved_in_sha: edited,
    pr: 7,
    pr_url: 'https://github.com/jrcligny/ai-generated-books/pull/7',
  });
  assert.equal(resolved.status, 201, resolved.text);
  assert.equal(resolved.json.annotation.status, 'resolved');

  const gone = await call('GET', '/api/v1/verdicts');
  assert.equal(gone.json.verdicts.length, 0);
});

test('reconcile leaves a resolved annotation resolved', async () => {
  writeFileSync(join(repo, 'echantillon/README.md'), readFileSync(join(repo, 'echantillon/README.md'), 'utf8') + '\n');
  const merged = commit('touch readme');
  clearTreeCache();
  const third = await call('POST', '/api/v1/reconcile', { pr: 8, merge_sha: merged, pr_url: 'https://github.com/jrcligny/ai-generated-books/pull/8' });
  assert.equal(third.status, 200, third.text);
  const still = await call('GET', `/api/v1/annotations/${id}`);
  assert.equal(still.json.annotation.status, 'resolved');
});

test('a stale expected_seq conflicts and events stay append-only', async () => {
  const conflict = await call('POST', `/api/v1/annotations/${id}/events`, {
    type: 'commented',
    body: 'trop tard pour cette séquence',
    expected_seq: 1,
  });
  assert.equal(conflict.status, 409, conflict.text);
  await assert.rejects(getPool(cfg).query(`UPDATE annotation.events SET principal = 'nope'`), /append-only/);
});

test('cross-origin reconcile is refused and the same host is accepted', async () => {
  const forged = await call('POST', '/api/v1/reconcile', {}, { origin: 'http://evil.example' });
  assert.equal(forged.status, 403);
  const sameHost = await call('POST', '/api/v1/reconcile', {}, { origin: `http://127.0.0.1:${port}` });
  assert.equal(sameHost.status, 200, sameHost.text);
});
test('books, categories, and the book and chapter views come from the catalog', async () => {
  const listed = await call('GET', '/api/v1/books');
  assert.equal(listed.status, 200, listed.text);
  assert.ok(listed.json.books.some((b: { id: string }) => b.id === 'echantillon'));
  const cats = await call('GET', '/api/v1/books/echantillon/categories');
  assert.equal(cats.status, 200, cats.text);
  assert.ok(cats.json.categories.some((c: { id: string; label: string; color: string }) => c.id === 'example' && c.label && c.color));
  const { bookView, chapterView } = await import('../../src/modules/annotation/interface/view.ts');
  const view = await bookView('echantillon', cfg);
  assert.equal(view.book?.id, 'echantillon');
  assert.ok(view.chapters.some((c) => c.file === '02-tirage.md'));
  const missing = await bookView('nope', cfg);
  assert.equal(missing.book, null);
  const piece = view.chapters.find((c) => c.file === '02-tirage.md')!;
  const chapter = await chapterView('echantillon', piece.id, cfg);
  assert.ok(chapter);
  assert.equal(chapter.sourcePath, 'echantillon/02-tirage.md');
  assert.ok(chapter.items.length > 0);
});
});
