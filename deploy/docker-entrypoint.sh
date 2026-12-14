#!/bin/sh
# Shared by the local image and the Coolify image.
# docker-compose.yml is for development only. Production is Coolify, which
# builds the Dockerfile and does not use compose. See docs/deploy/COOLIFY.md.
set -eu

if [ "$(id -u)" = 0 ]; then
  books="${BOOKS_PATH:-/books}"
  cache="${ANNOT_CACHE:-/tmp/annot-cache}"
  mkdir -p "$books" "$cache"
  chown -R node:node "$books" "$cache"
  if command -v runuser >/dev/null 2>&1; then
    exec runuser -u node -- "$0"
  fi
  exec su --preserve-environment node -s /bin/sh -c "exec \"$0\""
fi

cd /app
exec node --experimental-strip-types ./modules/annotation/serve.ts
