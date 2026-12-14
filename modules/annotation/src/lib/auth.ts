import { config as loadConfig, type AppConfig } from './config.ts';
import { HttpError } from './errors.ts';
import { authenticateApiKey, type ApiKeyRole } from './keys.ts';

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
  /** Audit identity. Email, GitHub login, or api-key:<prefix>. Never exported. */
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
      principal: 'api-key:dev-gh-notify',
    };
  }
  const name = role === 'ai-judge' ? 'grok-judge' : role === 'ai-reader' ? 'grok-reader' : 'grok-writer';
  return {
    kind: 'ai',
    role,
    channel: 'mcp',
    actor: { kind: 'ai', id: name, model: cfg.devModel },
    onBehalfOf: { kind: 'human', id: cfg.devActorId },
    principal: `api-key:dev-${name}`,
  };
}

function channelOf(url: URL): Principal['channel'] {
  if (url.pathname === '/mcp') return 'mcp';
  if (url.pathname === '/api/v1/reconcile') return 'ci';
  return 'ui';
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : null;
}

function accountableHuman(cfg: AppConfig): string {
  return cfg.allowedUsers[0] || cfg.devActorId;
}

function principalFromKey(cfg: AppConfig, role: ApiKeyRole, prefix: string, channel: Principal['channel']): Principal {
  if (role === 'ci') {
    return {
      kind: 'service',
      role: 'notifier',
      channel,
      actor: { kind: 'service', id: 'gh-notify' },
      principal: `api-key:${prefix}`,
    };
  }
  return {
    kind: 'ai',
    role: 'ai-writer',
    channel,
    actor: { kind: 'ai', id: 'grok-writer', model: cfg.devModel },
    onBehalfOf: { kind: 'human', id: accountableHuman(cfg) },
    principal: `api-key:${prefix}`,
  };
}

/** Human identity from the header Traefik copies off oauth2-proxy. The app does not log the user in. */
export function proxyPrincipal(request: Request, cfg: AppConfig, channel: Principal['channel']): Principal {
  const user = (request.headers.get(cfg.proxyUserHeader) || '').trim().toLowerCase();
  if (!user) throw new HttpError(401, 'unauthorized', 'missing proxy user');
  if (!cfg.allowedUsers.includes(user)) throw new HttpError(403, 'forbidden', 'user is not allowlisted');
  const email = (request.headers.get('x-auth-request-email') || '').trim().toLowerCase();
  return {
    kind: 'human',
    role: 'reviewer',
    channel,
    actor: { kind: 'human', id: user },
    principal: email || user,
  };
}

export async function authenticate(request: Request, cfg: AppConfig = loadConfig()): Promise<Principal> {
  const url = new URL(request.url);
  const channel = channelOf(url);
  if (cfg.nodeEnv === 'production' && cfg.authMode !== 'proxy') {
    throw new HttpError(500, 'misconfigured', 'production auth mode is not configured');
  }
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
  if (cfg.authMode !== 'proxy') {
    throw new HttpError(500, 'misconfigured', 'production auth mode is not configured');
  }
  if (cfg.allowedUsers.length === 0) throw new HttpError(500, 'misconfigured', 'AUTH_ALLOWED_USERS is empty');

  if (channel === 'mcp') {
    const token = bearerToken(request);
    if (!token) throw new HttpError(401, 'unauthorized', 'missing api key');
    const key = await authenticateApiKey(token, cfg);
    if (key.role !== 'mcp') throw new HttpError(403, 'forbidden', 'api key role is not allowed on this route');
    return principalFromKey(cfg, key.role, key.prefix, channel);
  }

  if (channel === 'ci' && request.headers.get('authorization')) {
    const token = bearerToken(request);
    if (!token) throw new HttpError(401, 'unauthorized', 'missing api key');
    const key = await authenticateApiKey(token, cfg);
    if (key.role !== 'ci') throw new HttpError(403, 'forbidden', 'api key role is not allowed on this route');
    return principalFromKey(cfg, key.role, key.prefix, channel);
  }

  return proxyPrincipal(request, cfg, channel);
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
  if (action === 'manage_keys') {
    if (role === 'reviewer') return;
    throw new HttpError(403, 'forbidden', 'only a reviewer manages API keys');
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
