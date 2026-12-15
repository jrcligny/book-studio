# D20. Postgres is CloudNativePG on the VPS

## Status

Accepted

## Context

The database runs next to the service. A managed OVH database was considered and not chosen.

## Decision

Postgres is CloudNativePG on the VPS.

## Consequence

A single instance, with the Barman plugin on an 8 GB VPS recommended; a 4 GB VPS with a nightly `pg_dump` remains the documented fallback (SPEC section 13.5). An OVH managed database is not chosen.

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
