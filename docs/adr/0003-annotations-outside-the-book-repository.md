# D3. Annotations do not live in the book repository

## Status

Accepted

## Context

Putting remarks next to the chapters couples review state to book history and makes every annotation a commit.

## Decision

Annotations do not live in the book repository.

## Consequence

No `<book>/.annotations/`, no `merge=union`, no append-only CI step, no annotation commits, no journal renames.

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
