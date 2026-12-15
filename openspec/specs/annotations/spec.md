# Annotations

## Purpose

Status: annotation MVP implemented in `src/modules/annotation`. Postgres is the source of truth. JSONL is an export, not the store.

This spec is the behavioral contract of review remarks: events, projections, categories, identity, and the rule that humans decide. Decisions D1–D21 are in [docs/adr/](../../../docs/adr/README.md) and indexed from [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §3.1. Table layouts stay in that spec. The event shape is [annotation-event.schema.json](../../../docs/annotations/annotation-event.schema.json). A sample export is [example.jsonl](../../../docs/annotations/example.jsonl). Anchors, reconcile, and MCP are separate specs and stay in sync with this one.

## Requirements

### Requirement: Postgres is the source of truth
Annotation state MUST live in an append-only `events` table in Postgres schema `annotation`. The service SHALL NOT store annotations in the books repository and SHALL NOT write to that repository.

#### Scenario: A remark is recorded
- **GIVEN** a reviewer captures a remark on a chapter
- **WHEN** the service accepts it
- **THEN** it appends a `created` event
- **AND** no file under the books repository changes

#### Scenario: An error is corrected
- **GIVEN** an event that was recorded with a wrong comment
- **WHEN** someone corrects it
- **THEN** a new event is appended
- **AND** the original row is not updated or deleted by the application role

### Requirement: Payload matches the event schema
Every stored payload and every export line MUST validate against `annotation-event.schema.json` before it is accepted. The service SHALL set `schema_version`, `event_id`, `ts`, and `actor`. `seq` and `recorded_at` MUST appear on export lines and MUST NOT be required in the stored payload. The literal `pending` MUST NOT be stored as `resolved_in_sha`.

#### Scenario: Export line validates
- **GIVEN** a line of `docs/annotations/example.jsonl`
- **WHEN** it is checked against the event schema
- **THEN** the line is accepted
- **AND** it includes `seq` and `recorded_at`

#### Scenario: AI actor without accountability
- **GIVEN** an event whose actor kind is `ai`
- **WHEN** `on_behalf_of` is missing
- **THEN** schema validation rejects the event

### Requirement: Unknown errors stay generic
An unexpected failure MUST be HTTP 500. The body SHALL use code `internal`, message `internal error`, and `request_id`, and MUST NOT include the thrown message. The service SHALL log that message with the id. The id SHALL be `x-request-id` when it matches `[A-Za-z0-9._-]{1,80}`; otherwise one is generated. Domain errors SHALL keep their status, code, and message. MCP SHALL use JSON-RPC `-32000` and message `internal error`, and MUST NOT include the thrown message.

#### Scenario: A bug reaches the client
- **WHEN** a request throws an error that is not a domain error
- **THEN** the HTTP status is 500
- **AND** the body code is `internal`, the message is `internal error`, and `request_id` is set
- **AND** the thrown message is absent from the body

### Requirement: Humans resolve, triage, and reopen
Only a human actor SHALL write `resolved`, `triaged`, `reopened`, or `recategorized`. An AI MAY comment and record a verdict. A verdict MUST NOT by itself change the annotation to resolved.

#### Scenario: AI attempts to resolve
- **GIVEN** a principal whose actor kind is `ai`
- **WHEN** it submits a `resolved` event
- **THEN** the write is rejected

#### Scenario: Human accepts a proposed SHA
- **GIVEN** an open annotation and a verdict that proposes a default-branch SHA
- **WHEN** the reviewer resolves it as fixed
- **THEN** the event records that SHA
- **AND** the status becomes resolved

### Requirement: Optimistic concurrency
A state-changing request that sends `expected_seq` MUST fail with a conflict when the annotation's `last_seq` has moved. The failed request MUST NOT append an event.

#### Scenario: Stale triage
- **GIVEN** a reviewer viewing an annotation at `last_seq` 14
- **WHEN** another event has moved `last_seq` and the reviewer submits `expected_seq` 14
- **THEN** the service responds with a conflict
- **AND** the projection is unchanged by that request

### Requirement: Projection follows the events
The `annotations` projection SHALL be updated in the same transaction as the event insert. Replaying every event in `seq` order MUST reproduce the projection. A `reopened` event MUST clear the resolution.

#### Scenario: Rebuild matches the live row
- **GIVEN** a sequence of events for one annotation
- **WHEN** the projection is rebuilt from those events
- **THEN** status, category, anchor, and triage match the live row

### Requirement: Closed category list
A new annotation MUST use a category id on the book's resolved list at the current tree. A deprecated category MUST be rejected for `created` and MAY remain on existing events. Category ids SHALL match `^[a-z][a-z0-9_]*$`. The per-book additions `workshop`, `listing`, and `math` MUST NOT be treated as part of a book's list.

#### Scenario: Unknown category
- **GIVEN** a book whose resolved list has no `math` category
- **WHEN** a reviewer creates an annotation with category `math`
- **THEN** the service rejects the event

#### Scenario: Deprecated category on an old event
- **GIVEN** an existing event that uses a category later marked deprecated
- **WHEN** the projection is read
- **THEN** the event remains valid
- **AND** a new `created` event with that category is rejected

### Requirement: Protected categories
`structure`, `fact_check`, and `example` MUST be present on every resolved list and MUST NOT be removed. A book MAY override their labels.

#### Scenario: Book file removes structure
- **GIVEN** a category file that removes `structure`
- **WHEN** the list is resolved
- **THEN** resolution fails

### Requirement: Only chapter files are annotatable
The service MUST accept annotations on chapter Markdown of a book and MUST reject `PLAN.md`, `STYLE.md`, and `README.md`. A path under `i18n/<lang>/` SHALL be treated as another Markdown file, with `lang` derived from the path, and MUST NOT require the translation module.

#### Scenario: Style guide is not a target
- **GIVEN** a path that ends in `STYLE.md`
- **WHEN** a reviewer tries to create an annotation on it
- **THEN** the service rejects the target

#### Scenario: English chapter is just a file
- **GIVEN** a file `<book>/i18n/en/03-ch02.md` in the git tree
- **WHEN** a remark is captured on it
- **THEN** the annotation source is that path
- **AND** the annotation module does not import translation tables

### Requirement: Three state dimensions
Each annotation SHALL have a status (`open`, `in_progress`, or `resolved`), an anchor state (`exact`, `drifted`, or `orphaned`), and a triage flag. An ambiguous match MUST be stored as anchor state `drifted` with method `ambiguous`, not as a separate anchor state.

#### Scenario: Ambiguous re-anchor
- **GIVEN** a passage whose quote matches two places within the ambiguity delta
- **WHEN** the service re-anchors it
- **THEN** `anchor_state` is `drifted`
- **AND** `method` is `ambiguous`

### Requirement: Recategorise outside triage
A human SHALL change category outside triage with a `recategorized` event whose `from` matches the current category. The service MUST reject that event when triage is needed or the annotation is resolved. While triage is needed, a category change SHALL go through `triaged` with decision `modify`.

#### Scenario: Category change while triage is waiting
- **GIVEN** an annotation whose triage is needed
- **WHEN** a reviewer sends `recategorized`
- **THEN** the service rejects it
- **AND** tells the reviewer to modify through triage

### Requirement: Proxy identity in production
In production the process MUST refuse to start unless `AUTH_MODE=proxy` and `AUTH_ALLOWED_USERS` is set. `AUTH_MODE=dev` MUST be refused when `NODE_ENV` is `production`. Except for `/healthz`, `/readyz`, and `/mcp`, every request MUST carry the proxy user header, and that user MUST be on the allowlist. This replaces Cloudflare Access as of 2026-12-14.

#### Scenario: Dev mode in production
- **GIVEN** `NODE_ENV=production` and `AUTH_MODE=dev`
- **WHEN** the process starts
- **THEN** startup fails

#### Scenario: Production without an allowlist
- **GIVEN** `NODE_ENV=production`, `AUTH_MODE=proxy`, and no `AUTH_ALLOWED_USERS`
- **WHEN** the process starts
- **THEN** startup fails

#### Scenario: Missing proxy header
- **GIVEN** `AUTH_MODE=proxy` and no proxy user header
- **WHEN** a client calls the JSON API
- **THEN** the service rejects the request

#### Scenario: User not allowlisted
- **GIVEN** a proxy user header that is not in `AUTH_ALLOWED_USERS`
- **WHEN** a client calls the JSON API
- **THEN** the service responds forbidden

### Requirement: Header shows who is signed in
The UI header MUST show the logged-in user beside a plain « Se déconnecter » link, a full-page navigation and not a scripted request. In proxy mode the link MUST use `AUTH_LOGOUT_URL`, defaulting to the oauth2-proxy sign-out URL. `AUTH_MODE=dev` MUST hide the link unless `AUTH_LOGOUT_URL` is set. The user MUST be the configured proxy header, or the dev actor in dev mode, and MUST be HTML-escaped.

#### Scenario: Signed-in proxy user
- **GIVEN** `AUTH_MODE=proxy` and a proxy user header
- **WHEN** the header is rendered
- **THEN** it shows that login and a « Se déconnecter » link to the logout URL

#### Scenario: Dev mode without a logout URL
- **GIVEN** `AUTH_MODE=dev` and no `AUTH_LOGOUT_URL`
- **WHEN** the header is rendered
- **THEN** it shows the dev actor
- **AND** it has no sign-out link

#### Scenario: Dev mode with a logout URL
- **GIVEN** `AUTH_MODE=dev` and `AUTH_LOGOUT_URL` set
- **WHEN** the header is rendered
- **THEN** the sign-out link uses that URL

#### Scenario: Login is escaped
- **GIVEN** a proxy user header that contains HTML markup
- **WHEN** the header is rendered
- **THEN** the markup is escaped

### Requirement: Browser auth failures are French HTML
In proxy mode, Accept with `text/html` MUST return a self-contained French page, `Cache-Control: no-store`, and the JRC indigo palette. A missing user MUST be 401 « Session expirée » with « Se reconnecter avec GitHub » to `AUTH_LOGIN_URL` (default the site root). A user not allowlisted MUST be 403 « Accès refusé » with « Se déconnecter » to the logout URL. Status, message, and login MUST stay in collapsed « Détails techniques ». `/api/*`, `/mcp`, and non-HTML Accept MUST keep JSON or text.

#### Scenario: Expired session in a browser
- **GIVEN** `AUTH_MODE=proxy` and no proxy user header
- **WHEN** a browser requests a page with `Accept: text/html`
- **THEN** the response is 401 HTML titled « Session expirée »
- **AND** « Se reconnecter avec GitHub » points at the login URL

#### Scenario: Rejected login in a browser
- **GIVEN** a proxy user who is not allowlisted
- **WHEN** a browser requests a page with `Accept: text/html`
- **THEN** the response is 403 HTML titled « Accès refusé »
- **AND** the rejected login is escaped

#### Scenario: API client accepts HTML
- **GIVEN** no proxy user header
- **WHEN** a client calls `/api/v1/whoami` with `Accept: text/html`
- **THEN** the response stays JSON
- **AND** it is not the French HTML page

#### Scenario: Non-browser accept
- **GIVEN** no proxy user header
- **WHEN** a client requests a page without `text/html` in `Accept`
- **THEN** the response is plain text
- **AND** the status is 401

### Requirement: API keys for MCP and reconcile
`/mcp` MUST require `Authorization: Bearer` with a key of role `mcp`. `POST /api/v1/reconcile` MUST accept a Bearer key of role `ci`. A missing, unknown, or revoked key MUST return 401. The service MUST store only the SHA-256 hash, a `bks_` prefix, the name, the role, and timestamps. The full key MUST be returned only at creation. A reviewer MAY create and revoke keys.

#### Scenario: Create shows the secret once
- **GIVEN** a reviewer
- **WHEN** they create an API key
- **THEN** the response contains a `bks_` token
- **AND** a later list of keys does not contain that token

#### Scenario: Revoked key
- **GIVEN** an API key that has been revoked
- **WHEN** a client presents it
- **THEN** the service responds unauthorized

### Requirement: Human writes send a request header
A state-changing request from a human principal MUST include `X-Annot-Request: 1`. When an `Origin` is present, its host MUST match the `Host` header or the request URL host.

#### Scenario: Missing request header
- **GIVEN** a human reviewer
- **WHEN** they POST an event without `X-Annot-Request: 1`
- **THEN** the service responds forbidden

### Requirement: Authorization follows role
A notifier MAY reconcile and MUST NOT read or export annotations. A viewer MAY read and MUST NOT export. Only a reviewer SHALL create annotations, resolve, triage, reopen, or recategorise in this MVP. An AI writer MAY start a batch and comment. An AI judge MAY comment and MUST NOT start a batch or resolve.

#### Scenario: Notifier reads the queue
- **GIVEN** a principal with role `notifier`
- **WHEN** it requests the annotation list
- **THEN** the service responds forbidden

#### Scenario: Judge tries to resolve
- **GIVEN** a principal with role `ai-judge`
- **WHEN** it submits `resolved`
- **THEN** the service rejects the action

### Requirement: Canonical JSONL export
An export SHALL be UTF-8 JSONL in `seq` order, one event per line, keys sorted, with no BOM. Filters apply to the projection, and the export MUST contain every event of each matching annotation. The audit `principal` column MUST NOT be exported. The MVP route MUST be `GET /api/v1/annotations/export.jsonl`.

#### Scenario: Filtered export replays a thread
- **GIVEN** annotations filtered by book and status
- **WHEN** a reviewer exports them
- **THEN** every event of those annotations is present in `seq` order
- **AND** no line contains the audit principal

### Requirement: Dismissing a verdict is a human comment
The MVP MUST NOT add an event type for dismissing a verdict. A human dismisses one by a `commented` event that replies to the verdict. The verdicts view MUST hide an annotation once a human has commented, changed status, triaged, recategorised, or resolved it after the latest verdict.

#### Scenario: Reply hides the verdict
- **GIVEN** an annotation whose latest verdict has no later human action
- **WHEN** the reviewer comments with `reply_to` set to that verdict
- **THEN** the annotation leaves the verdicts queue

### Requirement: Annotation chrome is not green
Annotation UI chrome MUST use ink, slate, and blue as an accent. Category colours from the book configuration MAY stay as specified. Key callouts SHALL be amber and tip callouts SHALL be blue, in light and in dark, in the reader and in the annotation app.

#### Scenario: Key callout in the app
- **GIVEN** a chapter that contains a key callout and a tip callout
- **WHEN** it is shown in the reader or the annotation app
- **THEN** the key callout uses an amber hue and the tip callout uses a blue hue

### Requirement: Modules stay separate
`src/modules/annotation` MUST NOT import `src/modules/translation`. Shared behavior SHALL live in `src/modules/reading`, `src/shared/anchoring`, or `src/shared/git`.

#### Scenario: A translation file is annotated
- **GIVEN** a translated chapter that exists in git
- **WHEN** the annotation module re-anchors a remark on it
- **THEN** it uses only the file path and the anchoring library
- **AND** it does not call translation code

### Requirement: Scope guard is not in the MVP
The 80-non-whitespace-code-point scope guard described in the annotation spec §11.7 is not implemented. The MVP MUST NOT pretend a batch was checked by that guard. After reconcile, a category that is still used but no longer on the book's list SHALL be reported on `repo_state.category_alert` and MUST NOT block the books repository.

#### Scenario: Category removed after events exist
- **GIVEN** events that use a category the latest category file dropped
- **WHEN** reconcile finishes
- **THEN** `category_alert` names the book, the category, and the count
- **AND** the books merge is already accepted

## Related

- Decisions D1–D21 and §18 implementation notes: [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md)
- Schema: [annotation-event.schema.json](../../../docs/annotations/annotation-event.schema.json)
- Sample: [example.jsonl](../../../docs/annotations/example.jsonl)
- [Anchoring](../anchoring/spec.md), [reconcile](../reconcile/spec.md), [MCP](../mcp/spec.md)
