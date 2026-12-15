# D18. GitHub remains the identity provider, through oauth2-proxy

## Status

Superseded

## Context

The owner already has a GitHub account. On 2026-12-14 the identity path became oauth2-proxy rather than Cloudflare Access. There is no second identity provider.

## Decision

GitHub remains the identity provider, through oauth2-proxy rather than Cloudflare Access. The owner is the only allowlisted human.

## Consequence

Further people are extra entries in `AUTH_ALLOWED_USERS`. There is no one-time PIN and no Google IdP (SPEC section 14).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
