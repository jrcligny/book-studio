# D6. Human login is oauth2-proxy

## Status

Superseded

## Context

Cloudflare Access was the original human gate. On 2026-12-14 the owner replaced it with oauth2-proxy in front of Traefik, still using GitHub, still only `jrcligny`.

## Decision

Human login is oauth2-proxy (GitHub, only `jrcligny`) in front of Traefik. Cloudflare Access is not used.

## Consequence

The app requires `AUTH_MODE=proxy` and `AUTH_ALLOWED_USERS`. `/mcp` and the reconcile Action use `bks_` API keys (SPEC section 14).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
