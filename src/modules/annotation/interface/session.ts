import { DEFAULT_LOGOUT_URL, type AppConfig } from '../../../config/config.ts';
import { mapError, requestIdOf } from './errors.ts';
import { renderAuthErrorPage, type SessionChrome } from './views/session-html.ts';

export { escapeHtml, renderAuthErrorPage, renderSessionHeader } from './views/session-html.ts';
export type { SessionChrome } from './views/session-html.ts';

/** Browser navigation. `Accept: text/html` (any quality) selects the French page. */
export function acceptsHtml(accept: string | null): boolean {
  return (accept ?? '').toLowerCase().includes('text/html');
}

export function sessionChrome(request: Request, cfg: AppConfig): SessionChrome {
  if (cfg.authMode === 'dev') {
    return { user: cfg.devActorId, logoutUrl: cfg.logoutUrl };
  }
  return {
    user: (request.headers.get(cfg.proxyUserHeader) || '').trim(),
    logoutUrl: cfg.logoutUrl,
  };
}

/** UI-route auth failure. HTML for a browser; plain text otherwise. API routes do not use this. */
export function uiAuthFailure(request: Request, err: unknown, cfg: AppConfig): Response {
  const mapped = mapError(err, requestIdOf(request.headers.get('x-request-id')));
  const cache = { 'cache-control': 'no-store' };
  const browser = acceptsHtml(request.headers.get('accept'));
  if (browser && (mapped.status === 401 || mapped.status === 403)) {
    const login = (request.headers.get(cfg.proxyUserHeader) || '').trim();
    const requestId = (request.headers.get('x-request-id') || request.headers.get('x-correlation-id') || '').trim();
    const html = renderAuthErrorPage({
      status: mapped.status,
      login,
      message: mapped.message,
      requestId,
      loginUrl: cfg.loginUrl,
      logoutUrl: cfg.logoutUrl || DEFAULT_LOGOUT_URL,
    });
    return new Response(html, {
      status: mapped.status,
      headers: { ...cache, 'content-type': 'text/html; charset=utf-8' },
    });
  }
  return new Response(mapped.message, {
    status: mapped.status,
    headers: { ...cache, 'content-type': 'text/plain; charset=utf-8' },
  });
}
