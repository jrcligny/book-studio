# D23. The reader's Pages site, the glossary feature, and the book CLIs are dropped

## Status

Accepted (2026-12-15)

## Context

The reader carried a static Astro site meant for GitHub Pages of the books repository, glossary linking and tooltips driven by `glossary.yml`, and book-maintenance commands (`check`, `report`, `init-books`, `init-glossary`, `gen-glossary`). The site was never deployed: its workflow was never installed in the books repository. The annotation app never passed a glossary to the renderer, so glossary links never reached it.

## Decision

The owner dropped all three on 2026-12-15. The renderer, the source map, book configuration (`books.yml`, `book.yml`, optional `reader.yml`) and category resolution stay, because the annotation app uses them. The theme toggle moves into the annotation app.

## Consequence

The books repository carries no `tools/reader`, no `glossary.yml`, and no Pages workflow; its book configuration was added without them in ai-generated-books#23. D11 (one renderer) still holds, for the annotation app only. Anyone who wants a public reading site later starts from a new decision.
