# Translation delta

## MODIFIED Requirements

### Requirement: Publishing credential is phase T3
Phase T2 MUST publish with a patch bundle and MUST NOT need a GitHub write credential. Phase T3 MAY open pull requests with an identity that can write only branches touching `i18n/**`. That identity MUST NOT be used by the annotation service to write the books repository.

#### Scenario: Annotation service still cannot push
- **GIVEN** the translation publishing identity
- **WHEN** the annotation service reconciles
- **THEN** it still uses a read-only deploy key
- **AND** it does not open a pull request

## REMOVED Requirements

### Requirement: Separate module
**Reason**: An import rule between modules is architecture, not user-visible behavior. Annotations on translated files are covered by the annotations spec ("Only chapter files are annotatable").
**Migration**: [ADR 0016](../../../../../docs/adr/0016-separate-annotation-and-translation.md) and the boundaries in AGENTS.md.
