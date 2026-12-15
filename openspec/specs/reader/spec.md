# Reader

## Purpose

Status: implemented in `packages/reader` (`@jrcligny/reader`).

The reader is the one Markdown renderer and static site shell shared by the public GitHub Pages site of the books and by the annotation reading view. It maps every displayed character of an annotatable block back to the normalised Markdown source, and it never stores annotations. Architecture, URLs, and the package contract are in [docs/reader/SPEC.md](../../../docs/reader/SPEC.md). Decisions to keep the code in this repository are D11 and D19 in [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §3.1 and §16 of the reader spec.

## Requirements

### Requirement: One pure renderer
`render(markdown)` SHALL return HTML and a source map without reading the disk, and the same function SHALL run in Node and in the browser. The static site and the annotation app MUST inject that HTML unchanged.

#### Scenario: Chapter HTML is not re-rendered by the app
- **GIVEN** a chapter rendered by `render()`
- **WHEN** the annotation app shows the reading view
- **THEN** the article HTML is the renderer output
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

### Requirement: Book configuration
The reader SHALL load `books.yml`, `book.yml`, `glossary.yml`, and optional `reader.yml`. Unknown YAML keys MUST be ignored. `check` MUST fail when `book.yml` disagrees with the book README, when a written file is missing, or when the glossary page differs from the page generated from `glossary.yml`.

#### Scenario: Missing written chapter
- **GIVEN** a `book.yml` entry with status `written` whose file is absent
- **WHEN** `check` runs
- **THEN** the command fails

#### Scenario: Piece id is the URL
- **GIVEN** a piece whose id is `chapter-2`
- **WHEN** the site builds links
- **THEN** the page URL uses `chapter-2`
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

### Requirement: Glossary linking
Glossary matches SHALL be longest-match, per text node, outside headings, code, links, captions, Mermaid sources, and the glossary page. Default density MUST link the first occurrence of each entry on the page. `link: never` MUST NOT link. A `see` entry MUST link to its target.

#### Scenario: Longer term wins
- **GIVEN** glossary entries for a short term and a longer phrase that contains it
- **WHEN** the phrase occurs in a paragraph
- **THEN** only the longer phrase is linked
- **AND** the links do not nest

#### Scenario: Tooltip without JavaScript
- **GIVEN** a glossary link in the article
- **WHEN** the page is read without JavaScript
- **THEN** the link still leads to the glossary entry

### Requirement: English chrome and themes
Site chrome MUST be English, with `lang="en"` on the document and the book language on book content. The theme MUST be light, dark, or system, stored as `reader-theme`, and applied before first paint. Book content inside chrome SHALL carry the book's language.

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

### Requirement: Static site does not ship annotation data
The public static build MUST NOT import annotation islands or embed annotation records. Endpoints for a piece SHALL include `page.json` with the source map. Search MUST index only the book article, in French.

#### Scenario: Public build has no annotation payload
- **GIVEN** the static site build
- **WHEN** its output is inspected
- **THEN** it contains no annotation events
- **AND** the article markup is still the shared renderer output

### Requirement: Published package contract
The library export SHALL include `render`, source-map conversions, `normalizeSource`, the loaders, and `buildSiteModel`. It MUST NOT export journal checks or the CLI. Until 1.0 a minor MAY be breaking. After 1.0 a break of `render()`, `SourceMap.version`, or the run invariant MUST be a major bump.

#### Scenario: Service pins a version
- **GIVEN** the annotation module depending on `@jrcligny/reader`
- **WHEN** the reader changes the source-map run invariant
- **THEN** that change is a major version after 1.0
- **AND** the module adopts it by upgrading its pinned version

## Related

- Architecture and the full contract: [docs/reader/SPEC.md](../../../docs/reader/SPEC.md)
- How annotations use the source map: [anchoring](../anchoring/spec.md) and [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §5
- Download links the reader will show once artifacts exist: [exports](../exports/spec.md)
