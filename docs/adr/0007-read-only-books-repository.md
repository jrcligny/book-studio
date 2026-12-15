# D7. The annotation module only reads the books repository

## Status

Accepted

## Context

The service must see new chapters. It must not become a writer on the books repository: that credential would let a bug or a prompt push commits.

## Decision

The annotation module only reads the books repository. New default-branch commits are announced by a GitHub Action in that repository that calls `POST /api/v1/reconcile` with a Bearer API key of role `ci`.

## Consequence

A read-only deploy key remains optional for a private remote. There is no poller and no webhook. A lost notification is recovered only by the manual Reconcile now button (SPEC section 10). The service never calls the GitHub API and never runs `git push`.

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
