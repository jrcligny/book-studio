# Book Studio

Instructions for any coding agent working in this repository. `CLAUDE.md`, `.cursor/rules/`, and `.github/copilot-instructions.md` point here. When they disagree with this file, this file wins.

## Repository map

```text
book-studio/
  src/modules/annotation/  Astro SSR UI, JSON API, MCP server (schema annotation)
  src/modules/reading/     Markdown renderer, source map, book configuration, categories
                           (domain/ pure, infrastructure/ file loaders; entries index.ts, server.ts, browser.ts)
  src/shared/anchoring/    content anchors (exact, prefix, suffix, fuzzy hunk, triage), pure
  src/shared/git/          read-only git mirror
  src/config/              reads process.env once at startup
  src/compose.ts           composition root (with src/compose/)
  serve.ts, migrate.ts     production entry, one-off migration
  sql/, public/            migrations, static assets
  test/                    tests, one folder per module or shared kernel
  site/                    GitHub Pages site generated from openspec/ and docs/
  fixtures/books/          tiny book used by the tests
  openspec/specs/          behavioral source of truth
  openspec/changes/        in-flight OpenSpec changes
  docs/annotations/        architecture narrative, event schema, example.jsonl
  docs/adr/                decisions D1–D23
  docs/deploy/             Coolify production notes
  deploy/workflows/        CI and Pages workflows (copied into .github/workflows by hand)
  deploy/                  entrypoint used by the production image
```

`src/modules/annotation/` is the service:

```text
domain/            projection, state machine, entities, errors
application/       one use case per file, depending on ports
infrastructure/    Postgres, the git mirror, the filesystem, crypto
interface/         HTTP, MCP, Astro pages, views, CLI client
```

`src/config/` reads process.env once; `src/compose.ts` is the composition root.

`interface/` reaches Postgres and git only through `compose.ts`. There is no `lib/`.

The books stay in `jrcligny/ai-generated-books`. This repo does not contain them.

## Non-negotiable rules

- **OpenSpec is behavior only.** `openspec/specs/*` and OpenSpec changes describe what users and clients can observe. Architecture, layout, layers, and dependency rules go in ADRs (`docs/adr/`), this file, and the README. A pure refactor needs no OpenSpec delta.
- **Specs stay in sync.** A behavior change updates `openspec/specs/*` and, when the annotation contract is involved, `docs/annotations/SPEC.md` in the same pull request. Run `npm run validate:specs`.
- **Never write `.github/workflows/`.** The token has no workflow scope. Edit `deploy/workflows/` and say in the PR that the owner copies the file by hand.
- **UI.** shadcn/ui, light and dark mode. Accent is ink, slate, and blue. Never green, emerald, or lime.
- **The AI never marks an annotation resolved.** `resolved`, `reopened`, `triaged`, and `recategorized` are human-only. An AI may comment and record a verdict.
- **The service never writes to GitHub.** Git access is read-only. No GitHub API, no Octokit, no `api.github.com`, no `git push`.

`main` auto-deploys to production through Coolify. Every merge must be safe: tests green, no auth or startup regression.

## Dependency Rule

Dependencies point inward.

- `domain/` is pure. It does not import `pg`, `astro`, `node:*`, `process.env`, `HttpError`, or any outer layer.
- `application/` depends only on `domain/` and on ports. It does not import `infrastructure/`, `interface/`, `config/`, or `compose.ts`.
- `infrastructure/` implements the ports (Postgres, git mirror, crypto, filesystem).
- `interface/` (REST, MCP, Astro pages and views) calls use cases and maps `DomainError` to HTTP. It does not import `infrastructure/`.
- `compose.ts` is the only module under `src/` besides `infrastructure/` that may import `infrastructure/`.
- `process.env` is read only in `config/`, once at startup, and the resulting object is passed in.

`src/shared/anchoring` is a pure library: no `pg`, no `astro`, no `node:*`, no `#modules/reading`. Thresholds are arguments, not environment reads. `src/shared/git` takes its paths and environment as parameters and never changes `process.env`.

Module and kernel boundaries:

- `annotation` and the later `translation` module never import each other (ADR 0016). Export add-ons under `addons/` import only the reading module, never `annotation` or `translation`, and bring no Markdown parser of their own (ADR 0011, [docs/exports/DESIGN.md](docs/exports/DESIGN.md) §2).

- Outside `src/modules/reading`, import it only through `#modules/reading` (pure), `#modules/reading/server` (adds the file loaders), or `#modules/reading/browser` (source-map helpers). Never `domain/` or `infrastructure/` directly.
- Outside a shared kernel, import it only through its `index.ts` (`#shared/anchoring`, `#shared/git`). `src/shared` never imports `src/modules`.
- `reading/domain/` has no file access (`node:*`, `yaml`, `infrastructure/`). `reading/index.ts` and `browser.ts` never reach the loaders.
- The annotation `interface/` never reads files: no `fs`, no `#modules/reading/server`. Books come through the `BookCatalog` port from `compose.ts`.
- Page scripts (`interface/scripts/`) import only other page scripts and `#modules/reading/browser`.
- Every import resolves.

dependency-cruiser (`npm run arch`, `.dependency-cruiser.cjs`) checks every rule above as an error.

## Code rules

- Functions are at most 40 lines. Files are at most 300 lines.
- Errors are typed (`DomainError` and its subclasses). Do not throw `new Error('invalid_state: ...')` and parse the string later.
- No `any` in `domain/` or `application/`.
- One use case per file. Routes do not embed SQL.

## Before pushing

```bash
npm run typecheck && npm run lint && npm run arch && npm test && npm run validate:specs
```

`npm test` needs Postgres 16 (`postgres://annot:annot@127.0.0.1:5432/annot`).

## Decisions

D1–D23 live in [docs/adr/](docs/adr/README.md). `docs/annotations/SPEC.md` §3.1 is the index. Do not drop a decision by shortening a spec: link the ADR.
