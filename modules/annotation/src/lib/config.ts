import { thresholdsFromEnv, type Thresholds } from '@book-studio/anchoring';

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
  accessTeamDomain: string;
  accessAudUi: string;
  accessAudMcp: string;
  accessAudCi: string;
  inlineJobs: boolean;
  cacheDir: string;
  thresholds: Thresholds;
  scopeGuardTolerance: number;
  port: number;
}

export function config(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    databaseUrl: env.DATABASE_URL || 'postgres://annot:annot@127.0.0.1:5432/annot',
    booksPath: env.BOOKS_PATH || '',
    booksBranch: env.BOOKS_BRANCH || 'main',
    booksRemote: env.BOOKS_REMOTE || undefined,
    booksDeployKey: env.BOOKS_DEPLOY_KEY || undefined,
    booksKnownHosts: env.BOOKS_KNOWN_HOSTS || undefined,
    booksOwner: env.BOOKS_OWNER || 'jrcligny',
    booksName: env.BOOKS_NAME || 'ai-generated-books',
    authMode: env.AUTH_MODE || 'dev',
    nodeEnv: env.NODE_ENV || 'development',
    devActorId: env.DEV_ACTOR_ID || 'jrcligny',
    devEmail: env.DEV_EMAIL || 'jrcligny@localhost',
    devModel: env.DEV_AI_MODEL || 'dev-model',
    accessTeamDomain: env.ACCESS_TEAM_DOMAIN || '',
    accessAudUi: env.ACCESS_AUD_UI || '',
    accessAudMcp: env.ACCESS_AUD_MCP || '',
    accessAudCi: env.ACCESS_AUD_CI || '',
    inlineJobs: env.ANNOT_INLINE_JOBS !== '0',
    cacheDir: env.ANNOT_CACHE || '/tmp/book-studio-cache',
    thresholds: thresholdsFromEnv(env),
    scopeGuardTolerance: Number(env.ANNOT_SCOPE_GUARD_TOLERANCE || 80),
    port: Number(env.PORT || 3000),
  };
}

/** Production refuses the dev identity and refuses to start without Access settings. */
export function assertRuntime(cfg: AppConfig = config()): void {
  if (cfg.nodeEnv === 'production') {
    if (cfg.authMode === 'dev') throw new Error('AUTH_MODE=dev is refused when NODE_ENV=production');
    if (!cfg.accessTeamDomain || !cfg.accessAudUi || !cfg.accessAudMcp) {
      throw new Error('production requires ACCESS_TEAM_DOMAIN, ACCESS_AUD_UI and ACCESS_AUD_MCP');
    }
  }
  if (!cfg.booksPath) throw new Error('BOOKS_PATH is required');
}
