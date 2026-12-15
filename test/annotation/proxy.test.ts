import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import pg from 'pg';

const repo = mkdtempSync(join(tmpdir(), 'annot-proxy-books-'));
const cache = mkdtempSync(join(tmpdir(), 'annot-proxy-cache-'));
execFileSync('git', ['init', '-b', 'main'], { cwd: repo });
execFileSync('git', ['config', 'user.email', 't@example.com'], { cwd: repo });
execFileSync('git', ['config', 'user.name', 'T'], { cwd: repo });
writeFileSync(join(repo, 'README.md'), 'proxy\n');
execFileSync('git', ['add', 'README.md'], { cwd: repo });
execFileSync('git', ['commit', '-m', 'init'], { cwd: repo });

const admin = new pg.Client({ connectionString: 'postgres://annot:annot@127.0.0.1:5432/postgres' });
await admin.connect();
await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'annot_proxy' AND pid <> pg_backend_pid()`);
await admin.query('DROP DATABASE IF EXISTS annot_proxy');
await admin.query('CREATE DATABASE annot_proxy OWNER annot');
await admin.end();

process.env.DATABASE_URL = 'postgres://annot:annot@127.0.0.1:5432/annot_proxy';
process.env.BOOKS_PATH = repo;
process.env.BOOKS_REMOTE = '';
process.env.BOOKS_BRANCH = 'main';
process.env.AUTH_MODE = 'proxy';
process.env.AUTH_ALLOWED_USERS = 'jrcligny';
process.env.AUTH_PROXY_USER_HEADER = 'X-Auth-Request-User';
process.env.NODE_ENV = 'test';
process.env.ANNOT_CACHE = cache;

const { handleRequest } = await import('../../src/modules/annotation/interface/http.ts');
const { closePool, resetDatabase } = await import('../../src/modules/annotation/infrastructure/db.ts');
const { config } = await import('../../src/config/config.ts');

const cfg = config();

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await handleRequest(
    new Request(`http://127.0.0.1${path}`, {
      method,
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body == null ? undefined : JSON.stringify(body),
    }),
    cfg,
  );
  const text = await response.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text, type: response.headers.get('content-type') || '' };
}

const user = { 'x-auth-request-user': 'jrcligny', 'x-auth-request-email': 'owner@example.com', 'x-annot-request': '1' };

test.before(async () => {
  await resetDatabase(cfg);
});

test.after(async () => {
  await closePool();
  rmSync(repo, { recursive: true, force: true });
  rmSync(cache, { recursive: true, force: true });
  const cleanup = new pg.Client({ connectionString: 'postgres://annot:annot@127.0.0.1:5432/postgres' });
  await cleanup.connect();
  await cleanup.query('DROP DATABASE IF EXISTS annot_proxy');
  await cleanup.end();
});

test('proxy header, health, and api keys', async () => {
  const live = await call('GET', '/healthz');
  assert.equal(live.status, 200);
  assert.equal(live.json.ok, true);
  const ready = await call('GET', '/readyz');
  assert.equal(ready.status, 200, ready.text);
  assert.equal(ready.json.checks.postgres, true);
  assert.equal(ready.json.checks.books, true);

  const missing = await call('GET', '/api/v1/whoami');
  assert.equal(missing.status, 401, missing.text);
  const stranger = await call('GET', '/api/v1/whoami', undefined, { 'x-auth-request-user': 'someone-else' });
  assert.equal(stranger.status, 403, stranger.text);
  const me = await call('GET', '/api/v1/whoami', undefined, user);
  assert.equal(me.status, 200, me.text);
  assert.equal(me.json.actor.id, 'jrcligny');
  assert.equal(me.json.role, 'reviewer');

  const mcpOpen = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(mcpOpen.status, 401, mcpOpen.text);

  const created = await call('POST', '/api/v1/keys', { name: 'grok', role: 'mcp' }, user);
  assert.equal(created.status, 201, created.text);
  assert.match(created.json.token, /^bks_[A-Za-z0-9_-]{43,}$/);
  const raw = Buffer.from(created.json.token.slice(4), 'base64url');
  assert.ok(raw.length >= 32);
  assert.equal(created.json.key.prefix, created.json.token.slice(0, 12));

  const listed = await call('GET', '/api/v1/keys', undefined, user);
  assert.equal(listed.status, 200);
  assert.equal(JSON.stringify(listed.json).includes(created.json.token), false);
  assert.equal(listed.json.keys[0].prefix, created.json.key.prefix);

  const tools = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: `Bearer ${created.json.token}` });
  assert.equal(tools.status, 200, tools.text);
  assert.equal(tools.json.result.tools.length, 7);

  const ci = await call('POST', '/api/v1/keys', { name: 'actions', role: 'ci' }, user);
  assert.equal(ci.status, 201, ci.text);
  const wrongRole = await call('POST', '/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { authorization: `Bearer ${ci.json.token}` });
  assert.equal(wrongRole.status, 403, wrongRole.text);

  const reconciled = await call('POST', '/api/v1/reconcile', {}, { authorization: `Bearer ${ci.json.token}` });
  assert.equal(reconciled.status, 200, reconciled.text);
  assert.equal(reconciled.json.first, true);

  const used = await call('GET', '/api/v1/keys', undefined, user);
  const ciRow = used.json.keys.find((row: { name: string }) => row.name === 'actions');
  assert.ok(ciRow.last_used_at);

  const revoked = await call('POST', `/api/v1/keys/${ci.json.key.id}/revoke`, {}, user);
  assert.equal(revoked.status, 200, revoked.text);
  assert.ok(revoked.json.key.revoked_at);
  const again = await call('POST', '/api/v1/reconcile', {}, { authorization: `Bearer ${ci.json.token}` });
  assert.equal(again.status, 401, again.text);

  const forged = await call('POST', '/api/v1/reconcile', {}, { authorization: 'Bearer bks_not-a-real-key-0123456789abcdef' });
  assert.equal(forged.status, 401);
});

test('api and mcp stay JSON when the client accepts HTML', async () => {
  const html = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
  const missing = await call('GET', '/api/v1/whoami', undefined, html);
  assert.equal(missing.status, 401);
  assert.match(missing.type, /application\/json/);
  assert.equal(missing.json.error.code, 'unauthorized');
  assert.equal(missing.text.includes('Session expirée'), false);
  assert.equal(missing.text.includes('<html'), false);

  const stranger = await call('GET', '/api/v1/whoami', undefined, { ...html, 'x-auth-request-user': '<b>nope</b>' });
  assert.equal(stranger.status, 403);
  assert.match(stranger.type, /application\/json/);
  assert.equal(stranger.json.error.code, 'forbidden');
  assert.equal(stranger.text.includes('Accès refusé'), false);
  assert.equal(stranger.text.includes('<b>'), false);

  const mcp = await call('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, html);
  assert.equal(mcp.status, 401);
  assert.match(mcp.type, /application\/json/);
  assert.equal(mcp.text.includes('Session expirée'), false);
  assert.equal(mcp.json.error.message, 'missing api key');
});
