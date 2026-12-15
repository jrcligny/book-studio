# D16. Annotation and translation are separate modules

## Status

Accepted. Amended by [D22](0022-single-modular-app.md): modules live under `src/modules/` and share `src/shared/` instead of packages.

## Context

Translation is a later product. Sharing a database schema or a UI route with annotations would couple two lifecycles.

## Decision

Annotation and translation are separate modules.

## Consequence

Separate Postgres schemas, events, UI routes, and MCP tools. Neither module imports the other. They share only `packages/reader`, `packages/anchoring`, and `packages/platform` (SPEC section 3.5).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
