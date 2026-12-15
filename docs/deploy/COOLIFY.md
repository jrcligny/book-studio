# Deploy the annotation service on Coolify v4

Hostname: `https://book-studio.jrc-solutions.ovh`.

DNS for `*.jrc-solutions.ovh` is a wildcard A record at OVH pointing at the VPS. Traefik on Coolify terminates HTTPS. The app speaks HTTP. Cloudflare is not in front of this domain.

`docker-compose.yml` is for local development only. Coolify builds the repository `Dockerfile`. Postgres 16 is a separate Coolify database. The app is one service: Astro SSR, the JSON API, and MCP.

The process listens on `0.0.0.0` and `PORT` (default **3000**).

| Probe | Path | Meaning |
|---|---|---|
| Liveness | `GET /healthz` | 200 when the process is listening. No database check. Unauthenticated. |
| Readiness | `GET /readyz` | 200 when Postgres accepts `SELECT 1` and the books checkout has a commit. Otherwise 503. Unauthenticated. |

The image `HEALTHCHECK` calls `/healthz`. In Coolify, set the health check path to `/healthz` and the port to `3000`. Use `/readyz` instead if a deploy should stay unhealthy until Postgres and the books checkout are usable. The first start clones the books repository, so give the health check a start period of at least 90 seconds.

## What you do in Coolify

1. Confirm `book-studio.jrc-solutions.ovh` resolves to the VPS (the wildcard A record already does). Do not proxy the name through Cloudflare.
2. Create a project.
3. Add **PostgreSQL 16**. Leave the public port disabled. Copy the **internal** URL (`postgres://…` using the Docker DNS name, not the public host) for `DATABASE_URL`. URL-encode any reserved characters in the password.
4. Add a **GitHub App** resource for `jrcligny/book-studio`, branch `main`.
5. Build pack: **Dockerfile**. Dockerfile location: `/Dockerfile`. Base directory: `/`.
6. Port exposed: **3000**. Do not map that port onto the public host interface. Traefik is the only client.
7. Domain: `https://book-studio.jrc-solutions.ovh`.
8. Health check: path `/healthz`, port `3000`, method GET.
9. Persistent volume mounted at `/books` (name it `books`). Restarts then keep the clone. The entrypoint `chown`s that directory to uid 1000 and then runs the server as the `node` user.
10. Set the environment variables in the next section. Mark `DATABASE_URL` as a secret.
11. Deploy. The container exits until `AUTH_MODE=proxy` and `AUTH_ALLOWED_USERS` are set. That is intentional.
12. Wire Traefik forward-auth (below) before treating the site as logged in. The app checks the header itself, and it trusts that header only because Traefik overwrites it.

## Environment variables

Required when `NODE_ENV=production` (the image sets `NODE_ENV`):

| Name | Value |
|---|---|
| `DATABASE_URL` | Internal Postgres URL |
| `AUTH_MODE` | `proxy` |
| `AUTH_ALLOWED_USERS` | `jrcligny` |

The image already sets these, so you only override them to change the default:

| Name | Default |
|---|---|
| `HOST` | `0.0.0.0` |
| `PORT` | `3000` |
| `BOOKS_PATH` | `/books` |
| `BOOKS_REMOTE` | `https://github.com/jrcligny/ai-generated-books` |
| `BOOKS_REF` | `main` (`BOOKS_BRANCH` is used only when `BOOKS_REF` is unset) |
| `ANNOT_CACHE` | `/tmp/annot-cache` |
| `AUTH_PROXY_USER_HEADER` | `X-Auth-Request-User` |

Optional, empty unless you need them:

| Name | Purpose |
|---|---|
| `BOOKS_OWNER` | Default `jrcligny` |
| `BOOKS_NAME` | Default `ai-generated-books` |
| `BOOKS_DEPLOY_KEY` | Path or PEM of a read-only deploy key. Not used for the public HTTPS remote. |
| `BOOKS_KNOWN_HOSTS` | Path or contents of `known_hosts` for an SSH remote. |
| `AUTH_LOGOUT_URL` | Header link « Se déconnecter ». Proxy default: `https://auth.jrc-solutions.ovh/oauth2/sign_out?rd=https%3A%2F%2Fbook-studio.jrc-solutions.ovh%2F`. Unset in dev hides the link. |
| `AUTH_LOGIN_URL` | « Se reconnecter avec GitHub » on the 401 page. Default `https://book-studio.jrc-solutions.ovh/`. The proxy redirects that request to GitHub. |
| `DEV_AI_MODEL` | Label stored on MCP events. Not a credential. |
| `ANNOT_INLINE_JOBS` | Default on. `0` does not start a worker. |
| `ANNOT_CONTEXT_LINES`, `ANNOT_CONTEXT_MIN`, `ANNOT_CONTEXT_MAX`, `ANNOT_FUZZY_ACCEPT`, `ANNOT_AMBIGUITY_DELTA`, `ANNOT_SEARCH_WINDOW`, `ANNOT_W_QUOTE`, `ANNOT_W_CONTEXT`, `ANNOT_RENAME_SIMILARITY`, `ANNOT_SCOPE_GUARD_TOLERANCE` | Re-anchor thresholds. Unset keeps the spec defaults. |

`AUTH_MODE=dev` is refused in production. Do not set it to force a boot.

The full commented list is `.env.example`.

## Auth

Human login is **oauth2-proxy** at `auth.jrc-solutions.ovh`, GitHub login restricted to `jrcligny`, cookie domain `.jrc-solutions.ovh`. Traefik forward-auth on `book-studio.jrc-solutions.ovh` runs that check and sets:

- `X-Auth-Request-User` (the GitHub login; this is what `AUTH_ALLOWED_USERS` matches)
- `X-Auth-Request-Email`

Traefik must overwrite those headers so a browser cannot supply them. The app allows only logins in `AUTH_ALLOWED_USERS`. Missing header: 401. Any other login: 403.

A browser (`Accept` includes `text/html`) gets a French page in the same style as the oauth2-proxy templates (`Cache-Control: no-store`, no external assets, slate and indigo). 401 is titled « Session expirée » and its button is « Se reconnecter avec GitHub », linking to `AUTH_LOGIN_URL`. 403 is titled « Accès refusé » and its button is « Se déconnecter », linking to `AUTH_LOGOUT_URL`. The status, the error message, and the rejected login stay in a collapsed « Détails techniques ». `/api/*` and `/mcp` stay JSON even when the client accepts HTML. Any other `Accept` stays plain text. `/mcp` Bearer authentication is unchanged.

Once signed in, the header shows the proxy login and a « Se déconnecter » link. The link is an ordinary anchor to `AUTH_LOGOUT_URL` (full-page navigation). In dev mode that link is hidden unless `AUTH_LOGOUT_URL` is set.

Paths without the proxy header: `/healthz`, `/readyz`, and `/mcp`. Everything else, including `/api/v1/*` and the UI, requires the header. `/mcp` requires `Authorization: Bearer` and an API key of role `mcp`.

On the Coolify application, add these Traefik labels. Replace `oauth2-proxy` with the container name of the proxy already running on the VPS (its public name is `auth.jrc-solutions.ovh`). `authResponseHeaders` is what makes Traefik set, and overwrite, the two headers.

```text
traefik.http.middlewares.annot-forward-auth.forwardauth.address=http://oauth2-proxy:4180/oauth2/auth
traefik.http.middlewares.annot-forward-auth.forwardauth.trustForwardHeader=true
traefik.http.middlewares.annot-forward-auth.forwardauth.authResponseHeaders=X-Auth-Request-User,X-Auth-Request-Email
traefik.http.routers.book-studio-open.rule=Host(`book-studio.jrc-solutions.ovh`) && (Path(`/healthz`) || Path(`/readyz`) || Path(`/mcp`))
traefik.http.routers.book-studio-open.entrypoints=https
traefik.http.routers.book-studio-open.tls=true
traefik.http.routers.book-studio-open.priority=10000
traefik.http.routers.book-studio-open.service=book-studio-open
traefik.http.services.book-studio-open.loadbalancer.server.port=3000
```

Attach `annot-forward-auth` to the Coolify-generated HTTPS router for this app (Coolify's middleware field, or `traefik.http.routers.<coolify-router>.middlewares=annot-forward-auth`). Do not attach it to `book-studio-open`. That second router is the exception for the health checks (no cookie) and for `/mcp` (Grok sends a bearer key, not the GitHub cookie). The app still rejects `/mcp` without a valid key, and it still rejects every other route without the proxy header.

If Traefik cannot resolve the oauth2-proxy container, set the forward-auth address to `https://auth.jrc-solutions.ovh/oauth2/auth` instead. The cookie domain is already `.jrc-solutions.ovh`.

Do not publish port 3000. A client that reaches the container directly can forge the user header.

## First API key

1. Open `https://book-studio.jrc-solutions.ovh/keys` after the proxy lets you in as `jrcligny`.
2. Create a key named for Grok with role **mcp**. Copy the `bks_…` value. It is shown once. Put it in the MCP client as `Authorization: Bearer <key>`. The URL is `https://book-studio.jrc-solutions.ovh/mcp`.
3. Create a key named for GitHub Actions with role **ci**. Copy it into the books repository secret `ANNOT_TOKEN`.
4. Revoke a key on the same page if it leaks. A revoked key returns 401.

The database stores the SHA-256 hash, a short prefix, the name, the role, and timestamps. It does not store the secret.

## Books repository

If `/books` is empty, startup runs:

```text
git clone --branch "$BOOKS_REF" --single-branch "$BOOKS_REMOTE" /books
```

Defaults: `https://github.com/jrcligny/ai-generated-books` and branch `main`. That clone does not mark annotations processed. On `POST /api/v1/reconcile` the service fetches and hard-resets the local branch to the remote tip. Keep the Coolify volume on `/books` so a restart does not clone again. Git is in the runtime image.

A read-only deploy key is optional and only for a private remote (`BOOKS_DEPLOY_KEY`, `BOOKS_KNOWN_HOSTS`).

## Reconcile Action

Copy `deploy/workflows/notify-annot.yml` to `jrcligny/ai-generated-books` as `.github/workflows/notify-annot.yml`. This repository does not write `.github/workflows`.

Secrets on **ai-generated-books**:

| Secret | Value |
|---|---|
| `ANNOT_URL` | `https://book-studio.jrc-solutions.ovh` |
| `ANNOT_TOKEN` | the `ci` API key (`bks_…`), not a Cloudflare token |

The Action sends `Authorization: Bearer`. The body never resolves an annotation.

## Service layout

The image starts `modules/annotation/serve.ts`. Under `modules/annotation/src/`:

- `domain/` is the projection and the state machine.
- `application/` is one use case per file, behind ports.
- `infrastructure/` is Postgres, the git mirror, the filesystem, and crypto.
- `interface/` is HTTP, MCP, and the Astro pages.
- `config/` reads the environment once.
- `compose.ts` is the composition root. The interface does not import infrastructure directly.

There is no `lib/`.

## Migrations

Startup applies every file in `modules/annotation/sql/` inside a transaction and an advisory lock. The SQL is idempotent (`IF NOT EXISTS`, and the api-key table the same way). To run it once by hand inside the image:

```text
node --experimental-strip-types modules/annotation/migrate.ts
```

## Local development

`docker compose up --build` from the repository root is the dev stack: Postgres published on 5432, password `annot`, `AUTH_MODE=dev`, fixture book mounted at `/books`. It is not a production deployment.

`docker-compose.prod.yml` is only an illustration: variables instead of passwords, Postgres with no host port. Coolify does not use it.
