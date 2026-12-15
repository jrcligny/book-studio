# Reconcile

## Purpose

Status: implemented in `src/modules/annotation` (`POST /api/v1/reconcile`). There is no poller and no webhook.

A GitHub Action in the books repository, or the manual Reconcile now control, tells the annotation service that the default branch moved. The Action sends `Authorization: Bearer` with an API key of role `ci`. The service fetches, re-anchors open annotations, and records pull-request metadata for display. A merge never resolves an annotation (decision D21). The full notification design is [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §8 and §10. The workflow to copy by hand is `deploy/workflows/notify-annot.yml`.

## Requirements

### Requirement: Notification, not polling
The service MUST NOT poll GitHub for new commits. New default-branch work SHALL be announced by `POST /api/v1/reconcile` from the books-repository Action, using a Bearer API key of role `ci`, or by Reconcile now. A lost notification SHALL be recovered only by that manual control. There MUST be no start-up resync. This replaces the Cloudflare Access service token as of 2026-12-14.

#### Scenario: Tip moves and nobody calls reconcile
- **GIVEN** a new commit on the books default branch
- **WHEN** no client calls reconcile
- **THEN** `processed_sha` stays where it was
- **AND** open annotations are not re-anchored

#### Scenario: Reconcile now catches up
- **GIVEN** a tip the service has not processed
- **WHEN** a reviewer uses Reconcile now
- **THEN** the service fetches the default-branch tip and advances

### Requirement: First reconcile records the tip
Before the first reconcile, capture MAY use the local default-branch tip while `processed_sha` is null. The first successful reconcile MUST record that tip and MUST NOT re-anchor existing annotations.

#### Scenario: Empty processed SHA
- **GIVEN** `processed_sha` is null and the mirror has a tip
- **WHEN** reconcile runs
- **THEN** the response says this is the first reconcile
- **AND** the re-anchored count is zero
- **AND** `processed_sha` becomes that tip

### Requirement: Advance re-anchors open work
When the tip has moved and is a descendant of `processed_sha`, the service MUST re-anchor annotations that are `open` or `in_progress` and whose target changed, then set `processed_sha` to the tip. It MUST refuse to advance when the stored SHA is not an ancestor of the tip.

#### Scenario: Fast-forward
- **GIVEN** a processed SHA that is an ancestor of the new tip
- **WHEN** reconcile runs
- **THEN** changed open annotations get a `reanchored` event at the new tip
- **AND** `processed_sha` becomes the tip

#### Scenario: History was rewritten
- **GIVEN** a processed SHA that is not an ancestor of the tip
- **WHEN** reconcile runs
- **THEN** the service responds with a conflict
- **AND** it does not move `processed_sha`

### Requirement: One reconcile at a time
Reconcile MUST take a transaction-scoped advisory lock for the repository. A second reconcile that cannot take the lock SHALL fail with a conflict and MUST NOT interleave re-anchors.

#### Scenario: Overlapping calls
- **GIVEN** a reconcile that holds the repository lock
- **WHEN** another reconcile starts
- **THEN** the second call receives a conflict

### Requirement: Re-anchor events are idempotent
A service re-anchor SHALL use a dedupe key of the annotation id and the processed and tip SHAs. Replaying the same advance MUST NOT insert a second re-anchor for that pair.

#### Scenario: The Action is delivered twice
- **GIVEN** a range that was already advanced
- **WHEN** the same tip is reconciled again
- **THEN** no additional re-anchor event is written
- **AND** the response reports zero re-anchors

### Requirement: A merge never resolves annotations
Reconcile MUST NOT change an annotation to resolved because a pull request merged. It MUST NOT read pull-request review text and MUST NOT write to GitHub. Optional metadata (`pr`, `pr_url`, `merge_sha`, `merged_by`) MAY be stored so the UI can show that a linked pull request merged. That metadata MUST NOT change status, triage, or anchor state.

#### Scenario: Action sends merge metadata
- **GIVEN** an open annotation linked to pull request 12
- **WHEN** reconcile receives that PR number, merge SHA, and merged-by login
- **THEN** the merge is recorded for display
- **AND** the annotation status is unchanged

#### Scenario: Metadata for an unknown SHA
- **GIVEN** a merge SHA that is not an ancestor of the default-branch tip
- **WHEN** reconcile receives it
- **THEN** that pull-request row is not stored

### Requirement: Who may call reconcile
A reviewer or a notifier MAY call reconcile. Other roles MUST be rejected. The re-anchor events written by the advance SHALL use a service actor, not the caller's human actor.

#### Scenario: AI writer calls reconcile
- **GIVEN** a principal with role `ai-writer`
- **WHEN** it POSTs to `/api/v1/reconcile`
- **THEN** the service responds forbidden

#### Scenario: Re-anchor actor
- **GIVEN** a reviewer running Reconcile now
- **WHEN** the advance writes a `reanchored` event
- **THEN** the event actor kind is `service`
- **AND** the actor id is `annotation-service`

### Requirement: Local books without a remote
When no books remote is configured, reconcile SHALL read the tip of the local checkout at `BOOKS_PATH`. It MUST still record `processed_sha` and re-anchor against that checkout. It MUST NOT reset that checkout.

#### Scenario: Fixture repository
- **GIVEN** `BOOKS_PATH` pointing at a local git checkout and no deploy key
- **WHEN** reconcile runs
- **THEN** the tip is the local default-branch tip

### Requirement: Empty checkout is cloned at startup
When `BOOKS_PATH` is missing or empty at startup, the service MUST clone `BOOKS_REMOTE`, or `https://github.com/jrcligny/ai-generated-books` when that variable is unset, at `BOOKS_REF` (default `main`, falling back to `BOOKS_BRANCH`). Startup MUST NOT advance `processed_sha`. When the checkout has a remote, reconcile MUST fetch and hard-reset the local branch to that tip.

#### Scenario: Empty directory is cloned
- **GIVEN** an empty `BOOKS_PATH` and a `BOOKS_REMOTE`
- **WHEN** the process prepares the checkout
- **THEN** the directory is a git clone of that remote at the configured ref

#### Scenario: Reconcile fast-forwards the checkout
- **GIVEN** a checkout whose remote default branch has moved
- **WHEN** reconcile runs
- **THEN** the local branch matches the fetched tip

## Related

- Decisions D7, D8, D10, and D21: [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §3.1, §8, §10
- Workflow file to copy into the books repository: `deploy/workflows/notify-annot.yml`
- Re-anchor rules: [anchoring](../anchoring/spec.md)
