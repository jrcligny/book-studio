# Annotations delta

## ADDED Requirements

### Requirement: Unknown errors stay generic
An unexpected failure MUST be HTTP 500. The body SHALL use code `internal`, message `internal error`, and `request_id`, and MUST NOT include the thrown message. The service SHALL log that message with the id. The id SHALL be `x-request-id` when it matches `[A-Za-z0-9._-]{1,80}`; otherwise one is generated. Domain errors SHALL keep their status, code, and message. MCP SHALL use JSON-RPC `-32000` and message `internal error`, and MUST NOT include the thrown message.

#### Scenario: A bug reaches the client
- **WHEN** a request throws an error that is not a domain error
- **THEN** the HTTP status is 500
- **AND** the body code is `internal`, the message is `internal error`, and `request_id` is set
- **AND** the thrown message is absent from the body

## MODIFIED Requirements

### Requirement: Annotation chrome is not green
Annotation UI chrome MUST use ink, slate, and blue as an accent. Category colours from the book configuration MAY stay as specified. Key callouts SHALL be amber and tip callouts SHALL be blue, in light and in dark, in the reader and in the annotation app.

#### Scenario: Key callout in the app
- **GIVEN** a chapter that contains a key callout and a tip callout
- **WHEN** it is shown in the reader or the annotation app
- **THEN** the key callout uses an amber hue and the tip callout uses a blue hue
