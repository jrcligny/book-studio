# Design: Clean architecture

Point at [docs/annotations/SPEC.md](../../../docs/annotations/SPEC.md) for product behavior and at [docs/adr/](../../../docs/adr/README.md) for D1–D21. This document is only the shape of the code.

## Context

`modules/annotation/src/lib/` mixes the state machine, Postgres, git, HTTP, and MCP. `handleRequest` both routes and maps errors. `assertTransition` throws `Error` with an `invalid_state:` prefix that `store.ts` reparses. `loadConfig()` runs in many call sites, each reading `process.env`. `packages/anchoring` imports `normalizeSource` from `@jrcligny/reader` and `thresholdsFromEnv` reads the environment.

The Dependency Rule below is the target. Code moves there in small pull requests. Tests stay green on every one.

## Goals / Non-Goals

**Goals:**

- Dependencies point inward. The domain has no framework, driver, or environment.
- One error type crosses the use-case boundary. HTTP status is chosen in one mapper.
- Configuration is a value, built once, passed down.
- Tooling fails the build when a later edit breaks those rules.

**Non-Goals:**

- New annotation behavior, new MCP tools, or a new auth mode.
- Rewriting `packages/reader` rendering or `packages/platform` git.
- Editing `.github/workflows/` (the owner copies `deploy/workflows/`).

## Decisions

### 1. Target layout

```text
modules/annotation/src/
  domain/            projection, state machine, entities, DomainError
  application/       one use case per file, plus ports.ts
  infrastructure/    Postgres repositories, git mirror, crypto, filesystem
  interface/         http/, mcp/, views/, and the Astro pages
  config/            the only reader of process.env
```

Astro still needs a `pages/` directory. `astro.config.mjs` points `srcDir` at `src/interface` (or keeps `src/pages` as a thin re-export until the move). Pages call use cases. They do not import `pg` or write SQL.

`packages/anchoring` stays a library. It does not gain a `domain/` folder. It stops importing the reader.

### 2. Ports

Application code depends on these interfaces, not on `pg` or `GitMirror`:

| Port | Responsibility |
|---|---|
| `AnnotationRepository` | append event, get, list, export, triage and verdict queries, repo row, advisory lock |
| `BooksSource` | tip, show file, log, name-status, existence, archive a tree, categories and titles |
| `KeyStore` | list, create, revoke, authenticate an API key |
| `Clock` | `now(): string` (ISO-8601) |
| `IdGenerator` | `newId(): string` |

Use-case groups, one pull request each: annotations (create, post event, verdict, batch), read models (list, get, export, triage, verdicts), reconcile, keys. Infrastructure adapters are the current `store.ts`, `books.ts`, `keys.ts`, and `db.ts`, moved and narrowed.

### 3. Error model

```text
DomainError
  InvalidState   code invalid_state          HTTP 409
  NotFound       code not_found              HTTP 404
  Conflict       code conflict               HTTP 409
  Forbidden      code forbidden              HTTP 403
  Unauthorized   code unauthorized           HTTP 401
  Validation     code invalid_input (default) HTTP 422
```

`Validation` accepts another code when the API already uses one (`ambiguous`, `sha_not_default_branch`, `not_in_batch`). `Unauthorized` is included so a missing proxy user stays 401; the audit's list had no 401 type, and collapsing it into `Forbidden` would change the client contract.

`assertTransition` throws `InvalidState`. The regex reparse in `store.ts` is deleted.

`HttpError` remains only as the mapper's result inside `interface/`, for transport details that are not domain (unsupported media type, a route that does not exist). Use cases do not import it.

The mapper lives in one function used by `handleRequest` and the MCP adapter:

- A `DomainError` becomes `{ error: { code, message } }` and its status. MCP maps 403 to JSON-RPC `-32003` and other failures to `-32000`, as today.
- Any other throw becomes HTTP 500, body `{ error: { code: "internal", message: "internal error", request_id } }`. The process logs the request id and the real error. The client never sees the raw message.

`request_id` is the incoming `x-request-id` when it is a short token, otherwise a generated id.

### 4. Config injection

`config/load.ts` reads `process.env` once. `serve.ts` and the Astro middleware build that object at startup and pass it through `Astro.locals` and function arguments. `loadConfig()` default arguments inside use cases and repositories go away. Tests build a config object; they may still set `process.env` before constructing it.

`thresholdsFromEnv` moves next to that loader. Anchoring exports `Thresholds` and `DEFAULT_THRESHOLDS` and takes a `Thresholds` argument. It does not read `process.env`.

### 5. Dependency rules

dependency-cruiser, `npm run arch`:

- `packages/anchoring/**` must not import `pg`, `astro`, `node:*`, or `@jrcligny/reader`.
- `modules/annotation/src/domain/**` stays pure: no `pg`, `astro`, `node:*`, `@jrcligny/reader`, or any outer layer (`application/`, `infrastructure/`, `interface/`, `config/`, the composition root).
- `modules/annotation/src/interface/**` must not import `infrastructure/`. The composition root (`src/compose.ts` and `src/compose/`) sits outside `interface/` and is the only other module under `src/` that may.
- `application/` depends on `domain/` and ports only.
- No circular dependencies.

Every rule is an error. A rule that the tree violated started as a warning and became an error in the pull request that removed the last violation.

ESLint: `no-explicit-any` is an error in `domain/` and `application/`; `max-lines-per-function` 40 and `max-lines` 300 are warnings; `process.env` outside `config/` is `no-restricted-syntax`.

Extra scripts: fail if a diff touches `.github/workflows/`; fail on `green`, `emerald`, or `lime` in `*.css`, `*.tsx`, `*.astro`; fail on `octokit`, `api.github.com`, or `git push` in the service. CI warns when `modules/**` or `packages/**` change without `openspec/**` or `docs/**`, unless the PR label is `no-spec-change`. The label check cannot run in a local script; it lives only in `deploy/workflows/ci.yml`.

### 6. normalizeSource

The function is LF line endings then NFC. It moves to `packages/anchoring/src/text.ts`. `@jrcligny/reader` imports it from `@book-studio/anchoring` and re-exports it, so existing `import { normalizeSource } from '@jrcligny/reader'` keeps working. Anchoring drops its dependency on the reader.

### 7. Callout palette

In `packages/reader/web/styles/global.css`, `--callout-key` becomes amber and `--callout-tip` becomes blue/indigo, for both `:root` and `.dark`. Hue 150 (green) goes away. `openspec/config.yaml` drops the sentence that the public reader still uses green.

### 8. Tests

- `assertTransition`: one assertion per branch in SPEC §7.2, plus `shouldSkipTriage` for the §9.8 `triage_skip: ai_batch` path.
- Use cases run against in-memory fakes of the ports. No Postgres.
- `api.test.ts` splits by concern (create, events, authz, reconcile, keys) and still uses Postgres for the HTTP seam.
- Reader tests default `READER_ROOT` to `fixtures/books` when unset. CI stops cloning `feat/reader` and uses the books repository `main` only for the optional full-corpus job if the fixtures are not enough. The workflow runs reader tests against `main`.
- c8 thresholds start at the coverage measured when the gate is added (annotation near 65%) and rise where new tests land.

### 9. Pull request order

Each pull request branches from `main` after the previous one is merged. Order: instructions, cleanup, typecheck, guardrails, domain errors, anchoring, config injection, tests, HTTP split, layering (one use-case group per pull request), callout colors, then archive this change.

## Risks / Trade-offs

- A layering move can change import paths that Coolify's image build resolves. Each pull request builds the production image and smoke-tests `/healthz`, `/readyz`, a missing proxy header (401), `POST /mcp` without a key (401), and the UI with `X-Auth-Request-User: jrcligny` (200).
- Raising dependency-cruiser rules to errors before the move would make `main` red. Warnings first, errors when the violation is gone.
- Sharing one `ThemeToggle` must keep the shadcn menu. The reader copy is the source; the annotation module re-exports it.

## Migration Plan

No data migration. The projection and the event table stay. Rollback of a pull request is a revert; the schema does not change.

## Open Questions

None. The owner said to apply everything necessary.
