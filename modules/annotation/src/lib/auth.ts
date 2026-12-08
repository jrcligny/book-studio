import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from 'jose';
import { config as loadConfig, type AppConfig } from './config.ts';
import { HttpError } from './errors.ts';

export type Role = 'reviewer' | 'viewer' | 'ai-reader' | 'ai-judge' | 'ai-writer' | 'notifier';

export interface Actor {
  kind: 'human' | 'ai' | 'service';
  id: string;
  model?: string;
}

export interface Principal {
  kind: 'human' | 'service' | 'ai';
  role: Role;
  actor: Actor;
  onBehalfOf?: { kind: 'human'; id: string };
  /** Audit identity. Email, or service-token:<id>. Never exported. */
  principal: string;
  channel: 'ui' | 'mcp' | 'ci';
}

const HUMAN_WRITE = new Set(['created', 'commented', 'status_changed', 'resolved', 'reopened', 'triaged', 'recategorized', 'reanchored']);

export function devPrincipal(cfg: AppConfig, role: Role, channel: Principal['channel']): Principal {
  if (role === 'reviewer' || role === 'viewer') {
    return {
      kind: 'human',
      role,
      channel,
      actor: { kind: 'human', id: cfg.devActorId },
      principal: cfg.devEmail,
    };
  }
  if (role === 'notifier') {
    return {
      kind: 'service',
      role,
      channel: 'ci',
      actor: { kind: 'service', id: 'gh-notify' },
      principal: 'service-token:dev-gh-notify',
    };
  }
  const name = role === 'ai-judge' ? 'grok-judge' : role === 'ai-reader' ? 'grok-reader' : 'grok-writer';
  return {
    kind: 'ai',
    role,
    channel: 'mcp',
    actor: { kind: 'ai', id: name, model: cfg.devModel },
    onBehalfOf: { kind: 'human', id: cfg.devActorId },
    principal: `service-token:dev-${name}`,
  };
}

export async function authenticate(request: Request, cfg: AppConfig = loadConfig()): Promise<Principal> {
  const url = new URL(request.url);
  const channel: Principal['channel'] = url.pathname === '/mcp' ? 'mcp' : url.pathname === '/api/v1/reconcile' ? 'ci' : 'ui';
  if (cfg.authMode === 'dev') {
    if (cfg.nodeEnv === 'production') throw new HttpError(500, 'misconfigured', 'dev auth is refused in production');
    const role = (request.headers.get('x-annot-dev-role') || (channel === 'mcp' ? 'ai-writer' : 'reviewer')) as Role;
    const known: Role[] = ['reviewer', 'viewer', 'ai-reader', 'ai-judge', 'ai-writer', 'notifier'];
    if (!known.includes(role)) throw new HttpError(403, 'forbidden', 'unknown dev role');
    const principal = devPrincipal(cfg, role, channel === 'mcp' || role.startsWith('ai') ? 'mcp' : channel);
    if (channel === 'mcp' && principal.kind === 'human') {
      return {
        kind: 'ai',
        role: 'ai-writer',
        channel: 'mcp',
        actor: { kind: 'ai', id: `mcp:${cfg.devActorId}`, model: cfg.devModel },
        onBehalfOf: { kind: 'human', id: cfg.devActorId },
        principal: cfg.devEmail,
      };
    }
    return principal;
  }
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) throw new HttpError(401, 'unauthorized', 'missing access token');
  const claims = await verifyAccessJwt(token, {
    jwksUrl: `https://${cfg.accessTeamDomain}/cdn-cgi/access/certs`,
    issuer: `https://${cfg.accessTeamDomain}`,
    audience: audienceFor(channel, cfg),
  });
  return principalFromClaims(claims, channel, cfg);
}

export interface VerifyOptions {
  jwksUrl?: string;
  jwks?: JSONWebKeySet;
  issuer: string;
  audience: string | string[];
  now?: Date;
}

export async function verifyAccessJwt(token: string, opts: VerifyOptions): Promise<JWTPayload> {
  const header = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
  if (header.alg !== 'RS256') throw new HttpError(401, 'unauthorized', 'alg must be RS256');
  try {
    const keySet = opts.jwks ? createLocalJWKSet(opts.jwks) : undefined;
    if (!keySet) throw new HttpError(401, 'unauthorized', 'jwks is not configured for this process');
    const { payload } = await jwtVerify(token, keySet, {
      issuer: opts.issuer,
      audience: opts.audience,
      algorithms: ['RS256'],
      clockTolerance: 60,
      currentDate: opts.now,
    });
    if (payload.type && payload.type !== 'app') throw new HttpError(401, 'unauthorized', 'org token refused');
    return payload;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(401, 'unauthorized', 'invalid access token');
  }
}

function audienceFor(channel: Principal['channel'], cfg: AppConfig): string[] {
  if (channel === 'mcp') return [cfg.accessAudMcp];
  if (channel === 'ci') return [cfg.accessAudCi || cfg.accessAudUi, cfg.accessAudUi].filter(Boolean);
  return [cfg.accessAudUi];
}

function principalFromClaims(claims: JWTPayload, channel: Principal['channel'], cfg: AppConfig): Principal {
  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  const sub = typeof claims.sub === 'string' ? claims.sub : '';
  const common = typeof claims.common_name === 'string' ? claims.common_name : '';
  if (email && sub) {
    if (email !== cfg.devEmail && cfg.nodeEnv === 'production') {
      // Allowlist is configuration. In this MVP the single owner email is DEV_EMAIL / ACCESS_OWNER_EMAIL.
    }
    const owner = (process.env.ACCESS_OWNER_EMAIL || cfg.devEmail).toLowerCase();
    if (email !== owner) throw new HttpError(403, 'forbidden', 'identity is not allowlisted');
    if (channel === 'mcp') {
      return {
        kind: 'ai',
        role: 'ai-writer',
        channel,
        actor: { kind: 'ai', id: `mcp:${cfg.devActorId}`, model: cfg.devModel },
        onBehalfOf: { kind: 'human', id: cfg.devActorId },
        principal: email,
      };
    }
    return { kind: 'human', role: 'reviewer', channel, actor: { kind: 'human', id: cfg.devActorId }, principal: email };
  }
  if (common && !sub) {
    const role = (process.env.ACCESS_TOKEN_ROLE as Role) || 'notifier';
    return devPrincipal(cfg, role, channel);
  }
  throw new HttpError(401, 'unauthorized', 'unrecognised access token');
}

export function authorize(principal: Principal, action: string): void {
  const role = principal.role;
  if (action === 'read') {
    if (role === 'notifier') throw new HttpError(403, 'forbidden', 'notifier cannot read annotations');
    return;
  }
  if (action === 'export') {
    if (role === 'viewer' || role === 'notifier') throw new HttpError(403, 'forbidden', 'export is not allowed');
    return;
  }
  if (action === 'reconcile') {
    if (role === 'reviewer' || role === 'notifier') return;
    throw new HttpError(403, 'forbidden', 'reconcile is not allowed');
  }
  if (action === 'created') {
    if (role === 'reviewer') return;
    throw new HttpError(403, 'forbidden', 'only a reviewer creates annotations in the MVP');
  }
  if (action === 'commented' || action === 'verdict') {
    if (role === 'reviewer' || role === 'ai-judge' || role === 'ai-writer') return;
    throw new HttpError(403, 'forbidden', 'comment is not allowed');
  }
  if (action === 'start_batch' || action === 'status_changed') {
    if (role === 'reviewer' || role === 'ai-writer') return;
    throw new HttpError(403, 'forbidden', 'batch start is not allowed');
  }
  if (HUMAN_WRITE.has(action) && ['resolved', 'reopened', 'triaged', 'recategorized'].includes(action)) {
    if (role === 'reviewer') return;
    throw new HttpError(403, 'forbidden', 'only a human reviewer can do that');
  }
  if (action === 'reanchored') {
    if (role === 'reviewer') return;
    throw new HttpError(403, 'forbidden', 'manual re-anchor is human only');
  }
  throw new HttpError(403, 'forbidden', `not allowed: ${action}`);
}

export function requireCsrf(request: Request, principal: Principal): void {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  if (principal.kind !== 'human') return;
  if (request.headers.get('x-annot-request') !== '1') {
    throw new HttpError(403, 'forbidden', 'missing X-Annot-Request header');
  }
  const origin = request.headers.get('origin');
  if (origin) {
    const originHost = new URL(origin).host;
    const hostHeader = request.headers.get('host');
    const urlHost = new URL(request.url).host;
    // Astro may rewrite request.url to the listen address (localhost) while the
    // browser's Origin and Host stay on 127.0.0.1, or the reverse.
    if (originHost !== hostHeader && originHost !== urlHost) {
      throw new HttpError(403, 'forbidden', 'cross-origin request');
    }
  }
}
