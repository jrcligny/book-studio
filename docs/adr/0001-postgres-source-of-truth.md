# D1. Postgres is the source of truth

## Status

Accepted

## Context

Annotations need a queryable history. A JSONL file in the book repository cannot be queried, and it forces merge rules the books repository should not carry.

## Decision

Postgres is the source of truth for annotation state.

## Consequence

One append-only `events` table; all state is derived from it (SPEC section 4).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
