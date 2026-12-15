# D9. Humans decide

## Status

Accepted

## Context

An AI can propose a verdict. Resolution, triage, reopening, and recategorizing change the review state and stay with the human reviewer.

## Decision

Humans decide. Triage, resolution, and reopening are human only. The AI proposes a verdict; a human validates it.

## Consequence

SPEC section 11.6. The roles `ai-reader`, `ai-judge`, and `ai-writer` cannot submit `resolved`, `reopened`, `triaged`, or `recategorized`.

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
