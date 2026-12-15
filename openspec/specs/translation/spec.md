# Translation

## Purpose

Status: specified, not built. It is a later phase, after the reader, the annotation MVP, and the export add-ons.

A human produces a manual English edition of each French book. Git holds the published Markdown. A future `src/modules/translation` holds drafts and workflow. The AI is a checker only. The design, including the open rendering question, is [docs/translation/DESIGN.md](../../../docs/translation/DESIGN.md). This spec records the decisions already made so implementation does not reopen them.

## Requirements

### Requirement: English only, built here
The only target language SHALL be English (`en-US` spelling, path and URL segment `en`). The data model MUST keep a `lang` field so a later language does not require a new schema, and no other language SHALL be designed now. The work MUST be implemented in this repository as `src/modules/translation`. No external CAT tool and no PO or XLIFF exchange SHALL be required.

#### Scenario: A second language is requested
- **GIVEN** the current translation contract
- **WHEN** someone asks for a Spanish edition
- **THEN** it is out of scope
- **AND** the English path layout stays `i18n/en/`

### Requirement: One human translator
Jean-Rémy is the only translator and reviewer. The module MUST NOT require a second reviewer, an assignment, or a distinct-reviewer rule. Self-review SHALL be allowed.

#### Scenario: The owner reviews their own segment
- **GIVEN** a segment the owner marked translated
- **WHEN** the owner marks it reviewed
- **THEN** the workflow accepts the self-review

### Requirement: AI checks and does not draft
After a human saves a segment, an AI checker MAY propose findings through MCP. The checker MUST NOT write the translation, MUST NOT mark a segment translated or reviewed, and MUST NOT triage. The service MUST NOT call a machine-translation API. Segment origin SHALL be `human`, `tm`, `rule`, or `git_import`.

#### Scenario: Checker proposes a finding
- **GIVEN** a segment the human has saved
- **WHEN** Grok records an omission finding
- **THEN** the finding is a comment with a verdict
- **AND** the target text is unchanged

#### Scenario: Drafting tool is absent
- **GIVEN** the translation MCP tool list
- **WHEN** a client looks for a tool that writes the target text
- **THEN** no such tool exists

### Requirement: Separate module
`src/modules/translation` MUST NOT import `src/modules/annotation`, and the annotation module MUST NOT import it. They MAY share `src/modules/reading`, `src/shared/anchoring`, and `src/shared/git`. Annotations on a translated file SHALL use the file path, as in the annotations spec.

#### Scenario: Stale translation and re-anchor
- **GIVEN** a default-branch commit that changes both a French chapter and its English file
- **WHEN** both workers run
- **THEN** each writes only its own events
- **AND** neither calls the other

### Requirement: Git is the published text
Published English text MUST be Markdown in the books repository at `<book>/i18n/en/<file>.md`, with the same block skeleton as the source, plus a lock file of source hashes. Postgres SHALL hold drafts, workflow, review, and memory. The edition MUST stay readable without the service.

#### Scenario: Service is down
- **GIVEN** a chapter already merged under `i18n/en/`
- **WHEN** the translation service is unavailable
- **THEN** the Markdown file is still the English chapter

### Requirement: The segment is a leaf block
A segment SHALL be one Markdown leaf block: heading, paragraph, list item, blockquote paragraph, table cell, caption, or Mermaid label. The unit of storage MUST NOT be the sentence or the whole file. A fenced code block SHALL be one segment, and code examples and quoted prompts MUST be translated.

#### Scenario: Paragraph with emphasis
- **GIVEN** a French paragraph that is one leaf block
- **WHEN** it is segmented
- **THEN** it becomes one segment
- **AND** the English file keeps that block in the same position

#### Scenario: Runnable listing
- **GIVEN** a fenced Python block whose strings are French
- **WHEN** the English edition is produced
- **THEN** those strings are translated
- **AND** language keywords and library names stay as in the source

### Requirement: Stale is a flag
When the source block changes, the translation SHALL become stale and a human MUST choose still valid, update, or retranslate. The service MUST NOT infer the choice and MUST NOT block the books merge. A substantive change confirmed still valid MUST set workflow back to `translated` so it needs a fresh self-review. A non-substantive confirmation MUST leave workflow unchanged.

#### Scenario: Typo in the French
- **GIVEN** a reviewed segment whose source change is typographic
- **WHEN** the translator confirms it is still valid
- **THEN** freshness is current
- **AND** workflow stays reviewed

#### Scenario: Rewritten paragraph
- **GIVEN** a reviewed segment whose source change is substantive
- **WHEN** the translator confirms the English is still valid
- **THEN** workflow returns to translated
- **AND** the segment waits for a new self-review

### Requirement: Deterministic checks block translated, not drafts
Kind parity, inline code, links, numbers, cross-references, and code structure MUST be errors that block marking a segment translated. They MUST NOT block saving a draft. Terminology misses SHOULD warn, and an `avoid` term MUST be an error. The glossary SHALL gain a per-language block; the legacy `en` field stays readable for schema 1.

#### Scenario: Unbalanced emphasis
- **GIVEN** a draft whose emphasis markers do not match the source
- **WHEN** the translator marks it translated
- **THEN** the transition is refused
- **AND** the draft remains saved

### Requirement: Partial English chapters
A chapter MAY be published in English before every segment is done. The default rendering SHALL show an untranslated or stale segment in French, with a visible not-yet-translated marker and `lang="fr"`, and the chapter SHALL show progress. This presentation is the recorded default; the design doc §17 still asks the owner to confirm it.

#### Scenario: Half-translated chapter
- **GIVEN** a chapter with some English segments and some untranslated ones
- **WHEN** the English page is rendered
- **THEN** untranslated segments appear in French with the marker
- **AND** translated segments appear in English

### Requirement: English URLs and credit
French URLs MUST stay `/<book-id>/<piece>/`. English URLs SHALL be `/en/<english-slug>/<piece>/` with the same piece ids. Each English book MUST show the colophon "Translated by Jean-Rémy Cligny. AI-assisted review." The pilot chapter, before tooling, SHALL be chapter 3 of `construire-agent-conversationnel` (`04-ch03.md`).

#### Scenario: Switcher target
- **GIVEN** the French page of piece `chapter-3`
- **WHEN** the reader offers the English edition
- **THEN** the target uses the English book slug and the piece id `chapter-3`

### Requirement: Publishing credential is phase T3
Phase T2 MUST publish with a patch bundle and MUST NOT need a GitHub write credential. Phase T3 MAY open pull requests with an identity that can write only branches touching `i18n/**`. That identity MUST NOT be used by the annotation module to write the books repository.

#### Scenario: Annotation service still cannot push
- **GIVEN** the translation publishing identity
- **WHEN** the annotation module reconciles
- **THEN** it still uses a read-only deploy key
- **AND** it does not open a pull request

## Related

- Full design, checks, and the remaining rendering question: [docs/translation/DESIGN.md](../../../docs/translation/DESIGN.md)
- Priority against other work: [docs/exports/DESIGN.md](../../../docs/exports/DESIGN.md) §7 and the repository README
- Annotations on translated files: [annotations](../annotations/spec.md)
