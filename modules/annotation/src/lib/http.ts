import type { AppConfig } from './config.ts';
import { authenticate, requireCsrf } from './auth.ts';
import { booksCheckoutReady } from './books.ts';
import { ensureReady, getPool } from './db.ts';
import { errorBody, mapError, requestIdOf } from './errors.ts';
import { json } from './http/codec.ts';
import { handleMcp } from './http/mcp.ts';
import { route } from './http/rest.ts';

export { publicAnnotation, type PublicTarget } from './http/codec.ts';

export async function handleRequest(request: Request, cfg: AppConfig): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (request.method === 'GET' && url.pathname === '/healthz') return json({ ok: true });
    if (request.method === 'GET' && url.pathname === '/readyz') return readiness(cfg);
    if (request.method === 'GET' && url.pathname === '/metrics') return metrics(request, cfg);
    if (url.pathname === '/mcp') return handleMcp(request, cfg);
    if (!url.pathname.startsWith('/api/v1/')) return json({ error: { code: 'not_found', message: 'not found' } }, 404);
    await ensureReady(cfg);
    const principal = await authenticate(request, cfg);
    requireCsrf(request, principal);
    return await route(request, url, principal, cfg);
  } catch (err) {
    const mapped = mapError(err, requestIdOf(request.headers.get('x-request-id')));
    return json(errorBody(mapped), mapped.status);
  }
}

async function metrics(request: Request, cfg: AppConfig): Promise<Response> {
  await ensureReady(cfg);
  await authenticate(request, cfg);
  await getPool(cfg).query('SELECT 1');
  return new Response('annot_up 1\n', { headers: { 'content-type': 'text/plain' } });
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
