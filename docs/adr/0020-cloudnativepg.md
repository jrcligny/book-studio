# D20. Postgres is CloudNativePG on the VPS

## Status

Superseded (2026-12-14). Production runs on one OVH VPS managed by Coolify v4, with Traefik and Postgres; see [docs/deploy/COOLIFY.md](../deploy/COOLIFY.md). Postgres is a Coolify-managed database; there is no CloudNativePG.

## Context

The database runs next to the service. A managed OVH database was considered and not chosen.

## Decision

Postgres is CloudNativePG on the VPS.

## Consequence

A single instance, with the Barman plugin on an 8 GB VPS recommended; a 4 GB VPS with a nightly `pg_dump` remains the documented fallback (SPEC section 13.5). An OVH managed database is not chosen.

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
