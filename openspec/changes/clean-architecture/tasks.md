# Tasks

## 1. Agent instructions

- [x] 1.1 Add root `AGENTS.md` with the repo map, non-negotiable rules, the Dependency Rule, code rules, the pre-push command, and a pointer to `docs/adr/`
- [x] 1.2 Add `CLAUDE.md`, `.cursor/rules/*.mdc`, and `.github/copilot-instructions.md` pointing at `AGENTS.md`
- [x] 1.3 Create `docs/adr/` with D1–D21 and point `docs/annotations/SPEC.md` §3.1 at them
- [x] 1.4 `npm run validate:specs` passes

## 2. Quick cleanup

- [x] 2.1 Remove the dead code in the triage handler (`http.ts` around the unused destructure)
- [x] 2.2 Remove redundant `await import('./auth.ts'|'./store.ts')` where the module is already imported
- [x] 2.3 Map the triage `SELECT` rows in place instead of calling `getAnnotation` per row
- [x] 2.4 Share one `ThemeToggle` between the reader and the annotation module

## 3. Typecheck

- [x] 3.1 Add `typescript`, `@types/node`, `@types/pg`, and `npm run typecheck` (`tsc --noEmit` per workspace, `astro check` for the annotation module)
- [x] 3.2 Fix type errors, including `Projection` not exported from `store.ts`, `CommitInfo.message` versus `{sha, body}`, the `Map` element type in reconcile, the `Quote` mismatch, and `any`
- [x] 3.3 Run typecheck from `deploy/workflows/ci.yml`

## 4. Guardrails

- [x] 4.1 ESLint with typescript-eslint: `npm run lint`; `no-explicit-any` error in domain and application; `max-lines-per-function` 40 and `max-lines` 300 as warnings; `no-restricted-syntax` for `process.env` outside config
- [x] 4.2 dependency-cruiser `npm run arch`: anchoring and domain must not import `pg`, `astro`, `node:*`, or `@jrcligny/reader`; interface must not import infrastructure; no cycles. Passing rules are errors; known violations start as warnings
- [x] 4.3 Scripts that fail on a `.github/workflows/` diff, on green/emerald/lime in css/tsx/astro, and on octokit, `api.github.com`, or `git push` in the service
- [x] 4.4 CI warning when `modules/**` or `packages/**` change without `openspec/**` or `docs/**`, unless the label is `no-spec-change`
- [x] 4.5 `deploy/workflows/ci.yml` runs the reader tests against the books repository branch `main`

## 5. Typed domain errors

- [x] 5.1 Add `DomainError` with `InvalidState`, `NotFound`, `Conflict`, `Forbidden`, `Unauthorized`, and `Validation`
- [x] 5.2 Replace `invalid_state:` strings and use-case `HttpError` throws
- [x] 5.3 One HTTP mapper in the interface; delete the regex reparse in `store.ts`
- [x] 5.4 Unknown errors are HTTP 500 with code `internal`, message `internal error`, and `request_id`; the raw message is only logged
- [x] 5.5 Spec delta and `openspec/specs` plus `docs/annotations/SPEC.md` describe that body
- [x] 5.6 Test: `ai-reader`, `ai-judge`, and `ai-writer` each get `invalid_state` on `resolved`, `reopened`, `triaged`, and `recategorized`

## 6. Anchoring standalone

- [x] 6.1 Move `normalizeSource` into anchoring; the reader imports it from there (or a shared pure package) and re-exports it
- [x] 6.2 Move `thresholdsFromEnv` into config; anchoring takes `Thresholds` as a parameter
- [x] 6.3 The anchoring dependency-cruiser warning becomes an error

## 7. Config injection

- [ ] 7.1 Read the environment once at startup (`serve.ts` and the Astro middleware)
- [ ] 7.2 Pass the config via `Astro.locals` or the composition root
- [ ] 7.3 Remove scattered `loadConfig()` defaults on the request path

## 8. Tests

- [ ] 8.1 Unit tests for `assertTransition`, branch by branch, including the §9.8 `triage_skip` `ai_batch` path
- [ ] 8.2 Use-case tests with in-memory fakes of the ports (no Postgres)
- [ ] 8.3 Split `api.test.ts` into focused tests
- [ ] 8.4 Reader tests use `fixtures/books` when `READER_ROOT` is unset
- [ ] 8.5 c8 coverage in CI, threshold at the current level, raised where tests were added

## 9. HTTP split

- [ ] 9.1 Route table, REST handlers, and an MCP adapter that call the same use cases
- [ ] 9.2 Move the HTML out of `session.ts` into a view module

## 10. Layering

- [ ] 10.1 `domain/` holds the projection, the state machine, and entities
- [ ] 10.2 `application/` holds one use case per file, depending on ports
- [ ] 10.3 `infrastructure/` holds Postgres, the git mirror, crypto, and filesystem
- [ ] 10.4 `interface/` holds HTTP, MCP, Astro pages, and views; `config/` holds env loading
- [ ] 10.5 One use-case group per pull request; tests stay green
- [ ] 10.6 Every dependency-cruiser rule is an error
- [ ] 10.7 SQL is gone from pages and routes (the triage query, the shell counts, the keys page)

## 11. Callout colors

- [ ] 11.1 Replace the green key and tip callouts with amber (key) and blue or indigo (tip), light and dark
- [ ] 11.2 Update `openspec/config.yaml` and any spec that mentions the green tint

## 12. Archive

- [ ] 12.1 `openspec archive` this change so `openspec/specs` stays the source of truth
- [ ] 12.2 Update `AGENTS.md` to the final layout
- [ ] 12.3 `docs/deploy/COOLIFY.md` and `README.md` match the tree
- [ ] 12.4 `npm run validate:specs` passes
