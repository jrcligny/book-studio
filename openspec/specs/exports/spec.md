# Exports

## Purpose

Status: specified, not built. Export add-ons come after the annotation MVP and before translation.

A book can opt in to a print PDF and to chapter cheat sheets. How the exports are built, the add-on interface, and the migration off the unmerged pandoc and markdown-it chains are [docs/exports/DESIGN.md](../../../docs/exports/DESIGN.md). What the reader must do is [docs/reader/SPEC.md](../../../docs/reader/SPEC.md) §7.

## Requirements

### Requirement: Exports match the reading view
An exported artifact SHALL show each piece's text, headings, and diagrams as the annotation reading view renders them, in the order of `book.yml`. Book content SHALL stay in `jrcligny/ai-generated-books`. How add-ons reuse the renderer is [docs/exports/DESIGN.md](../../../docs/exports/DESIGN.md) §2.

#### Scenario: PDF build of a chapter
- **GIVEN** a book whose pieces are listed in `book.yml`
- **WHEN** the PDF export builds
- **THEN** each chapter's text and headings match the reading view
- **AND** piece order comes from `book.yml`, not from a README link regex

### Requirement: English artifacts follow the English files
An English artifact SHALL be built only from the book's `i18n/en/` files. When they do not exist, no English artifact SHALL be produced.

#### Scenario: English files absent
- **GIVEN** a book with no `i18n/en/` tree
- **WHEN** the PDF export is asked for an English artifact
- **THEN** it produces no English file

### Requirement: Opt-in configuration
A book SHALL declare artifacts under `exports` in `book.yml`. A book with no `exports` key MUST publish no add-on artifacts. Unknown add-on ids MAY be ignored. The reader MUST NOT run the add-ons during the GitHub Pages build.

#### Scenario: Book without exports
- **GIVEN** a `book.yml` with no `exports` key
- **WHEN** the books CI considers artifacts
- **THEN** it builds none for that book

### Requirement: Print PDF format
The PDF add-on SHALL keep the O'Reilly-inspired page of 7 by 9.19 inches, body text at 9.5 pt, code at 8 pt, and listings aimed at 81 characters. It MUST keep a two-pass table of contents, bookmarks, and the rule that a caption stays with its figure. Mermaid SHALL be scaled to the text width and at most 3.6 inches tall.

#### Scenario: Figure and caption
- **GIVEN** a chapter figure with a caption
- **WHEN** the PDF is paginated
- **THEN** the caption is not stranded on a different page from its figure

### Requirement: Cheat sheets stay editorial
Cheat-sheet Markdown MUST remain hand-written in the books repository, next to the book. The builder and the A4 template SHALL live in `addons/cheatsheet`. Generated PDFs MUST be CI artifacts and MUST NOT be committed as source. Each sheet MUST be a single A4 page with no type smaller than 7 pt.

#### Scenario: Sheet overflows
- **GIVEN** a cheat-sheet source that overflows one A4 page
- **WHEN** the builder checks the PDF
- **THEN** the check fails

#### Scenario: Generated file is not source
- **GIVEN** a successful cheat-sheet build
- **WHEN** the books repository is committed
- **THEN** the generated PDF is not part of the commit
- **AND** the Markdown source is

### Requirement: Download links omit missing files
When `exports` is enabled and the artifact exists, the reader chrome SHALL show an English download link such as "Download PDF" or "Cheat sheet". A missing artifact MUST be omitted, not shown as a broken link. The link MUST NOT be inserted into the book prose.

#### Scenario: Artifact not published yet
- **GIVEN** `exports.pdf.enabled` and no published PDF
- **WHEN** the book home is rendered
- **THEN** there is no Download PDF link

#### Scenario: Artifact published
- **GIVEN** a published PDF for the book
- **WHEN** the book home is rendered
- **THEN** Download PDF points at that artifact
- **AND** the label is English

### Requirement: Distribution
Books CI SHALL run the enabled exports on the default branch or on a release tag. Artifacts MUST go to a GitHub Release. The workflow that runs them belongs to the books repository.

#### Scenario: Release tag
- **GIVEN** a release tag of a book whose PDF export is enabled
- **WHEN** books CI finishes
- **THEN** the PDF is attached to the GitHub Release

## Related

- Design and the unmerged source branches: [docs/exports/DESIGN.md](../../../docs/exports/DESIGN.md)
- Reader: [docs/reader/SPEC.md](../../../docs/reader/SPEC.md) §7
- English files, later: [translation](../translation/spec.md)
