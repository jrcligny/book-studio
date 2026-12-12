#!/bin/sh
set -eu
# A mounted fixture or a fresh clone has no commits until this runs.
# Compose overrides NODE_ENV to development so AUTH_MODE=dev is accepted.
if [ -n "${BOOKS_PATH:-}" ] && [ -d "$BOOKS_PATH" ] && [ ! -d "$BOOKS_PATH/.git" ]; then
  git -C "$BOOKS_PATH" init -b "${BOOKS_BRANCH:-main}"
  git -C "$BOOKS_PATH" config user.email "book-studio@localhost"
  git -C "$BOOKS_PATH" config user.name "book-studio"
  git -C "$BOOKS_PATH" add -A
  git -C "$BOOKS_PATH" commit -m "local books snapshot"
fi
exec node modules/annotation/dist/server/entry.mjs
