import { config as loadConfig, type AppConfig } from './config.ts';
import { authenticate, requireCsrf, type Principal } from './auth.ts';
import { ensureReady, getPool, withTx } from './db.ts';
import { HttpError, httpError } from './errors.ts';
import { createAnnotation, postEvent, recordVerdict, startBatch } from './actions.ts';
import { createApiKey, listApiKeys, revokeApiKey } from './keys.ts';
import { reconcile, repoStatus } from './reconcile.ts';
import { booksCheckoutReady, categoriesAt, mirrorOf, treeAt } from './books.ts';
import { eventsFor, exportEvents, getAnnotation, listAnnotations, type Projection } from './store.ts';
import { listBooks } from '@jrcligny/reader';

export function publicAnnotation(a: Projection) {
  return {
    annotation_id: a.annotationId,
    book: a.book,
    scope: a.scope,
    source: a.source,
    lang: a.lang,
    status: a.status,
    anchor_state: a.anchorState,
    anchor_method: a.anchorMethod,
    anchor_score: a.anchorScore,
    triage: a.triage,
    surrounding: a.surrounding,
    target: a.target,
    targets: a.targets,
    base_sha: a.baseSha,
    category: a.category,
    action: a.action,
    severity: a.severity,
    body: a.body,
    acceptance_criteria: a.acceptanceCriteria,
    suggested_text: a.suggestedText,
    style_rule: a.styleRule,
    tags: a.tags,
    resolution: a.resolution,
    supersedes: a.supersedes,
    created_at: a.createdAt,
    created_by: a.createdBy,
    last_seq: a.lastSeq,
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

async function readJson(request: Request): Promise<Record<string, any>> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new HttpError(415, 'invalid_input', 'content type must be application/json');
  }
  try {
    return await request.json();
  } catch {
    throw new HttpError(422, 'invalid_input', 'body is not JSON');
  }
}

export async function handleRequest(request: Request, cfg: AppConfig = loadConfig()): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (request.method === 'GET' && url.pathname === '/healthz') return json({ ok: true });
    if (request.method === 'GET' && url.pathname === '/readyz') return readiness(cfg);
    if (request.method === 'GET' && url.pathname === '/metrics') {
      await ensureReady(cfg);
      await authenticate(request, cfg);
      await getPool(cfg).query('SELECT 1');
      return new Response('annot_up 1\n', { headers: { 'content-type': 'text/plain' } });
    }
    if (url.pathname === '/mcp') return handleMcp(request, cfg);
    if (!url.pathname.startsWith('/api/v1/')) return json({ error: { code: 'not_found', message: 'not found' } }, 404);
    await ensureReady(cfg);
    const principal = await authenticate(request, cfg);
    requireCsrf(request, principal);
    return await route(request, url, principal, cfg);
  } catch (err) {
    const mapped = httpError(err);
    return json({ error: { code: mapped.code, message: mapped.message } }, mapped.status);
  }
}

async function readiness(cfg: AppConfig): Promise<Response> {
  let postgres = false;
  try {
    await ensureReady(cfg);
    await getPool(cfg).query('SELECT 1');
    postgres = true;
  } catch {
    postgres = false;
  }
  const books = booksCheckoutReady(cfg);
  const ok = postgres && books;
  return json({ ok, checks: { postgres, books } }, ok ? 200 : 503);
}

async function route(request: Request, url: URL, principal: Principal, cfg: AppConfig): Promise<Response> {
  const path = url.pathname;
  if (request.method === 'GET' && path === '/api/v1/whoami') {
    return json({ role: principal.role, actor: principal.actor, on_behalf_of: principal.onBehalfOf ?? null, channel: principal.channel });
  }
  if (request.method === 'GET' && path === '/api/v1/keys') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'manage_keys');
    return json({ keys: await listApiKeys(cfg) });
  }
  if (request.method === 'POST' && path === '/api/v1/keys') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'manage_keys');
    const body = await readJson(request);
    const created = await createApiKey(cfg, body);
    return json(created, 201);
  }
  const revokeKey = path.match(/^\/api\/v1\/keys\/(\d+)\/revoke$/);
  if (request.method === 'POST' && revokeKey) {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'manage_keys');
    return json({ key: await revokeApiKey(cfg, Number(revokeKey[1])) });
  }
  if (request.method === 'GET' && path === '/api/v1/repo') {
    return json(await withTx((c) => repoStatus(c, cfg)));
  }
  if (request.method === 'POST' && path === '/api/v1/reconcile') {
    const body = await readJson(request);
    return json(await withTx((c) => reconcile(c, cfg, principal, body)));
  }
  if (request.method === 'GET' && path === '/api/v1/books') {
    const root = treeAt(cfg, mirrorOf(cfg).tip());
    return json({ books: listBooks(root).map((b) => ({ id: b.id, title: b.title, dir: b.dir, status: b.status })) });
  }
  const categories = path.match(/^\/api\/v1\/books\/([^/]+)\/categories$/);
  if (request.method === 'GET' && categories) {
    const root = treeAt(cfg, mirrorOf(cfg).tip());
    return json({ categories: categoriesAt(root, decodeURIComponent(categories[1])) });
  }
  if (request.method === 'GET' && path === '/api/v1/annotations/export.jsonl') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'export');
    const result = await withTx(async (c) => {
      const { ensureRepo } = await import('./store.ts');
      const repo = await ensureRepo(c, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
      return exportEvents(c, { ...filterOf(url, cfg, principal), repoId: repo.id });
    });
    return new Response(result.jsonl, {
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'x-annot-lines': String(result.lineCount),
        'x-annot-max-seq': String(result.maxSeq),
        ...(result.nextCursor ? { 'x-annot-next-cursor': result.nextCursor } : {}),
      },
    });
  }
  if (request.method === 'GET' && path === '/api/v1/triage') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'read');
    const items = await withTx(async (c) => {
      const repo = await import('./store.ts').then((m) => m.ensureRepo(c, cfg.booksOwner, cfg.booksName, cfg.booksBranch));
      const res = await c.query(
        `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND triage <> 'none' AND status IN ('open', 'in_progress') ORDER BY last_seq DESC`,
        [repo.id],
      );
      const { listAnnotations: _unused, ...rest } = { list: res.rows };
      void rest;
      const mapped = [];
      for (const row of res.rows) {
        const ann = await getAnnotation(c, row.annotation_id);
        if (ann) mapped.push(publicAnnotation(ann));
      }
      return mapped;
    });
    return json({ annotations: items });
  }
  if (request.method === 'GET' && path === '/api/v1/verdicts') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'read');
    const items = await withTx(async (c) => {
      const res = await c.query(
        `SELECT a.annotation_id FROM annotation.annotations a
         WHERE EXISTS (SELECT 1 FROM annotation.events e WHERE e.annotation_id = a.annotation_id AND e.payload ? 'verdict')
           AND NOT EXISTS (
             SELECT 1 FROM annotation.events h
             WHERE h.annotation_id = a.annotation_id
               AND h.payload->'actor'->>'kind' = 'human'
               AND h.payload->>'type' IN ('commented', 'resolved', 'status_changed', 'triaged', 'reopened', 'recategorized')
               AND h.seq > (SELECT max(v.seq) FROM annotation.events v WHERE v.annotation_id = a.annotation_id AND v.payload ? 'verdict')
           )
         ORDER BY a.last_seq DESC`,
      );
      const mapped = [];
      for (const row of res.rows) {
        const ann = await getAnnotation(c, row.annotation_id);
        if (!ann) continue;
        const events = await eventsFor(c, ann.annotationId);
        const verdict = [...events].reverse().find((e) => e.payload.verdict);
        mapped.push({ annotation: publicAnnotation(ann), verdict: verdict?.payload ?? null });
      }
      return mapped;
    });
    return json({ verdicts: items });
  }
  if (path === '/api/v1/annotations' && request.method === 'GET') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'read');
    const page = await withTx(async (c) => {
      const { ensureRepo } = await import('./store.ts');
      const repo = await ensureRepo(c, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
      return listAnnotations(c, { ...filterOf(url, cfg, principal), repoId: repo.id });
    });
    return json({ annotations: page.items.map(publicAnnotation), next_cursor: page.nextCursor });
  }
  if (path === '/api/v1/annotations' && request.method === 'POST') {
    const body = await readJson(request);
    const created = await withTx((c) => createAnnotation(c, cfg, principal, body));
    return json({ annotation: publicAnnotation(created) }, 201);
  }
  if (path === '/api/v1/batches' && request.method === 'POST') {
    const body = await readJson(request);
    const result = await withTx((c) => startBatch(c, cfg, principal, body.annotation_ids ?? [], body.request_id));
    return json(result, result.batch_id ? 201 : 200);
  }
  const one = path.match(/^\/api\/v1\/annotations\/([^/]+)$/);
  if (one && request.method === 'GET') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'read');
    const ann = await withTx((c) => getAnnotation(c, decodeURIComponent(one[1])));
    if (!ann) throw new HttpError(404, 'not_found', 'annotation not found');
    return json({ annotation: publicAnnotation(ann) });
  }
  const ev = path.match(/^\/api\/v1\/annotations\/([^/]+)\/events$/);
  if (ev && request.method === 'GET') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'read');
    const id = decodeURIComponent(ev[1]);
    const events = await withTx(async (c) => {
      const ann = await getAnnotation(c, id);
      if (!ann) throw new HttpError(404, 'not_found', 'annotation not found');
      return eventsFor(c, id);
    });
    return json({ events });
  }
  if (ev && request.method === 'POST') {
    const body = await readJson(request);
    const id = decodeURIComponent(ev[1]);
    const result = await withTx((c) => postEvent(c, cfg, principal, id, body));
    return json({ event_id: result.eventId, seq: result.seq, annotation: publicAnnotation(result.annotation) }, 201);
  }
  throw new HttpError(404, 'not_found', 'not found');
}

function filterOf(url: URL, _cfg: AppConfig, _principal: Principal) {
  const n = Number(url.searchParams.get('limit') || '50');
  return {
    repoId: 0,
    book: url.searchParams.get('book') || undefined,
    chapter: url.searchParams.get('chapter') || undefined,
    status: url.searchParams.get('status') || undefined,
    category: url.searchParams.get('category') || undefined,
    triage: url.searchParams.get('triage') || undefined,
    anchorState: url.searchParams.get('anchor_state') || undefined,
    limit: Math.min(500, Math.max(1, Number.isFinite(n) ? n : 50)),
    cursor: url.searchParams.get('cursor') || undefined,
  };
}

async function handleMcp(request: Request, cfg: AppConfig): Promise<Response> {
  if (request.method === 'GET' || request.method === 'DELETE') {
    return json({ jsonrpc: '2.0', error: { code: -32000, message: 'method not allowed' }, id: null }, 405);
  }
  if (request.method !== 'POST') return json({ error: { code: 'not_found', message: 'not found' } }, 404);
  await ensureReady(cfg);
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: '2.0', error: { code: -32700, message: 'parse error' }, id: null }, 400);
  }
  const id = body.id ?? null;
  if (body.method?.startsWith('notifications/')) return new Response(null, { status: 202 });
  try {
    const principal = await authenticate(request, cfg);
    if (body.method === 'initialize') {
      return json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'book-studio', version: '0.1.0' },
          instructions: 'Record verdicts and comments. Resolution and triage stay with the human reviewer in book-studio.',
        },
      });
    }
    if (body.method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools: toolList() } });
    if (body.method === 'tools/call') {
      const result = await callTool(principal, cfg, body.params ?? {});
      return json({ jsonrpc: '2.0', id, result });
    }
    return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } }, 400);
  } catch (err) {
    const mapped = httpError(err);
    return json({ jsonrpc: '2.0', id, error: { code: mapped.status === 403 ? -32003 : -32000, message: mapped.message } }, mapped.status);
  }
}

function toolList() {
  const obj = { type: 'object', additionalProperties: false };
  return [
    { name: 'list_annotations', description: 'List annotation projections. Never includes audit identity.', inputSchema: { ...obj, properties: { book: { type: 'string' }, chapter: { type: 'string' }, status: { type: 'string' }, category: { type: 'string' }, triage: { type: 'string' }, anchor_state: { type: 'string' }, limit: { type: 'integer' }, cursor: { type: 'string' } } } },
    { name: 'get_annotation', description: 'One annotation and its event thread.', inputSchema: { ...obj, properties: { annotation_id: { type: 'string' } }, required: ['annotation_id'] } },
    { name: 'get_passage', description: 'The chapter source at the annotation base SHA, with the anchored range when it is a passage.', inputSchema: { ...obj, properties: { annotation_id: { type: 'string' } }, required: ['annotation_id'] } },
    { name: 'export_jsonl', description: 'Canonical JSONL of events for the filter. Audit identity is absent.', inputSchema: { ...obj, properties: { book: { type: 'string' }, limit: { type: 'integer' }, cursor: { type: 'string' } } } },
    { name: 'record_verdict', description: 'Append a commented event with a verdict. Does not resolve the annotation.', inputSchema: { ...obj, properties: { annotation_id: { type: 'string' }, verdict: { type: 'string' }, body: { type: 'string' }, batch_id: { type: 'string' }, commit_sha: { type: 'string' }, proposed_resolved_in_sha: { type: 'string' }, pr: { type: 'integer' }, pr_url: { type: 'string' }, request_id: { type: 'string' }, expected_seq: { type: 'integer' } }, required: ['annotation_id', 'verdict', 'body'] } },
    { name: 'add_comment', description: 'Append a commented event. A human dismisses a verdict by commenting; an AI cannot.', inputSchema: { ...obj, properties: { annotation_id: { type: 'string' }, body: { type: 'string' }, reply_to: { type: 'string' }, pr: { type: 'integer' }, pr_url: { type: 'string' }, request_id: { type: 'string' } }, required: ['annotation_id', 'body'] } },
    { name: 'start_batch', description: 'Move a coherent set of open, exactly anchored annotations to in_progress.', inputSchema: { ...obj, properties: { annotation_ids: { type: 'array', items: { type: 'string' } }, request_id: { type: 'string' } }, required: ['annotation_ids'] } },
  ];
}

async function callTool(principal: Principal, cfg: AppConfig, params: { name?: string; arguments?: Record<string, any> }) {
  const name = params.name;
  const args = params.arguments ?? {};
  const text = async (value: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
  if (name === 'list_annotations') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'read');
    const page = await withTx(async (c) => {
      const { ensureRepo } = await import('./store.ts');
      const repo = await ensureRepo(c, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
      return listAnnotations(c, {
        repoId: repo.id,
        book: args.book,
        chapter: args.chapter,
        status: args.status,
        category: args.category,
        triage: args.triage,
        anchorState: args.anchor_state,
        limit: Math.min(200, args.limit ?? 50),
        cursor: args.cursor,
      });
    });
    return text({ annotations: page.items.map(publicAnnotation), next_cursor: page.nextCursor });
  }
  if (name === 'get_annotation') {
    const found = await withTx(async (c) => {
      const ann = await getAnnotation(c, args.annotation_id);
      if (!ann) throw new HttpError(404, 'not_found', 'annotation not found');
      return { annotation: publicAnnotation(ann), events: await eventsFor(c, ann.annotationId) };
    });
    return text(found);
  }
  if (name === 'get_passage') {
    const found = await withTx(async (c) => {
      const ann = await getAnnotation(c, args.annotation_id);
      if (!ann) throw new HttpError(404, 'not_found', 'annotation not found');
      if (!ann.source || !ann.baseSha) return { annotation_id: ann.annotationId, source: null, text: null };
      const { readSource, locate } = await import('./books.ts');
      const sourceText = readSource(cfg, ann.baseSha, ann.source);
      const quote = (ann.target?.selector as { quote?: { exact: string; prefix?: string; suffix?: string } } | undefined)?.quote;
      const located = quote ? locate(sourceText, quote) : null;
      return { annotation_id: ann.annotationId, source: ann.source, base_sha: ann.baseSha, start: located?.start ?? null, end: located?.end ?? null, text: sourceText };
    });
    return text(found);
  }
  if (name === 'export_jsonl') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'export');
    const result = await withTx(async (c) => {
      const { ensureRepo } = await import('./store.ts');
      const repo = await ensureRepo(c, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
      return exportEvents(c, { repoId: repo.id, book: args.book, limit: args.limit ?? 500, cursor: args.cursor });
    });
    return text(result);
  }
  if (name === 'record_verdict') {
    const result = await withTx((c) => recordVerdict(c, cfg, principal, { ...args, justification: args.body }));
    return text({ event_id: result.eventId, seq: result.seq, status: result.annotation.status, annotation_id: result.annotation.annotationId });
  }
  if (name === 'add_comment') {
    const { authorize } = await import('./auth.ts');
    authorize(principal, 'commented');
    const result = await withTx((c) => postEvent(c, cfg, principal, args.annotation_id, { type: 'commented', ...args }));
    return text({ event_id: result.eventId, seq: result.seq, status: result.annotation.status });
  }
  if (name === 'start_batch') {
    const result = await withTx((c) => startBatch(c, cfg, principal, args.annotation_ids ?? [], args.request_id));
    return text(result);
  }
  throw new HttpError(422, 'invalid_input', `unknown tool ${name}`);
}
