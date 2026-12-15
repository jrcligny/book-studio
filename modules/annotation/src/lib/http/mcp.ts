import { authenticate, authorize, type Principal } from '../auth.ts';
import { locate, readSource } from '../books.ts';
import type { AppConfig } from '../config.ts';
import { ensureReady, withTx } from '../db.ts';
import { mapError, NotFound, requestIdOf, Validation } from '../errors.ts';
import { getAnnotation } from '../../application/get-annotation.ts';
import type { Projection } from '../../domain/projection.ts';
import { annotationRepo } from '../write-ports.ts';
import { annotationThread, appendEvent, batch, exportPage, listPage, verdict } from './cases.ts';
import { json, optNum, optStr, publicAnnotation, strList } from './codec.ts';

export async function handleMcp(request: Request, cfg: AppConfig): Promise<Response> {
  if (request.method === 'GET' || request.method === 'DELETE') {
    return json({ jsonrpc: '2.0', error: { code: -32000, message: 'method not allowed' }, id: null }, 405);
  }
  if (request.method !== 'POST') return json({ error: { code: 'not_found', message: 'not found' } }, 404);
  await ensureReady(cfg);
  let body: { id?: unknown; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };
  try {
    body = await request.json() as typeof body;
  } catch {
    return json({ jsonrpc: '2.0', error: { code: -32700, message: 'parse error' }, id: null }, 400);
  }
  const id = body.id ?? null;
  if (body.method?.startsWith('notifications/')) return new Response(null, { status: 202 });
  try {
    return await dispatch(request, cfg, id, body);
  } catch (err) {
    const mapped = mapError(err, requestIdOf(request.headers.get('x-request-id')));
    const code = mapped.status === 403 ? -32003 : -32000;
    return json({ jsonrpc: '2.0', id, error: { code, message: mapped.message } }, mapped.status);
  }
}

async function dispatch(
  request: Request,
  cfg: AppConfig,
  id: unknown,
  body: { method?: string; params?: { name?: string; arguments?: Record<string, unknown> } },
): Promise<Response> {
  const principal = await authenticate(request, cfg);
  if (body.method === 'initialize') return json({ jsonrpc: '2.0', id, result: initializeResult() });
  if (body.method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools: toolList() } });
  if (body.method === 'tools/call') {
    const result = await callTool(principal, cfg, body.params ?? {});
    return json({ jsonrpc: '2.0', id, result });
  }
  return json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } }, 400);
}

function initializeResult() {
  return {
    protocolVersion: '2025-06-18',
    capabilities: { tools: {} },
    serverInfo: { name: 'book-studio', version: '0.1.0' },
    instructions: 'Record verdicts and comments. Resolution and triage stay with the human reviewer in book-studio.',
  };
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

async function callTool(principal: Principal, cfg: AppConfig, params: { name?: string; arguments?: Record<string, unknown> }) {
  const name = params.name;
  const args = params.arguments ?? {};
  if (name === 'list_annotations') return text(await listed(principal, cfg, args));
  if (name === 'get_annotation') return text(await annotationOf(cfg, args));
  if (name === 'get_passage') return text(await passageOf(cfg, args));
  if (name === 'export_jsonl') return text(await exported(principal, cfg, args));
  if (name === 'record_verdict') return text(await recorded(principal, cfg, args));
  if (name === 'add_comment') return text(await commented(principal, cfg, args));
  if (name === 'start_batch') return text(await opened(principal, cfg, args));
  throw new Validation(`unknown tool ${name}`);
}

function text(value: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

async function listed(principal: Principal, cfg: AppConfig, args: Record<string, unknown>) {
  authorize(principal, 'read');
  const page = await listPage(cfg, {
    repoId: 0,
    book: optStr(args.book),
    chapter: optStr(args.chapter),
    status: optStr(args.status),
    category: optStr(args.category),
    triage: optStr(args.triage),
    anchorState: optStr(args.anchor_state),
    limit: Math.min(200, optNum(args.limit, 50)),
    cursor: optStr(args.cursor),
  });
  return { annotations: page.items.map(publicAnnotation), next_cursor: page.nextCursor };
}

async function annotationOf(cfg: AppConfig, args: Record<string, unknown>) {
  const found = await annotationThread(cfg, optStr(args.annotation_id) ?? '');
  return { annotation: publicAnnotation(found.annotation), events: found.events };
}

async function passageOf(cfg: AppConfig, args: Record<string, unknown>) {
  const ann = await withTx(async (client) => {
    const found = await getAnnotation(annotationRepo(client, cfg), optStr(args.annotation_id) ?? '');
    if (!found) throw new NotFound('annotation not found');
    return found;
  });
  if (!ann.source || !ann.baseSha) return { annotation_id: ann.annotationId, source: null, text: null };
  return passageText(cfg, ann.source, ann.baseSha, ann);
}

function passageText(cfg: AppConfig, source: string, baseSha: string, ann: Projection) {
  const sourceText = readSource(cfg, baseSha, source);
  const raw = (ann.target?.selector as { quote?: { exact?: string; prefix?: string; suffix?: string } } | undefined)?.quote;
  const quote = raw?.exact ? { exact: raw.exact, prefix: raw.prefix ?? '', suffix: raw.suffix ?? '' } : null;
  const located = quote ? locate(sourceText, quote) : null;
  return { annotation_id: ann.annotationId, source, base_sha: baseSha, start: located?.start ?? null, end: located?.end ?? null, text: sourceText };
}

async function exported(principal: Principal, cfg: AppConfig, args: Record<string, unknown>) {
  authorize(principal, 'export');
  return exportPage(cfg, { repoId: 0, book: optStr(args.book), limit: optNum(args.limit, 500), cursor: optStr(args.cursor) });
}

async function recorded(principal: Principal, cfg: AppConfig, args: Record<string, unknown>) {
  const result = await verdict(cfg, principal, { ...args, justification: args.body });
  return { event_id: result.eventId, seq: result.seq, status: result.annotation.status, annotation_id: result.annotation.annotationId };
}

async function commented(principal: Principal, cfg: AppConfig, args: Record<string, unknown>) {
  authorize(principal, 'commented');
  const result = await appendEvent(cfg, principal, optStr(args.annotation_id) ?? '', { type: 'commented', ...args });
  return { event_id: result.eventId, seq: result.seq, status: result.annotation.status };
}

function opened(principal: Principal, cfg: AppConfig, args: Record<string, unknown>) {
  return batch(cfg, principal, strList(args.annotation_ids), optStr(args.request_id));
}
