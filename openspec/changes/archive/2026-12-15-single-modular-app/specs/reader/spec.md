# Reader delta

## ADDED Requirements

### Requirement: Book structure
The reader SHALL load `books.yml`, `<book>/book.yml`, and optional `<book>/reader.yml`. When `book.yml` is absent, the structure SHALL come from the book README. Unknown YAML keys MUST be ignored. A piece's id SHALL be its URL segment in the annotation app.

#### Scenario: Piece id is the URL
- **GIVEN** a piece whose id is `chapter-2`
- **WHEN** the annotation app links to it
- **THEN** the URL uses `chapter-2`
- **AND** renaming the Markdown file does not change the URL unless the id changes

### Requirement: The reading view shows the rendered chapter
The annotation reading view SHALL show the chapter HTML rendered from the normalised Markdown. Highlights SHALL attach to that HTML without rendering the chapter again. Raw HTML in a chapter MUST NOT be emitted. The renderer's design is [ADR 0011](../../../../../docs/adr/0011-one-renderer.md).

#### Scenario: Chapter HTML is not re-rendered by the app
- **GIVEN** a chapter with annotations
- **WHEN** the annotation app shows the reading view
- **THEN** the article is the rendered chapter
- **AND** annotation highlights attach through DOM ranges and do not render the article again

#### Scenario: Raw HTML in a chapter is not emitted
- **GIVEN** chapter Markdown that contains a raw HTML tag
- **WHEN** the reader renders it
- **THEN** that tag is not passed through as HTML

## MODIFIED Requirements

### Requirement: English chrome and themes
Annotation app chrome MUST be English, with `lang="en"` on the document and the book language on book content. The theme MUST be light, dark, or system, stored as `reader-theme`, and applied before first paint.

#### Scenario: No theme flash
- **GIVEN** a stored theme of dark
- **WHEN** the document starts to paint
- **THEN** an inline script has already set the dark class
- **AND** `color-scheme` matches that choice

#### Scenario: System theme follows the platform
- **GIVEN** no stored theme
- **WHEN** the platform color scheme changes
- **THEN** the page follows `prefers-color-scheme`

## REMOVED Requirements

### Requirement: Book configuration
**Reason**: `glossary.yml` and the `check` command are dropped (D23). Replaced by "Book structure".
**Migration**: Keep `book.yml` consistent with the book README by review.

### Requirement: Glossary linking
**Reason**: The glossary feature is dropped (D23). The annotation app never linked glossary terms.
**Migration**: None. Glossary chapters stay ordinary Markdown pieces.

### Requirement: Static site does not ship annotation data
**Reason**: The reader's static Pages site is dropped (D23).
**Migration**: None. The annotation app is the only reading view.

### Requirement: Published package contract
**Reason**: Packages are dropped (D22); the reader is a module of the single app and is not published.
**Migration**: None.

### Requirement: One pure renderer
**Reason**: "Pure, no disk, the same function in Node and in the browser" is implementation. The user-visible part is now "The reading view shows the rendered chapter".
**Migration**: [ADR 0011](../../../../../docs/adr/0011-one-renderer.md), [ADR 0022](../../../../../docs/adr/0022-single-modular-app.md), and the reading module README.
