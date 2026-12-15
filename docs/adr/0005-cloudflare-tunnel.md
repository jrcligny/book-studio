# D5. Exposure only through a Cloudflare Tunnel

## Status

Superseded (2026-12-14). Production runs on one OVH VPS managed by Coolify v4, with Traefik and Postgres; see [docs/deploy/COOLIFY.md](../deploy/COOLIFY.md). Traefik on the VPS is the entry point; no Cloudflare Tunnel.

## Context

The VPS should not accept inbound connections from the internet. Publication is an outbound tunnel.

## Decision

The service is exposed only through a Cloudflare Tunnel. No port is open on the VPS.

## Consequence

`cloudflared` runs in the cluster and connects outbound. The firewall is deny-all inbound (SPEC section 13.3).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
