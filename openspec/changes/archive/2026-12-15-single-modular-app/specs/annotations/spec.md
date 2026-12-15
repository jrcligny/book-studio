# Annotations delta


## ADDED Requirements

### Requirement: Annotation history is append-only
Every change to an annotation SHALL be recorded as a new event, and a recorded event MUST NOT be edited or deleted. The service SHALL NOT store annotations in the books repository and SHALL NOT write to that repository. Where events are stored is [ADR 0001](../../../../../docs/adr/0001-postgres-source-of-truth.md).

#### Scenario: A remark is recorded
- **GIVEN** a reviewer captures a remark on a chapter
- **WHEN** the service accepts it
- **THEN** it records a `created` event
- **AND** no file under the books repository changes

#### Scenario: An error is corrected
- **GIVEN** an event that was recorded with a wrong comment
- **WHEN** someone corrects it
- **THEN** a new event is recorded
- **AND** the original event is unchanged in the history and in the export

## MODIFIED Requirements

### Requirement: Only chapter files are annotatable
The service MUST accept annotations on chapter Markdown of a book and MUST reject `PLAN.md`, `STYLE.md`, and `README.md`. A path under `i18n/<lang>/` SHALL be treated as another Markdown file, with `lang` derived from the path. Annotating it SHALL NOT depend on the translation workflow.

#### Scenario: Style guide is not a target
- **GIVEN** a path that ends in `STYLE.md`
- **WHEN** a reviewer tries to create an annotation on it
- **THEN** the service rejects the target

#### Scenario: English chapter is just a file
- **GIVEN** a file `<book>/i18n/en/03-ch02.md` in the git tree
- **WHEN** a remark is captured on it
- **THEN** the annotation source is that path
- **AND** annotating it needs no translation record

## REMOVED Requirements

### Requirement: Postgres is the source of truth
**Reason**: Where events are stored is an architecture decision, not user-visible behavior. The user-visible part is now "Annotation history is append-only".
**Migration**: [ADR 0001](../../../../../docs/adr/0001-postgres-source-of-truth.md) and [ADR 0003](../../../../../docs/adr/0003-annotations-outside-the-book-repository.md).

### Requirement: Modules stay separate
**Reason**: An import rule between modules is architecture, not user-visible behavior.
**Migration**: [ADR 0016](../../../../../docs/adr/0016-separate-annotation-and-translation.md) and the boundaries in AGENTS.md, checked by dependency-cruiser.
