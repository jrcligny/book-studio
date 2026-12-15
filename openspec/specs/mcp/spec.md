# MCP

## Purpose

Status: MVP tools implemented at `POST /mcp` in `src/modules/annotation`.

Grok reads annotations and records verdicts through a Model Context Protocol server on Streamable HTTP. The AI proposes. A human in book-studio decides. The tool list, the batch rules, and the authentication notes are in [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §11. Creating annotations through MCP is a later version, not this server.

## Requirements

### Requirement: Streamable HTTP endpoint
The MCP endpoint MUST be `POST /mcp` and MUST speak JSON-RPC. `initialize` SHALL advertise protocol version `2025-06-18` and a tools capability. `GET` and `DELETE` on `/mcp` MUST be rejected. A notification method SHALL be accepted with no body. The server instructions MUST say that resolution and triage stay with the human reviewer.

#### Scenario: Initialize
- **GIVEN** an authenticated MCP client
- **WHEN** it sends `initialize`
- **THEN** the result names server `book-studio`
- **AND** the instructions say the AI does not resolve or triage

#### Scenario: GET is refused
- **GIVEN** a client
- **WHEN** it sends GET `/mcp`
- **THEN** the response status is 405

### Requirement: MVP tool list
`tools/list` MUST expose `list_annotations`, `get_annotation`, `get_passage`, `export_jsonl`, `record_verdict`, `add_comment`, and `start_batch`. It MUST NOT expose `create_annotation`, `resolved`, `triaged`, or `reopened`. An unknown tool name SHALL fail the call.

#### Scenario: Tools advertised
- **GIVEN** an authenticated client
- **WHEN** it calls `tools/list`
- **THEN** the seven MVP tools are present
- **AND** `create_annotation` is absent

### Requirement: Reads hide the audit identity
`list_annotations`, `get_annotation`, and `export_jsonl` MUST NOT return the audit principal. List results SHALL honour book, chapter, status, category, triage, and anchor-state filters. `get_passage` SHALL return the chapter source at the annotation's `base_sha` and the located range when the anchor is a passage.

#### Scenario: List response
- **GIVEN** annotations stored with an audit principal
- **WHEN** an AI reader calls `list_annotations`
- **THEN** the payload has no audit email
- **AND** it includes the projection fields the UI shows

#### Scenario: Passage at the base SHA
- **GIVEN** a passage annotation with a quote and a `base_sha`
- **WHEN** the client calls `get_passage`
- **THEN** the text is the file at that SHA
- **AND** the located start and end match the quote

### Requirement: A verdict does not resolve
`record_verdict` MUST append a `commented` event with the given verdict and MUST leave status unchanged, except for the status the annotation already had. It MAY include `proposed_resolved_in_sha`, `pr`, and `pr_url`. Those fields MUST NOT resolve the annotation. The actor of an AI verdict MUST be `ai` and MUST include `on_behalf_of`.

#### Scenario: Addressed verdict
- **GIVEN** an open annotation
- **WHEN** an AI writer records verdict `addressed` and a proposed SHA
- **THEN** a `commented` event is stored
- **AND** the annotation status is still open

#### Scenario: Verdict without a human principal
- **GIVEN** an AI service token with no human `on_behalf_of`
- **WHEN** it records a verdict
- **THEN** the event is rejected

### Requirement: Comments and batches
`add_comment` SHALL append a `commented` event. `start_batch` SHALL move the given annotations from `open` to `in_progress` only when they are exactly anchored and triage is not needed, and it MUST record a `status_changed` event per annotation. A judge MUST NOT start a batch. Repeating a call with the same client `request_id` MUST NOT duplicate the event.

#### Scenario: Batch start
- **GIVEN** two open annotations anchored exactly, with no triage waiting
- **WHEN** an AI writer calls `start_batch` with their ids
- **THEN** both become `in_progress`
- **AND** each gains a `status_changed` event that shares a batch id

#### Scenario: Retry after a timeout
- **GIVEN** a verdict stored with a client `request_id`
- **WHEN** the client repeats `record_verdict` with the same id
- **THEN** the service returns the original event
- **AND** the thread does not gain a second copy

### Requirement: Bearer key on /mcp
`POST /mcp` MUST authenticate with `Authorization: Bearer` and an API key whose role is `mcp`. In dev mode the MCP channel MAY default the role to `ai-writer` without a key. A missing, invalid, or revoked key MUST return 401. A `ci` key MUST NOT call MCP. This replaces Cloudflare Access as of 2026-12-14.

#### Scenario: Dev MCP role
- **GIVEN** `AUTH_MODE=dev` and no dev-role header
- **WHEN** a client calls `tools/list` on `/mcp`
- **THEN** the principal role is `ai-writer`

#### Scenario: Missing key
- **GIVEN** `AUTH_MODE=proxy`
- **WHEN** a client calls `POST /mcp` without a Bearer key
- **THEN** the service responds unauthorized

## Related

- AI contract and the full tool catalogue in the design: [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) §11
- Who may resolve: [annotations](../annotations/spec.md)
- What a batch trailer does at merge: [anchoring](../anchoring/spec.md) and [reconcile](../reconcile/spec.md)
