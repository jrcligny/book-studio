# D5. Exposure only through a Cloudflare Tunnel

## Status

Accepted

## Context

The VPS should not accept inbound connections from the internet. Publication is an outbound tunnel.

## Decision

The service is exposed only through a Cloudflare Tunnel. No port is open on the VPS.

## Consequence

`cloudflared` runs in the cluster and connects outbound. The firewall is deny-all inbound (SPEC section 13.3).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
