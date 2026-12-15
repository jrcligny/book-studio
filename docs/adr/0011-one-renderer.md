# D11. One renderer

## Status

Accepted

## Context

Two Markdown renderers drift, and source-map offsets would no longer match the public page.

## Decision

There is one renderer.

## Consequence

The reading view of the service is `packages/reader` in app mode, the same `render()` as the GitHub Pages site (reader SPEC §12).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
