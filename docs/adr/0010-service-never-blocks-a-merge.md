# D10. The service never blocks a merge

## Status

Accepted

## Context

Book publication must not wait on the annotation service. A missed reconcile is recovered later.

## Decision

The service never blocks a merge.

## Consequence

A new default-branch commit re-anchors open annotations and fills the triage queue (SPEC section 10).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
