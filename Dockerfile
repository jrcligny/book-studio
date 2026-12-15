# Production image for the annotation service (Astro SSR, JSON API, and MCP).
# Coolify v4 builds this file. Do not deploy docker-compose.yml.
# Traefik terminates HTTPS. The process speaks HTTP on PORT (default 3000).

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY astro.config.mjs tsconfig.json serve.ts migrate.ts ./
COPY src ./src
COPY sql ./sql
COPY public ./public
# The event schema is read at runtime to validate every appended event.
COPY docs/annotations/annotation-event.schema.json ./docs/annotations/annotation-event.schema.json
RUN npm run build \
  && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /books /tmp/annot-cache \
  && chown -R node:node /books /tmp/annot-cache
WORKDIR /app
COPY --from=build --chown=node:node /app /app
COPY deploy/docker-entrypoint.sh /entrypoint.sh
RUN chmod 0755 /entrypoint.sh
# The entrypoint starts as root only to chown the /books volume, then execs
# the server as uid 1000 (node). NODE_ENV=production refuses to listen until
# AUTH_MODE=proxy and AUTH_ALLOWED_USERS are set.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    BOOKS_PATH=/books \
    BOOKS_REMOTE=https://github.com/jrcligny/ai-generated-books \
    BOOKS_REF=main \
    ANNOT_CACHE=/tmp/annot-cache \
    GIT_TERMINAL_PROMPT=0
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/entrypoint.sh"]
