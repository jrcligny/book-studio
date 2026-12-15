import { DEFAULT_THRESHOLDS, type Thresholds } from '@book-studio/anchoring';

export interface AppConfig {
  databaseUrl: string;
  booksPath: string;
  booksBranch: string;
  booksRemote?: string;
  booksDeployKey?: string;
  booksKnownHosts?: string;
  booksOwner: string;
  booksName: string;
  authMode: string;
  nodeEnv: string;
  devActorId: string;
  devEmail: string;
  devModel: string;
  /** Lowercased GitHub logins allowed through the proxy. */
  allowedUsers: string[];
  /** Request header Traefik sets from oauth2-proxy. Default X-Auth-Request-User. */
  proxyUserHeader: string;
  /**
   * Full-page sign-out URL. Null hides the header link.
   * Proxy mode defaults to oauth2-proxy; dev stays null unless AUTH_LOGOUT_URL is set.
   */
  logoutUrl: string | null;
  /** « Se reconnecter avec GitHub » target on the 401 page. Default is the public site root. */
  loginUrl: string;
  inlineJobs: boolean;
  cacheDir: string;
  thresholds: Thresholds;
  scopeGuardTolerance: number;
  port: number;
}

function blank(value: string | undefined): string {
  return value?.trim() ?? '';
}

/** oauth2-proxy sign_out. `rd` is the public site root, already encoded. */
export const DEFAULT_LOGOUT_URL =
  'https://auth.jrc-solutions.ovh/oauth2/sign_out?rd=https%3A%2F%2Fbook-studio.jrc-solutions.ovh%2F';

/** Public site root. oauth2-proxy redirects that navigation to GitHub. */
export const DEFAULT_LOGIN_URL = 'https://book-studio.jrc-solutions.ovh/';

function logoutUrlOf(env: NodeJS.ProcessEnv, authMode: string): string | null {
  const explicit = blank(env.AUTH_LOGOUT_URL);
  if (explicit) return explicit;
  return authMode === 'proxy' ? DEFAULT_LOGOUT_URL : null;
}

/** Dev is the default only outside production. Production with no AUTH_MODE stays unconfigured. */
function authModeOf(env: NodeJS.ProcessEnv, nodeEnv: string): string {
  const raw = blank(env.AUTH_MODE);
  if (raw) return raw;
  return nodeEnv === 'production' ? '' : 'dev';
}

function numberFrom(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw == null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${key} must be a number, got ${raw}`);
  return n;
}

/** Anchoring thresholds. The library takes the object; only config reads the environment. */
export function thresholdsFromEnv(env: NodeJS.ProcessEnv): Thresholds {
  return {
    contextLines: numberFrom(env, 'ANNOT_CONTEXT_LINES', DEFAULT_THRESHOLDS.contextLines),
    contextMin: numberFrom(env, 'ANNOT_CONTEXT_MIN', DEFAULT_THRESHOLDS.contextMin),
    contextMax: numberFrom(env, 'ANNOT_CONTEXT_MAX', DEFAULT_THRESHOLDS.contextMax),
    fuzzyAccept: numberFrom(env, 'ANNOT_FUZZY_ACCEPT', DEFAULT_THRESHOLDS.fuzzyAccept),
    ambiguityDelta: numberFrom(env, 'ANNOT_AMBIGUITY_DELTA', DEFAULT_THRESHOLDS.ambiguityDelta),
    searchWindow: numberFrom(env, 'ANNOT_SEARCH_WINDOW', DEFAULT_THRESHOLDS.searchWindow),
    wQuote: numberFrom(env, 'ANNOT_W_QUOTE', DEFAULT_THRESHOLDS.wQuote),
    wContext: numberFrom(env, 'ANNOT_W_CONTEXT', DEFAULT_THRESHOLDS.wContext),
    renameSimilarity: numberFrom(env, 'ANNOT_RENAME_SIMILARITY', DEFAULT_THRESHOLDS.renameSimilarity),
  };
}

export function config(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = blank(env.NODE_ENV) || 'development';
  const authMode = authModeOf(env, nodeEnv);
  return {
    databaseUrl: blank(env.DATABASE_URL) || (nodeEnv === 'production' ? '' : 'postgres://annot:annot@127.0.0.1:5432/annot'),
    booksPath: blank(env.BOOKS_PATH) || '/books',
    booksBranch: blank(env.BOOKS_REF) || blank(env.BOOKS_BRANCH) || 'main',
    booksRemote: blank(env.BOOKS_REMOTE) || undefined,
    booksDeployKey: blank(env.BOOKS_DEPLOY_KEY) || undefined,
    booksKnownHosts: blank(env.BOOKS_KNOWN_HOSTS) || undefined,
    booksOwner: blank(env.BOOKS_OWNER) || 'jrcligny',
    booksName: blank(env.BOOKS_NAME) || 'ai-generated-books',
    authMode,
    nodeEnv,
    devActorId: blank(env.DEV_ACTOR_ID) || 'jrcligny',
    devEmail: blank(env.DEV_EMAIL) || 'jrcligny@localhost',
    devModel: blank(env.DEV_AI_MODEL) || 'dev-model',
    allowedUsers: (env.AUTH_ALLOWED_USERS || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
    proxyUserHeader: blank(env.AUTH_PROXY_USER_HEADER) || 'X-Auth-Request-User',
    logoutUrl: logoutUrlOf(env, authMode),
    loginUrl: blank(env.AUTH_LOGIN_URL) || DEFAULT_LOGIN_URL,
    inlineJobs: env.ANNOT_INLINE_JOBS !== '0',
    cacheDir: blank(env.ANNOT_CACHE) || '/tmp/book-studio-cache',
    thresholds: thresholdsFromEnv(env),
    scopeGuardTolerance: Number(env.ANNOT_SCOPE_GUARD_TOLERANCE || 80),
    port: Number(env.PORT || 3000),
  };
}

/**
 * Production boots only with AUTH_MODE=proxy and a non-empty AUTH_ALLOWED_USERS.
 * AUTH_MODE=dev and an unset mode are refused. There is no Cloudflare Access mode.
 */
export function assertRuntime(cfg: AppConfig = config()): void {
  if (!cfg.booksPath) throw new Error('BOOKS_PATH is required');
  if (cfg.nodeEnv !== 'production') return;
  if (!cfg.databaseUrl) throw new Error('DATABASE_URL is required when NODE_ENV=production');
  if (cfg.authMode === 'dev') throw new Error('AUTH_MODE=dev is refused when NODE_ENV=production');
  if (cfg.authMode !== 'proxy') {
    throw new Error(
      'refusing to start: production requires AUTH_MODE=proxy. AUTH_MODE=dev is refused.',
    );
  }
  if (!cfg.proxyUserHeader) throw new Error('AUTH_PROXY_USER_HEADER is empty');
  if (cfg.allowedUsers.length === 0) {
    throw new Error('AUTH_MODE=proxy requires AUTH_ALLOWED_USERS');
  }
}
