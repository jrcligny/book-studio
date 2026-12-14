import { defineMiddleware } from 'astro:middleware';
import { handleRequest } from './lib/http.ts';
import { authenticate } from './lib/auth.ts';
import { config } from './lib/config.ts';
import { httpError } from './lib/errors.ts';

export const onRequest = defineMiddleware(async (context, next) => {
  const path = context.url.pathname;
  // Health routes stay unauthenticated so the platform probe can call them.
  if (path.startsWith('/api/') || path === '/mcp' || path === '/healthz' || path === '/readyz' || path === '/metrics') {
    return handleRequest(context.request);
  }
  const cfg = config();
  if (cfg.authMode === 'proxy' || cfg.nodeEnv === 'production') {
    try {
      await authenticate(context.request, cfg);
    } catch (err) {
      const mapped = httpError(err);
      return new Response(mapped.message, { status: mapped.status });
    }
  }
  return next();
});
