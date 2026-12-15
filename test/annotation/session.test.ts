import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_LOGIN_URL, DEFAULT_LOGOUT_URL, config } from '../../src/config/config.ts';
import { HttpError } from '../../src/modules/annotation/interface/errors.ts';
import { renderSessionHeader, sessionChrome, uiAuthFailure } from '../../src/modules/annotation/interface/session.ts';

const LOGOUT = 'https://auth.jrc-solutions.ovh/oauth2/sign_out?rd=https%3A%2F%2Fbook-studio.jrc-solutions.ovh%2F';
const LOGIN = 'https://book-studio.jrc-solutions.ovh/';

function page(path: string, headers: Record<string, string> = {}) {
  return new Request(`http://127.0.0.1${path}`, { headers });
}

test('proxy mode defaults the logout and login URLs', () => {
  assert.equal(DEFAULT_LOGOUT_URL, LOGOUT);
  assert.equal(DEFAULT_LOGIN_URL, LOGIN);
  const cfg = config({ AUTH_MODE: 'proxy', AUTH_ALLOWED_USERS: 'jrcligny' });
  assert.equal(cfg.logoutUrl, LOGOUT);
  assert.equal(cfg.loginUrl, LOGIN);
  const overridden = config({
    AUTH_MODE: 'proxy',
    AUTH_LOGOUT_URL: 'https://auth.example.test/sign_out?rd=https%3A%2F%2Fbook.example.test%2F',
    AUTH_LOGIN_URL: 'https://book.example.test/',
  });
  assert.equal(overridden.logoutUrl, 'https://auth.example.test/sign_out?rd=https%3A%2F%2Fbook.example.test%2F');
  assert.equal(overridden.loginUrl, 'https://book.example.test/');
  const blank = config({ AUTH_MODE: 'proxy', AUTH_LOGOUT_URL: '   ', AUTH_LOGIN_URL: '' });
  assert.equal(blank.logoutUrl, LOGOUT);
  assert.equal(blank.loginUrl, LOGIN);
});

test('header renders the proxy user and a plain sign-out link', () => {
  const cfg = config({ AUTH_MODE: 'proxy', AUTH_PROXY_USER_HEADER: 'X-Auth-Request-User' });
  const html = renderSessionHeader(
    sessionChrome(page('/', { 'x-auth-request-user': 'jrcligny' }), cfg),
  );
  assert.match(html, /data-session-user[^>]*>jrcligny</);
  assert.ok(html.includes(`href="${LOGOUT}"`));
  assert.match(html, /<a [^>]*href="[^"]+"[^>]*>Se déconnecter<\/a>/);
  assert.equal(html.includes('<button'), false);
  assert.equal(html.includes('fetch('), false);
  assert.equal(html.includes('target='), false);
  assert.match(html, /data-variant="ghost"/);
  assert.match(html, /text-\[#4338ca\]/);
  assert.match(html, /dark:text-\[#a5b4fc\]/);
  assert.match(html, /class="flex shrink-0 items-center gap-2"/);
  const userAt = html.indexOf('>jrcligny<');
  const linkAt = html.indexOf('Se déconnecter');
  assert.ok(userAt >= 0 && linkAt > userAt);

  const custom = config({ AUTH_MODE: 'proxy', AUTH_PROXY_USER_HEADER: 'X-Remote-User' });
  const customHtml = renderSessionHeader(
    sessionChrome(page('/', { 'x-remote-user': 'alice', 'x-auth-request-user': 'jrcligny' }), custom),
  );
  assert.match(customHtml, />alice</);
  assert.equal(customHtml.includes('>jrcligny<'), false);
});

test('header escapes the login and the logout URL', () => {
  const cfg = config({
    AUTH_MODE: 'proxy',
    AUTH_LOGOUT_URL: 'https://auth.example.test/out?a="b"&c=<d>',
  });
  const html = renderSessionHeader(
    sessionChrome(page('/', { 'x-auth-request-user': `a<b>&"'c` }), cfg),
  );
  assert.equal(html.includes('<b>'), false);
  assert.equal(html.includes(`a<b>`), false);
  assert.match(html, /a&lt;b&gt;&amp;&quot;&#39;c/);
  assert.match(html, /href="https:\/\/auth\.example\.test\/out\?a=&quot;b&quot;&amp;c=&lt;d&gt;"/);
  assert.equal(html.includes('onerror'), false);
});

test('dev mode shows the dev actor and hides sign-out unless configured', () => {
  const hidden = config({ AUTH_MODE: 'dev', DEV_ACTOR_ID: 'local-user' });
  assert.equal(hidden.logoutUrl, null);
  const plain = renderSessionHeader(sessionChrome(page('/', { 'x-auth-request-user': 'other' }), hidden));
  assert.match(plain, />local-user</);
  assert.equal(plain.includes('Se déconnecter'), false);
  assert.equal(plain.includes('other'), false);

  const shown = config({ AUTH_MODE: 'dev', DEV_ACTOR_ID: '<dev>', AUTH_LOGOUT_URL: 'https://auth.example.test/bye' });
  const html = renderSessionHeader(sessionChrome(page('/'), shown));
  assert.match(html, /&lt;dev&gt;/);
  assert.equal(html.includes('<dev>'), false);
  assert.match(html, /href="https:\/\/auth\.example\.test\/bye"/);
  assert.match(html, />Se déconnecter</);
});

test('the shell inserts the rendered session header', () => {
  const shell = readFileSync(new URL('../../src/modules/annotation/interface/layouts/Shell.astro', import.meta.url), 'utf8');
  assert.match(shell, /renderSessionHeader\(sessionChrome\(Astro\.request, Astro\.locals\.config\)\)/);
  assert.match(shell, /<div class="contents" set:html=\{sessionHeader\} \/>/);
});

function hsl(hex: string): { h: number; s: number } {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { h, s };
}

function assertSlateOrBlue(html: string) {
  assert.equal(/green/i.test(html), false);
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('<link'), false);
  assert.equal(html.includes('@import'), false);
  assert.equal(html.includes('url('), false);
  assert.match(html, /prefers-color-scheme:\s*dark/);
  const colors = html.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
  assert.ok(colors.length >= 8, colors.join(','));
  for (const color of colors) {
    const { h, s } = hsl(color);
    assert.equal(s > 0.2 && h > 70 && h < 170, false, `${color} hue ${h.toFixed(0)} looks green`);
  }
}

test('a browser 401 is a French reconnect page and other clients stay text', async () => {
  const cfg = config({ AUTH_MODE: 'proxy', AUTH_LOGIN_URL: 'https://book.example.test/login' });
  const err = new HttpError(401, 'unauthorized', 'missing proxy user');
  const html = uiAuthFailure(
    page('/', { accept: 'text/html,application/xhtml+xml', 'x-request-id': 'req <1>' }),
    err,
    cfg,
  );
  assert.equal(html.status, 401);
  assert.equal(html.headers.get('cache-control'), 'no-store');
  assert.match(html.headers.get('content-type') || '', /^text\/html/i);
  const body = await html.text();
  assert.match(body, /<title>Session expirée · JRC Solutions<\/title>/);
  assert.match(body, /<h1>Session expirée<\/h1>/);
  assert.match(body, /Votre session n'est plus valide/);
  assert.match(body, /href="https:\/\/book\.example\.test\/login"/);
  assert.match(body, /Se reconnecter avec GitHub<\/a>/);
  assert.match(body, /<details>\s*<summary>Détails techniques<\/summary>/);
  assert.equal(body.includes('<details open'), false);
  assert.match(body, /missing proxy user/);
  assert.match(body, /Request ID : req &lt;1&gt;/);
  assert.match(body, /name="robots" content="noindex, nofollow"/);
  assert.match(body, /name="color-scheme" content="light dark"/);
  assert.match(body, /#eef1f7/);
  assert.match(body, /#0b1120/);
  assert.match(body, /#4338ca/);
  assert.equal(body.includes('Se déconnecter'), false);
  assertSlateOrBlue(body);

  const fallback = uiAuthFailure(page('/', { accept: 'text/html' }), err, config({ AUTH_MODE: 'proxy' }));
  const fallbackBody = await fallback.text();
  assert.match(fallbackBody, /href="https:\/\/book-studio\.jrc-solutions\.ovh\/"/);

  for (const accept of [null, 'application/json', '*/*', 'text/plain']) {
    const headers: Record<string, string> = accept ? { accept } : {};
    const text = uiAuthFailure(page('/triage', headers), err, cfg);
    assert.equal(text.status, 401);
    assert.match(text.headers.get('content-type') || '', /^text\/plain/i);
    assert.equal(text.headers.get('cache-control'), 'no-store');
    assert.equal(await text.text(), 'missing proxy user');
  }
});

test('a browser 403 names the rejected login and links to sign-out', async () => {
  const cfg = config({
    AUTH_MODE: 'proxy',
    AUTH_LOGOUT_URL: 'https://auth.example.test/out?q="x"',
  });
  const err = new HttpError(403, 'forbidden', 'user is not allowlisted');
  const html = uiAuthFailure(
    page('/', { accept: 'text/HTML;q=0.9', 'x-auth-request-user': '<img src=x onerror=alert(1)>' }),
    err,
    cfg,
  );
  assert.equal(html.status, 403);
  assert.equal(html.headers.get('cache-control'), 'no-store');
  assert.match(html.headers.get('content-type') || '', /^text\/html/i);
  const body = await html.text();
  assert.match(body, /<title>Accès refusé · JRC Solutions<\/title>/);
  assert.match(body, /<h1>Accès refusé<\/h1>/);
  assert.match(body, /Ce compte GitHub n'est pas autorisé/);
  const lead = body.match(/<p class="lead">([\s\S]*?)<\/p>/)?.[1] ?? '';
  assert.equal(lead.includes('&lt;img'), false);
  assert.match(body, /<details>\s*<summary>Détails techniques<\/summary>[\s\S]*&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(body.includes('<details open'), false);
  assert.match(body, /user is not allowlisted/);
  assert.equal(body.includes('<img'), false);
  assert.match(body, /href="https:\/\/auth\.example\.test\/out\?q=&quot;x&quot;"/);
  assert.match(body, />Se déconnecter<\/a>/);
  assert.equal(body.includes('Se reconnecter'), false);
  assertSlateOrBlue(body);

  const text = uiAuthFailure(
    page('/', { accept: 'application/json', 'x-auth-request-user': 'stranger' }),
    err,
    cfg,
  );
  assert.equal(text.status, 403);
  assert.match(text.headers.get('content-type') || '', /^text\/plain/i);
  assert.equal(await text.text(), 'user is not allowlisted');

  const misconfigured = uiAuthFailure(
    page('/', { accept: 'text/html' }),
    new HttpError(500, 'misconfigured', 'production auth mode is not configured'),
    cfg,
  );
  assert.equal(misconfigured.status, 500);
  assert.match(misconfigured.headers.get('content-type') || '', /^text\/plain/i);
  assert.equal(await misconfigured.text(), 'production auth mode is not configured');
});
