import { defineMiddleware } from 'astro:middleware';
import { handleRequest } from './lib/http.ts';
import { authenticate } from './lib/auth.ts';
import { initConfig } from './lib/runtime.ts';
import { uiAuthFailure } from './lib/session.ts';

export const onRequest = defineMiddleware(async (context, next) => {
  const cfg = initConfig();
  context.locals.config = cfg;
  const path = context.url.pathname;
  // Health routes stay unauthenticated so the platform probe can call them.
  // /api and /mcp keep their JSON or text bodies, including when Accept is text/html.
  if (path.startsWith('/api/') || path === '/mcp' || path === '/healthz' || path === '/readyz' || path === '/metrics') {
    return handleRequest(context.request, cfg);
  }
  if (cfg.authMode === 'proxy' || cfg.nodeEnv === 'production') {
    try {
      await authenticate(context.request, cfg);
    } catch (err) {
      return uiAuthFailure(context.request, err, cfg);
    }
  }
  return next();
});
