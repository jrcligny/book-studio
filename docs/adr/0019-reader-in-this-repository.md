# D19. The reader lives in this repository

## Status

Accepted

## Context

The renderer is shared by the annotation service and the public book site. The book content stays in the books repository.

## Decision

The reader is implemented in this repository, as `packages/reader`.

## Consequence

The books, category files, hand-written cheat-sheet sources, and the GitHub Pages site stay in `ai-generated-books`. The code still lives in `tools/reader` there until that move is finished (SPEC section 3.5).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
