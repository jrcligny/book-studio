# Proposal: Clean architecture

## Why

The annotation service works, and `main` deploys it. The module is still one `src/lib/` pile: HTTP, SQL, the state machine, and `process.env` share files. Unknown errors return the raw exception message. Anchoring imports the reader and reads the environment. There is no typecheck, lint, or dependency gate, so a later edit can break the layering or leak a secret into a 500 body without a failing check.

Jean-Rémy asked to apply the audit. The result must stay Clean Code and Clean Architecture, and every merge to `main` must stay safe to deploy.

## What Changes

- Agent instructions (`AGENTS.md` and the pointers around it) and ADRs for decisions D1–D21.
- Dead code, redundant dynamic imports, an N+1 re-read, and a duplicated theme toggle removed. No API change.
- `npm run typecheck` (`tsc --noEmit` per workspace, `astro check` for the annotation module) and the fixes it requires.
- ESLint, dependency-cruiser, and small policy scripts, wired through `deploy/workflows/ci.yml`. Reader CI clones the books repository at `main`.
- Typed `DomainError` subclasses. One HTTP mapper. Unknown errors become HTTP 500 with code `internal`, message `internal error`, and a `request_id`. The raw message is logged, not returned.
- `normalizeSource` moves into anchoring. Thresholds are a parameter. Anchoring no longer imports `@jrcligny/reader` or reads `process.env`.
- Configuration is loaded once at startup and injected.
- Domain state-machine tests, use-case tests with in-memory ports, a split of the scenario test, reader tests on `fixtures/books` by default, and c8 coverage in CI.
- `http.ts` becomes a route table, REST handlers, and an MCP adapter over the same use cases. Session HTML moves to a view module.
- `modules/annotation` is layered into `domain/`, `application/`, `infrastructure/`, `interface/`, and `config/`. SQL leaves pages and routes.
- Reader key and tip callouts leave the green hue (blue or indigo for tip, amber for key), in light and dark mode.

No other user-visible behavior changes. Status codes and error codes for known failures stay as they are.

## Capabilities

### New Capabilities

None. This change does not add a product capability.

### Modified Capabilities

- `annotations`: an unknown failure no longer returns the exception text. The JSON error carries `request_id`.
- `reader`: key and tip callout colors are no longer green.

## Impact

- Code: `modules/annotation`, `packages/anchoring`, `packages/reader`, root scripts, `deploy/workflows/ci.yml`.
- Specs: `openspec/specs/annotations`, `openspec/specs/reader`, `docs/annotations/SPEC.md`, `openspec/config.yaml`.
- Operations: the owner copies `deploy/workflows/ci.yml` into `.github/workflows/ci.yml` by hand. Nothing in this change is committed under `.github/workflows/`.
- Deploy: `main` still auto-deploys. Each pull request is merged only after tests, spec validation, the new checks, a production image build, and a container smoke test.
