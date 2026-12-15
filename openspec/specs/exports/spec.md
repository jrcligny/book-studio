# Exports

## Purpose

Status: specified, not built. Export add-ons come after the annotation MVP and before translation.

Book PDF and chapter cheat sheets are independent add-ons. They consume the shared reader and the book configuration. They do not import the annotation or translation modules. The migration off the unmerged pandoc and markdown-it chains is [docs/exports/DESIGN.md](../../../docs/exports/DESIGN.md). What the reader chrome must show is [docs/reader/SPEC.md](../../../docs/reader/SPEC.md) §15.

## Requirements

### Requirement: One Markdown pipeline
An add-on MUST build artifacts from `src/modules/reading` output and the book configuration. It MUST NOT parse chapter Markdown with pandoc, markdown-it, or a private pipeline. Book content SHALL stay in `jrcligny/ai-generated-books`. The toolchain SHALL live in this repository under `addons/`.

#### Scenario: PDF build of a chapter
- **GIVEN** a book whose pieces are listed in `book.yml`
- **WHEN** the PDF add-on builds
- **THEN** chapter HTML comes from `render()`
- **AND** piece order comes from `book.yml`, not from a README link regex

### Requirement: Add-ons do not import modules
`addons/pdf` and `addons/cheatsheet` MUST NOT import `src/modules/annotation` or `src/modules/translation`. They MAY depend on `src/modules/reading` and on files read at a git SHA. An English artifact MUST be the same add-on pointed at `i18n/en/` when those files exist, and it MUST produce nothing for that locale when they do not.

#### Scenario: English files absent
- **GIVEN** a book with no `i18n/en/` tree
- **WHEN** the PDF add-on is asked for an English artifact
- **THEN** it produces no English file
- **AND** it does not call the translation module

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
Books CI SHALL run the enabled add-ons on the default branch or on a release tag, using the published reader and the add-on packages. Artifacts MUST go to a GitHub Release and MAY also be copied to a stable Pages path under the book. The workflow that runs them belongs to the books repository.

#### Scenario: Release tag
- **GIVEN** a release tag of a book whose PDF export is enabled
- **WHEN** books CI finishes
- **THEN** the PDF is attached to the GitHub Release

### Requirement: Later add-ons use the same interface
EPUB, print-friendly HTML, a per-chapter PDF, and slides are ideas only. If one is built, it MUST be a new add-on with the same input and artifact output, and it MUST NOT add a second Markdown renderer. None of them SHALL be scheduled by this spec.

#### Scenario: Someone starts an EPUB pipeline with pandoc
- **GIVEN** a proposal to add EPUB
- **WHEN** it introduces a Markdown parser other than the shared reader
- **THEN** it does not satisfy this contract

## Related

- Design and the unmerged source branches: [docs/exports/DESIGN.md](../../../docs/exports/DESIGN.md)
- Reader chrome: [docs/reader/SPEC.md](../../../docs/reader/SPEC.md) §15
- English files, later: [translation](../translation/spec.md)
