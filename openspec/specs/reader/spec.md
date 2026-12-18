# Reader

## Purpose

Status: implemented, used by the annotation app.

The reader is the one Markdown renderer of book-studio. It renders a chapter for the annotation reading view, maps every displayed character of an annotatable block back to the normalised Markdown source, loads the book structure, and resolves annotation categories. It never stores annotations. The details are in [docs/reader/SPEC.md](../../../docs/reader/SPEC.md); decisions are D11, D19, D22, and D23 in [docs/adr](../../../docs/adr/README.md).

## Requirements

### Requirement: The reading view shows the rendered chapter
The annotation reading view SHALL show the chapter HTML rendered from the normalised Markdown. Highlights SHALL attach to that HTML without rendering the chapter again. Raw HTML in a chapter MUST NOT be emitted. The renderer's design is [ADR 0011](../../../docs/adr/0011-one-renderer.md).

#### Scenario: Chapter HTML is not re-rendered by the app
- **GIVEN** a chapter with annotations
- **WHEN** the annotation app shows the reading view
- **THEN** the article is the rendered chapter
- **AND** annotation highlights attach through DOM ranges and do not render the article again

#### Scenario: Raw HTML in a chapter is not emitted
- **GIVEN** chapter Markdown that contains a raw HTML tag
- **WHEN** the reader renders it
- **THEN** that tag is not passed through as HTML

### Requirement: Source normalisation
The reader MUST normalise a chapter to LF line endings and Unicode NFC before any offset is assigned. Positions SHALL refer only to that normalised text, and rendering MUST NOT change the source text.

#### Scenario: CRLF and decomposed accents
- **GIVEN** Markdown that uses CRLF and a decomposed accented character
- **WHEN** the source is normalised
- **THEN** line endings are LF and the text is NFC
- **AND** later offsets refer to that normalised string

### Requirement: Source map invariant
Each annotatable leaf block SHALL carry a stable `data-sid` and a UTF-16 source range. For every run `[offset, sourceStart, length]` the block text slice MUST equal the source slice, and the block `textContent` length MUST equal the block's recorded length.

#### Scenario: Fidelity of a mapped run
- **GIVEN** a rendered page and its source map
- **WHEN** a run is compared with the normalised source
- **THEN** `block.textContent` at that offset equals `source` at the run's start and length
- **AND** text with no run, such as a decoded entity, maps to no source position

#### Scenario: Generated chrome is outside the map
- **GIVEN** a heading anchor or a Mermaid SVG added by the renderer
- **WHEN** the page is mapped
- **THEN** that generated element is marked as generated
- **AND** it contributes no text inside an annotatable block

### Requirement: Selection conversion
A DOM selection SHALL be converted to block offsets and then to a source range in both UTF-16 and Unicode code points. Highlighting an annotation MUST go from a confirmed source range back to rendered ranges, never from a stored position alone.

#### Scenario: A selection that crosses emphasis
- **GIVEN** a selection that starts inside emphasised text
- **WHEN** the selection is converted to a source range
- **THEN** the quote includes the Markdown emphasis markers
- **AND** the result reports both UTF-16 and code-point offsets

### Requirement: Book structure
The reader SHALL load `books.yml`, `<book>/book.yml`, and optional `<book>/reader.yml`. When `book.yml` is absent, the structure SHALL come from the book README. Unknown YAML keys MUST be ignored. A piece's id SHALL be its URL segment in the annotation app.

#### Scenario: Piece id is the URL
- **GIVEN** a piece whose id is `chapter-2`
- **WHEN** the annotation app links to it
- **THEN** the URL uses `chapter-2`
- **AND** renaming the Markdown file does not change the URL unless the id changes

### Requirement: Category resolution
`resolveCategories` MUST start from the base list, or from an empty list when `extends` is `none`. It MUST reject an unknown remove, a remove of `structure`, `fact_check`, or `example`, an override of an unknown id, and an add of an existing id. The result MUST still contain those three protected categories.

#### Scenario: Protected category removed
- **GIVEN** a book file that removes `fact_check`
- **WHEN** categories are resolved
- **THEN** resolution fails
- **AND** the error names the protected category

#### Scenario: Book without a category file
- **GIVEN** a book with no `annotation-categories.yml`
- **WHEN** categories are loaded
- **THEN** the base list is returned unchanged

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

### Requirement: Callout palette
Key callouts MUST be amber and tip callouts MUST be blue, in the light theme and in the dark theme. Other callout types SHALL keep their own hues.

#### Scenario: Light and dark
- **GIVEN** a key callout and a tip callout
- **WHEN** the page is shown in either theme
- **THEN** the key hue is amber and the tip hue is blue


### Requirement: Books home page distinguishes an empty repository from a load failure
The books home page SHALL list the books at the default-branch tip. When the repository genuinely contains no books, it SHALL show an empty state saying there are no books at the default-branch tip. When the books cannot be loaded or extracted, the home page MUST NOT show that empty state: it SHALL answer with HTTP 500 and a message saying the books could not be loaded, and the failure SHALL be logged on the server.

#### Scenario: Repository with books
- **GIVEN** a books repository whose default-branch tip contains books
- **WHEN** the owner opens the home page
- **THEN** the page lists those books

#### Scenario: Repository without books
- **GIVEN** a books repository whose default-branch tip contains no books
- **WHEN** the owner opens the home page
- **THEN** the page shows the empty state "No books at the default-branch tip"

#### Scenario: Books cannot be loaded
- **GIVEN** a books repository whose tip cannot be extracted or read
- **WHEN** the owner opens the home page
- **THEN** the response status is 500 and the page says the books could not be loaded
- **AND** the page does not say there are no books
- **AND** the server log records the failure

## Related

- The full contract: [docs/reader/SPEC.md](../../../docs/reader/SPEC.md)
- How annotations use the source map: [anchoring](../anchoring/spec.md) and [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §5
- Export add-ons that reuse the renderer: [exports](../exports/spec.md)
