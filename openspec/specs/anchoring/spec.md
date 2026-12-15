# Anchoring

## Purpose

Status: implemented and used by the annotation service on reconcile and capture.

An annotation is tied to a passage the way a diff hunk is. The quote plus the context before and after it is the identity of the anchor. A stored character position is only a hint. The algorithm, thresholds, and triage rules are specified here and in [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §5 and §9. Starting thresholds are configuration, not a second source of truth (decision record §17 item 15).

## Requirements

### Requirement: The hunk is authoritative
A passage anchor MUST be identified by `exact`, `prefix`, and `suffix` taken from the normalised Markdown source. The service MUST NOT accept a match on a stored position alone. No line number SHALL be stored as the identity of an anchor.

#### Scenario: Stale position is ignored
- **GIVEN** a quote that still occurs once in the file and a position hint that points elsewhere
- **WHEN** the service locates the annotation
- **THEN** the match is the quote with its prefix and suffix
- **AND** the stale position does not decide the match

#### Scenario: Highlight uses the located range
- **GIVEN** a stored annotation and a chapter at a ref
- **WHEN** the reading view paints the highlight
- **THEN** it locates the hunk in the source at that ref first
- **AND** only then maps the confirmed range into the rendered page

### Requirement: Context bounds
Prefix and suffix SHALL be taken from the normalised source immediately beside `exact`, preferring complete lines. The default bounds MUST be 3 lines, at least 32 code points, and at most 200 code points. At the edge of a file the context MAY be shorter. These bounds MUST be the defaults of `src/shared/anchoring` and MAY be overridden by the documented environment variables.

#### Scenario: Short neighbouring lines
- **GIVEN** a quote whose neighbouring lines are shorter than 32 code points
- **WHEN** context is captured
- **THEN** the context extends further, still along line boundaries when possible
- **AND** it does not exceed 200 code points

#### Scenario: Still ambiguous at capture
- **GIVEN** `exact`, `prefix`, and `suffix` still occur more than once after context is lengthened to the cap
- **WHEN** a reviewer tries to create the annotation
- **THEN** the service refuses it
- **AND** the reviewer must extend the selection

### Requirement: Position is an optional hint
A `TextPositionSelector` MAY be stored in code points to speed a search or break a remaining tie. It MUST NOT be required to store or re-anchor an event. The service SHOULD fill it at capture and after a successful re-anchor.

#### Scenario: Event without a position
- **GIVEN** a passage event whose selector has a quote and no position
- **WHEN** the service re-anchors it
- **THEN** re-anchoring still runs from the quote and its context

### Requirement: Fuzzy acceptance
A passage whose quote is not an exact unique match MAY be accepted when the best candidate scores at least 0.75 and leads the next candidate by more than 0.05. The quote weight MUST be 0.7 and the context weight 0.3 unless configuration overrides them. A stored prefix and suffix MUST match in full. They are already shortened at capture when the quote sits at the edge of the file.

#### Scenario: Unique fuzzy match
- **GIVEN** one candidate whose score is 0.78 and whose runner-up is below 0.73
- **WHEN** the passage is re-anchored
- **THEN** the result is `drifted` with method `fuzzy`
- **AND** the new quote is the matched text

#### Scenario: Two close candidates
- **GIVEN** two candidates whose scores differ by less than 0.05
- **WHEN** the passage is re-anchored
- **THEN** the method is `ambiguous`
- **AND** the anchor state stored on the event is `drifted`

### Requirement: Passage triage when the zone changes
A passage annotation whose quote is still found SHALL request triage when the enclosing block changed and the annotation was not the one an AI batch just addressed. The service MUST NOT resolve the annotation because the text moved.

#### Scenario: Neighbour rewritten
- **GIVEN** an open passage annotation whose quote is unchanged and whose enclosing block was rewritten
- **WHEN** reconcile re-anchors it
- **THEN** `anchor_state` is `exact`
- **AND** `needs_triage` is true

### Requirement: Section identity is the heading path
A section annotation SHALL stay put when the heading path and the file still exist, even if the section body changed. Ordinary body edits MUST NOT put that section annotation in the triage queue.

#### Scenario: Section body edited
- **GIVEN** a section-scoped annotation whose heading path is unchanged
- **WHEN** the paragraphs under that heading are rewritten
- **THEN** the re-anchor is `exact`
- **AND** triage is not requested

### Requirement: Rename and deletion
If the source file was renamed, the service MUST follow the rename and re-anchor against the new path. If the target can no longer be found, the anchor state SHALL be `orphaned`.

#### Scenario: File renamed
- **GIVEN** an annotation whose Markdown file was renamed in the commit range
- **WHEN** reconcile runs
- **THEN** the new target uses the renamed path
- **AND** the quote is located in that file

#### Scenario: Chapter removed
- **GIVEN** a chapter-scoped annotation whose file no longer exists and was not renamed
- **WHEN** reconcile runs
- **THEN** the anchor state is `orphaned`

### Requirement: AI batch can skip triage
Triage MAY be skipped with `triage_skip: ai_batch` only when the annotation is `in_progress` and every commit that changed its file in the range carries `Annotation-Batch` and `Annotation-Ids` that include it. Any other change to the file MUST leave triage in place. Skipping triage MUST NOT resolve the annotation.

#### Scenario: Batch commit is the only change
- **GIVEN** an in-progress annotation listed on the batch trailer of the only commit that touched its file
- **WHEN** that commit is reconciled
- **THEN** a re-anchor that would have needed triage is stored with `needs_triage` false
- **AND** `triage_skip` is `ai_batch`

#### Scenario: A second edit lands in the same range
- **GIVEN** the batch commit and a later commit that also changes the file without the annotation id
- **WHEN** reconcile runs
- **THEN** triage is not skipped

### Requirement: Book and cross-chapter scopes are not auto-rewritten
The service MUST NOT automatically rewrite a `book` or `cross_chapter` annotation. A human splits or rewrites those scopes.

#### Scenario: Book-scoped remark
- **GIVEN** an annotation whose scope is `book`
- **WHEN** the book title is unchanged and the book file still exists
- **THEN** reconcile does not invent a new passage target for it

## Related

- Normative algorithm and thresholds: [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §5 and §9
- Code layout: [AGENTS.md](../../../AGENTS.md) and [ADR 0022](../../../docs/adr/0022-single-modular-app.md)
- Who runs re-anchoring: [reconcile](../reconcile/spec.md)
