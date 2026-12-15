import { DEFAULT_LOGOUT_URL, type AppConfig } from './config.ts';
import { mapError, requestIdOf } from './errors.ts';

/**
 * shadcn ghost control, colored with the JRC auth palette (indigo on slate).
 * `.dark` follows the header theme toggle. No green.
 */
const SIGN_OUT_CLASS =
  'inline-flex h-7 shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding px-2.5 text-sm font-medium whitespace-nowrap text-[#4338ca] transition-all outline-none select-none hover:bg-[#f1f5f9] hover:text-[#312e81] focus-visible:border-[#4338ca] focus-visible:ring-3 focus-visible:ring-[#4338ca]/40 dark:text-[#a5b4fc] dark:hover:bg-[#1f2937] dark:hover:text-[#a5b4fc]';

const GITHUB_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

const LOCK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><circle cx="12" cy="15.5" r="1.2"/></svg>';

export interface SessionChrome {
  /** Login shown in the header. Proxy header value, or the dev actor. */
  user: string;
  /** Null hides « Se déconnecter ». */
  logoutUrl: string | null;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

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

/**
 * Header fragment: the login, then a plain `<a>` when a logout URL is configured.
 * The string is escaped. Shell.astro inserts it with `set:html`.
 */
export function renderSessionHeader(chrome: SessionChrome): string {
  const user = escapeHtml(chrome.user);
  const name = chrome.user
    ? `<span class="max-w-48 shrink-0 truncate text-sm text-[#52607a] dark:text-[#a3adc2]" data-session-user title="${user}">${user}</span>`
    : '';
  const link = chrome.logoutUrl
    ? `<a class="${SIGN_OUT_CLASS}" data-slot="button" data-variant="ghost" data-size="sm" lang="fr" href="${escapeHtml(chrome.logoutUrl)}">Se déconnecter</a>`
    : '';
  return `<div class="flex shrink-0 items-center gap-2">${name}${link}</div>`;
}

export function renderAuthErrorPage(opts: {
  status: 401 | 403;
  login: string;
  message: string;
  requestId: string;
  loginUrl: string;
  logoutUrl: string;
}): string {
  const expired = opts.status === 401;
  const title = expired ? 'Session expirée' : 'Accès refusé';
  const lead = expired
    ? "Votre session n'est plus valide. Reconnectez-vous avec GitHub pour continuer."
    : "Ce compte GitHub n'est pas autorisé à ouvrir cet espace.";
  const href = escapeHtml(expired ? opts.loginUrl : opts.logoutUrl);
  const button = expired
    ? `<a class="btn" href="${href}">${GITHUB_ICON}Se reconnecter avec GitHub</a>`
    : `<a class="btn" href="${href}">Se déconnecter</a>`;
  const details = [
    `<div>${opts.status}</div>`,
    `<div>${escapeHtml(opts.message)}</div>`,
    opts.login ? `<div>${escapeHtml(opts.login)}</div>` : '',
    opts.requestId ? `<div>Request ID : ${escapeHtml(opts.requestId)}</div>` : '',
  ].join('');
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="light dark">
  <title>${title} · JRC Solutions</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #eef1f7;
      --bg-glow: #dfe5f3;
      --card: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #52607a;
      --brand: #4338ca;
      --btn: #1e293b;
      --btn-hover: #0f172a;
      --btn-text: #ffffff;
      --chip-bg: #f1f5f9;
      --shadow: 0 1px 2px rgba(15, 23, 42, .06), 0 24px 48px -24px rgba(15, 23, 42, .28);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b1120;
        --bg-glow: #172554;
        --card: #111827;
        --border: #1f2937;
        --text: #f1f5f9;
        --muted: #a3adc2;
        --brand: #a5b4fc;
        --btn: #f8fafc;
        --btn-hover: #e2e8f0;
        --btn-text: #0f172a;
        --chip-bg: #1f2937;
        --shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 24px 48px -24px rgba(0, 0, 0, .7);
      }
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; }
    body {
      min-height: 100vh; min-height: 100dvh;
      display: flex; align-items: center; justify-content: center;
      padding: max(24px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(24px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: radial-gradient(1200px 600px at 50% -10%, var(--bg-glow), var(--bg) 70%);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
      -webkit-text-size-adjust: 100%;
    }
    .card {
      width: 100%; max-width: 420px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 36px 32px 28px;
      box-shadow: var(--shadow);
      text-align: center;
    }
    .brand {
      display: inline-flex; align-items: center; gap: 10px;
      font-size: 14px; font-weight: 600; letter-spacing: .01em; color: var(--muted);
    }
    .mark {
      width: 30px; height: 30px; border-radius: 9px;
      display: inline-flex; align-items: center; justify-content: center;
      background: linear-gradient(135deg, #4338ca, #312e81); color: #fff;
      font-size: 11px; font-weight: 700; letter-spacing: .02em;
    }
    .icon {
      width: 56px; height: 56px; margin: 26px auto 0; border-radius: 16px;
      display: flex; align-items: center; justify-content: center;
      background: var(--chip-bg); color: var(--brand);
    }
    .icon svg { width: 28px; height: 28px; }
    h1 { margin: 18px 0 8px; font-size: 24px; line-height: 1.25; font-weight: 700; letter-spacing: -.01em; }
    p.lead { margin: 0; color: var(--muted); font-size: 16px; line-height: 1.55; }
    .btn {
      display: flex; align-items: center; justify-content: center; gap: 10px;
      width: 100%; min-height: 50px; margin-top: 26px; padding: 12px 18px;
      border-radius: 12px; border: 1px solid transparent;
      background: var(--btn); color: var(--btn-text);
      font-size: 16px; font-weight: 600; text-decoration: none;
      transition: background .15s ease, transform .05s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .btn:hover { background: var(--btn-hover); }
    .btn:active { transform: scale(.99); }
    .btn:focus-visible { outline: 3px solid var(--brand); outline-offset: 2px; }
    .btn svg { width: 20px; height: 20px; fill: currentColor; flex: none; }
    details { margin-top: 22px; text-align: left; font-size: 13px; color: var(--muted); border-top: 1px solid var(--border); padding-top: 14px; }
    details summary { cursor: pointer; text-align: center; list-style: none; }
    details summary::-webkit-details-marker { display: none; }
    details div { margin-top: 8px; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    @media (max-width: 420px) { .card { padding: 30px 22px 24px; border-radius: 18px; } h1 { font-size: 22px; } }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand"><span class="mark">JRC</span> JRC Solutions</div>
    <div class="icon" aria-hidden="true">${LOCK_ICON}</div>
    <h1>${title}</h1>
    <p class="lead">${lead}</p>
    ${button}
    <details>
      <summary>Détails techniques</summary>
      ${details}
    </details>
  </main>
</body>
</html>
`;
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
