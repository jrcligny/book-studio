# D21. A merge never resolves annotations automatically

## Status

Accepted

## Context

A green CI run on the books repository is not a human accepting a remark. The owner validates resolution in book-studio.

## Decision

Merging a pull request on the books repository never resolves annotations automatically (2026-12-08).

## Consequence

The owner always validates resolution in book-studio. The triage queue and the verdicts-to-validate view stay the primary validation surface. The AI never marks an annotation resolved. Discussion of the remark lives in the annotation thread, which may link the related pull request (`pr_url` and/or `pr`). Pull-request review comments are not synced, and the service never writes to GitHub. A reconcile notification may include PR metadata (PR number, merge SHA, `merged_by`) for display only. It does not change status, and the service never reads pull-request text (SPEC sections 8.2, 10.3, 11.6).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
