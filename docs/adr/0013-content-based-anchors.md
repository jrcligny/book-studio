# D13. Anchors are content-based hunks

## Status

Accepted

## Context

A stored character offset breaks as soon as a paragraph above the remark is edited. The quote and its context survive.

## Decision

Anchors are content-based hunks.

## Consequence

`exact` + `prefix` + `suffix` are authoritative; a stored position is an optional hint (SPEC section 5.1).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
