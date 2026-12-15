# D11. One renderer

## Status

Accepted. Since [D23](0023-reader-site-glossary-and-book-clis-dropped.md) the annotation app is the only consumer.

## Context

Two Markdown renderers drift, and source-map offsets would no longer match the public page.

## Decision

There is one renderer.

## Consequence

`render()` in `src/modules/reading/domain/render/` is the only Markdown renderer. It is pure: no file access, all context through its options. The annotation reading view and the future export add-ons use it; an add-on must not bring a second Markdown pipeline (pandoc, markdown-it, or a private one). Highlights attach to its output through DOM ranges and never render the chapter again. Page scripts use only the source-map helpers (`#modules/reading/browser`).

Amended 2026-12-15: the implementation constraints of the former OpenSpec requirement "One pure renderer" are recorded here (D22, D23).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
