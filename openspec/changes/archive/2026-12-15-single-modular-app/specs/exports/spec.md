# Exports delta


## ADDED Requirements

### Requirement: Exports match the reading view
An exported artifact SHALL show each piece's text, headings, and diagrams as the annotation reading view renders them, in the order of `book.yml`. Book content SHALL stay in `jrcligny/ai-generated-books`. How add-ons reuse the renderer is [docs/exports/DESIGN.md](../../../../../docs/exports/DESIGN.md) §2.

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

## MODIFIED Requirements

### Requirement: Distribution
Books CI SHALL run the enabled exports on the default branch or on a release tag. Artifacts MUST go to a GitHub Release. The workflow that runs them belongs to the books repository.

#### Scenario: Release tag
- **GIVEN** a release tag of a book whose PDF export is enabled
- **WHEN** books CI finishes
- **THEN** the PDF is attached to the GitHub Release

## REMOVED Requirements

### Requirement: One Markdown pipeline
**Reason**: Which parser an add-on uses is implementation. The user-visible part is now "Exports match the reading view".
**Migration**: [docs/exports/DESIGN.md](../../../../../docs/exports/DESIGN.md) §2 and [ADR 0011](../../../../../docs/adr/0011-one-renderer.md).

### Requirement: Add-ons do not import modules
**Reason**: An import rule is architecture. The user-visible part is now "English artifacts follow the English files".
**Migration**: [docs/exports/DESIGN.md](../../../../../docs/exports/DESIGN.md) §2 and §6.

### Requirement: Later add-ons use the same interface
**Reason**: The add-on interface is architecture and the future add-ons are not scheduled.
**Migration**: [docs/exports/DESIGN.md](../../../../../docs/exports/DESIGN.md) §2 and §8.
