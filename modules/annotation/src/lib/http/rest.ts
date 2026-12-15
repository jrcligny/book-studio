import { listBooks } from '@jrcligny/reader';
import { authorize, type Principal } from '../auth.ts';
import { categoriesAt, mirrorOf, treeAt } from '../books.ts';
import type { AppConfig } from '../config.ts';
import { withTx } from '../db.ts';
import { NotFound } from '../errors.ts';
import { createApiKey, listApiKeys, revokeApiKey } from '../keys.ts';
import { reconcile, repoStatus } from '../reconcile.ts';
import { ensureRepo, eventsFor, getAnnotation, projectionFromRow } from '../store.ts';
import { appendEvent, batch, create, exportPage, listPage } from './cases.ts';
import { filterOf, json, publicAnnotation, readJson, strList } from './codec.ts';

interface RouteCtx {
  request: Request;
  url: URL;
  principal: Principal;
  cfg: AppConfig;
  match: RegExpMatchArray;
}

interface Route {
  method: string;
  pattern: RegExp;
  handle: (ctx: RouteCtx) => Promise<Response>;
}

const ROUTES: Route[] = [
  { method: 'GET', pattern: /^\/api\/v1\/whoami$/, handle: whoami },
  { method: 'GET', pattern: /^\/api\/v1\/keys$/, handle: listKeys },
  { method: 'POST', pattern: /^\/api\/v1\/keys$/, handle: postKey },
  { method: 'POST', pattern: /^\/api\/v1\/keys\/(\d+)\/revoke$/, handle: revokeKey },
  { method: 'GET', pattern: /^\/api\/v1\/repo$/, handle: repo },
  { method: 'POST', pattern: /^\/api\/v1\/reconcile$/, handle: postReconcile },
  { method: 'GET', pattern: /^\/api\/v1\/books$/, handle: books },
  { method: 'GET', pattern: /^\/api\/v1\/books\/([^/]+)\/categories$/, handle: categories },
  { method: 'GET', pattern: /^\/api\/v1\/annotations\/export\.jsonl$/, handle: exportJsonl },
  { method: 'GET', pattern: /^\/api\/v1\/triage$/, handle: triage },
  { method: 'GET', pattern: /^\/api\/v1\/verdicts$/, handle: verdicts },
  { method: 'GET', pattern: /^\/api\/v1\/annotations$/, handle: list },
  { method: 'POST', pattern: /^\/api\/v1\/annotations$/, handle: postAnnotation },
  { method: 'POST', pattern: /^\/api\/v1\/batches$/, handle: postBatch },
  { method: 'GET', pattern: /^\/api\/v1\/annotations\/([^/]+)$/, handle: one },
  { method: 'GET', pattern: /^\/api\/v1\/annotations\/([^/]+)\/events$/, handle: listEvents },
  { method: 'POST', pattern: /^\/api\/v1\/annotations\/([^/]+)\/events$/, handle: postEvents },
];

export async function route(request: Request, url: URL, principal: Principal, cfg: AppConfig): Promise<Response> {
  for (const entry of ROUTES) {
    if (entry.method !== request.method) continue;
    const match = url.pathname.match(entry.pattern);
    if (!match) continue;
    return entry.handle({ request, url, principal, cfg, match });
  }
  throw new NotFound('not found');
}

function whoami(ctx: RouteCtx): Promise<Response> {
  const { principal } = ctx;
  const body = { role: principal.role, actor: principal.actor, on_behalf_of: principal.onBehalfOf ?? null, channel: principal.channel };
  return Promise.resolve(json(body));
}

async function listKeys(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'manage_keys');
  return json({ keys: await listApiKeys(ctx.cfg) });
}

async function postKey(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'manage_keys');
  return json(await createApiKey(ctx.cfg, await readJson(ctx.request)), 201);
}

async function revokeKey(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'manage_keys');
  return json({ key: await revokeApiKey(ctx.cfg, Number(ctx.match[1])) });
}

function repo(ctx: RouteCtx): Promise<Response> {
  return withTx((client) => repoStatus(client, ctx.cfg)).then((status) => json(status));
}

async function postReconcile(ctx: RouteCtx): Promise<Response> {
  const body = await readJson(ctx.request);
  return json(await withTx((client) => reconcile(client, ctx.cfg, ctx.principal, body)));
}

function books(ctx: RouteCtx): Promise<Response> {
  const root = treeAt(ctx.cfg, mirrorOf(ctx.cfg).tip());
  const items = listBooks(root).map((book) => ({ id: book.id, title: book.title, dir: book.dir, status: book.status }));
  return Promise.resolve(json({ books: items }));
}

function categories(ctx: RouteCtx): Promise<Response> {
  const root = treeAt(ctx.cfg, mirrorOf(ctx.cfg).tip());
  return Promise.resolve(json({ categories: categoriesAt(root, decodeURIComponent(ctx.match[1])) }));
}

async function exportJsonl(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'export');
  const result = await exportPage(ctx.cfg, filterOf(ctx.url));
  return new Response(result.jsonl, {
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'x-annot-lines': String(result.lineCount),
      'x-annot-max-seq': String(result.maxSeq),
      ...(result.nextCursor ? { 'x-annot-next-cursor': result.nextCursor } : {}),
    },
  });
}

async function triage(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'read');
  const items = await withTx(async (client) => {
    const repo = await ensureRepo(client, ctx.cfg.booksOwner, ctx.cfg.booksName, ctx.cfg.booksBranch);
    const res = await client.query(
      `SELECT * FROM annotation.annotations WHERE repo_id = $1 AND triage <> 'none' AND status IN ('open', 'in_progress') ORDER BY last_seq DESC`,
      [repo.id],
    );
    return res.rows.map((row) => publicAnnotation(projectionFromRow(row)));
  });
  return json({ annotations: items });
}

async function verdicts(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'read');
  const items = await withTx(async (client) => {
    const res = await client.query(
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
    return mapVerdicts(client, res.rows);
  });
  return json({ verdicts: items });
}

async function mapVerdicts(client: Parameters<Parameters<typeof withTx>[0]>[0], rows: { annotation_id: string }[]): Promise<{ annotation: ReturnType<typeof publicAnnotation>; verdict: unknown }[]> {
  const mapped = [];
  for (const row of rows) {
    const ann = await getAnnotation(client, row.annotation_id);
    if (!ann) continue;
    const events = await eventsFor(client, ann.annotationId);
    const verdict = [...events].reverse().find((event) => event.payload.verdict);
    mapped.push({ annotation: publicAnnotation(ann), verdict: verdict?.payload ?? null });
  }
  return mapped;
}

async function list(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'read');
  const page = await listPage(ctx.cfg, filterOf(ctx.url));
  return json({ annotations: page.items.map(publicAnnotation), next_cursor: page.nextCursor });
}

async function postAnnotation(ctx: RouteCtx): Promise<Response> {
  const created = await create(ctx.cfg, ctx.principal, await readJson(ctx.request));
  return json({ annotation: publicAnnotation(created) }, 201);
}

async function postBatch(ctx: RouteCtx): Promise<Response> {
  const body = await readJson(ctx.request);
  const result = await batch(ctx.cfg, ctx.principal, strList(body.annotation_ids), typeof body.request_id === 'string' ? body.request_id : undefined);
  return json(result, result.batch_id ? 201 : 200);
}

async function one(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'read');
  const ann = await withTx((client) => getAnnotation(client, decodeURIComponent(ctx.match[1])));
  if (!ann) throw new NotFound('annotation not found');
  return json({ annotation: publicAnnotation(ann) });
}

async function listEvents(ctx: RouteCtx): Promise<Response> {
  authorize(ctx.principal, 'read');
  const id = decodeURIComponent(ctx.match[1]);
  const events = await withTx(async (client) => {
    const ann = await getAnnotation(client, id);
    if (!ann) throw new NotFound('annotation not found');
    return eventsFor(client, id);
  });
  return json({ events });
}

async function postEvents(ctx: RouteCtx): Promise<Response> {
  const id = decodeURIComponent(ctx.match[1]);
  const result = await appendEvent(ctx.cfg, ctx.principal, id, await readJson(ctx.request));
  return json({ event_id: result.eventId, seq: result.seq, annotation: publicAnnotation(result.annotation) }, 201);
}
