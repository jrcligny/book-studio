#!/usr/bin/env bash
# Publish the OpenSpec site to the orphan branch gh-pages.
#
# GitHub Pages must use "Deploy from a branch", branch gh-pages, folder / (root).
# From a clean checkout of main:
#
#   npm run validate:specs
#   npm run publish:specs
#
# The script installs site/ dependencies, builds with SPECS_BASE (default
# /book-studio), adds .nojekyll, and pushes site/dist to gh-pages. The branch
# has no history in common with main. A later switch of the Pages source to
# GitHub Actions leaves this branch unused.
#
# SPECS_BASE overrides the base path. PAGES_REMOTE (default origin) and
# PAGES_BRANCH (default gh-pages) override the destination. Publishing from a
# branch other than main requires PUBLISH_FROM set to that branch name.

set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"

remote="${PAGES_REMOTE:-origin}"
branch="${PAGES_BRANCH:-gh-pages}"
base="${SPECS_BASE:-/book-studio}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "publish-specs: not inside a git repository" >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "publish-specs: working tree is dirty. Commit or stash changes first." >&2
  exit 1
fi

current=$(git rev-parse --abbrev-ref HEAD)
if [[ "$current" == "HEAD" ]]; then
  echo "publish-specs: detached HEAD. Check out main." >&2
  exit 1
fi
if [[ "$current" != "main" && "${PUBLISH_FROM:-}" != "$current" ]]; then
  echo "publish-specs: refusing to publish from '$current'. Check out main, or set PUBLISH_FROM=$current." >&2
  exit 1
fi

if [[ "$current" == "main" ]]; then
  git fetch "$remote" main
  if [[ "$(git rev-parse HEAD)" != "$(git rev-parse "$remote/main")" ]]; then
    echo "publish-specs: HEAD is not $remote/main. Fast-forward main before publishing." >&2
    exit 1
  fi
fi

echo "publish-specs: installing site dependencies"
( cd "$root/site" && npm ci )

echo "publish-specs: building site (SPECS_BASE=$base)"
( cd "$root/site" && SPECS_BASE="$base" npm run build )

dist="$root/site/dist"
if [[ ! -f "$dist/index.html" ]]; then
  echo "publish-specs: $dist/index.html is missing" >&2
  exit 1
fi

sha=$(git rev-parse --short HEAD)
full=$(git rev-parse HEAD)
remote_url=$(git remote get-url "$remote")
tmp=$(mktemp -d)
cleanup() {
  rm -rf "$tmp"
}
trap cleanup EXIT

export GIT_TERMINAL_PROMPT=0

if git ls-remote --exit-code --heads "$remote" "$branch" >/dev/null 2>&1; then
  git clone --branch "$branch" --single-branch --depth 1 "$remote_url" "$tmp"
else
  git init -b "$branch" "$tmp"
  git -C "$tmp" remote add origin "$remote_url"
fi

find "$tmp" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -a "$dist/." "$tmp/"
: > "$tmp/.nojekyll"

git -C "$tmp" add -A
if git -C "$tmp" diff --cached --quiet; then
  echo "publish-specs: $branch already matches this build ($sha)"
  exit 0
fi

git -C "$tmp" commit -m "$(cat <<EOF
Publish specifications site from ${sha}

Built from ${full} with SPECS_BASE=${base}.
EOF
)"

git -C "$tmp" push origin "HEAD:refs/heads/${branch}"
echo "publish-specs: pushed ${branch} from ${sha}"
echo "publish-specs: Pages source is Deploy from a branch, ${branch}, folder /."
echo "publish-specs: https://jrcligny.github.io/book-studio/"
