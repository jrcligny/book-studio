# book-studio

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**book-studio** is a studio around the AI-generated books of [`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books). It holds the shared Markdown **reader** used by the public books site and by the review UI, and a private **annotation service** where a human reviews the books, with an **MCP** endpoint that lets AI agents (Grok) assist the review. Annotations are tied to the text by content-based **anchors** that follow the passage when the chapter is edited, and a **reconcile** step re-anchors them whenever the default branch of the books repository moves. Humans always decide: neither the AI nor a merge ever resolves an annotation.

The books themselves stay in `ai-generated-books`; this repository only reads them. Technical documentation is in English; the books are in French.

**Status:** the reader and the annotation MVP are implemented. Export add-ons (book PDF, cheat sheets) and translation (a manual English edition) are specified but not built yet.

## Features

- **Reader** (`src/modules/reading`): one Markdown renderer, with a source map from every rendered character back to the `.md` source. It renders the reading view of the annotation app.
- **Annotations** (`src/modules/annotation`): review remarks stored as append-only events in Postgres, with per-book categories, threads, triage, verdicts and a JSONL export.
- **Anchoring** (`src/shared/anchoring`): anchors are the quote plus its surrounding context, like a diff hunk, so annotations survive edits. When a passage cannot be matched with confidence, the annotation goes to triage instead of being attached to the wrong place.
- **Reconcile on merge**: a GitHub Action in the books repository calls `POST /api/v1/reconcile` when a pull request is merged (no polling); a manual "Reconcile now" control is the fallback. A merge never resolves annotations.
- **MCP for AI agents**: `POST /mcp` lets an agent list and read annotations, read the anchored passage, comment, record a verdict and start a batch. It authenticates with an API key (`bks_…`) created on the `/keys` page.
- **Authentication**: in production, humans sign in through oauth2-proxy (GitHub login, allowlist) behind Traefik; the local dev mode is refused in production.

## Architecture

One npm package with one strict `tsconfig.json` and no workspaces (Node ≥ 22.18, decision D22). Code lives under `src/`; cross-folder imports use the `imports` map of `package.json` (`#shared/anchoring`, `#shared/git`, `#modules/reading`):

```text
book-studio/
  src/
    modules/
      annotation/      Astro SSR UI, JSON API, MCP server, API keys (Postgres schema `annotation`)
      reading/         Markdown renderer, source map, book configuration, categories
    shared/
      anchoring/       content-based anchors: exact, prefix, suffix, fuzzy hunk, triage (pure)
      git/             read-only git mirror of the books repository
    config/            the only code that reads process.env, once at startup
    compose.ts         composition root (with compose/)
  serve.ts, migrate.ts production entry and one-off migration
  sql/                 Postgres migrations
  public/              static assets of the app
  test/                tests, one folder per module or shared kernel
  site/                GitHub Pages site generated from openspec/ and docs/
  fixtures/books/      tiny book used by the tests and the dev stack
  openspec/            behavioral specs (source of truth) and change proposals
  docs/                architecture narrative, event schema, ADRs, deploy notes
  deploy/              production entrypoint and workflows to copy by hand
  scripts/             validate:specs, policy checks, publish:specs
```

Planned, not present yet: `src/modules/translation` and the export add-ons (PDF, cheat sheets).

### Clean Architecture in `src/modules/annotation`

```text
src/modules/annotation/
  domain/            projection, state machine, entities, typed errors — pure
  application/       one use case per file, depending on ports
  infrastructure/    Postgres, git mirror, filesystem, crypto, event schema, ids
  interface/         HTTP routes, MCP, Astro pages and views, CLI client
src/config/          reads process.env once at startup
src/compose.ts       composition root: wires interface to infrastructure
src/compose/         wiring helpers used by compose.ts
```

Dependencies point inward. `interface/` reaches Postgres and git only through `compose.ts`.

```mermaid
flowchart LR
  I[interface<br/>HTTP · MCP · Astro] --> A[application<br/>use cases + ports]
  A --> D[domain]
  F[infrastructure<br/>Postgres · git · crypto] --> A
  F --> D
  C[compose.ts] --> I
  C --> F
  CFG[config] -.-> C
```

The rules are enforced by `npm run arch` (dependency-cruiser) and described in [AGENTS.md](AGENTS.md).

## Specifications

[`openspec/specs/`](openspec/specs) is the behavioral source of truth, in [OpenSpec](https://github.com/Fission-AI/OpenSpec) form. A behavior change updates the spec and the code in the same pull request. Proposed edits live in [`openspec/changes/`](openspec/changes) until they are archived.

| Domain | What it contracts | Code |
|---|---|---|
| [reader](openspec/specs/reader/spec.md) | Renderer, source map, book configuration | `src/modules/reading` |
| [annotations](openspec/specs/annotations/spec.md) | Events, projection, categories, identity | `src/modules/annotation` |
| [anchoring](openspec/specs/anchoring/spec.md) | Content hunks and triage | `src/shared/anchoring` |
| [reconcile](openspec/specs/reconcile/spec.md) | Default-branch advance | `src/modules/annotation` |
| [mcp](openspec/specs/mcp/spec.md) | The AI tool channel | `src/modules/annotation` |
| [exports](openspec/specs/exports/spec.md) | PDF and cheat sheets (not built) | later |
| [translation](openspec/specs/translation/spec.md) | Manual English edition (not built) | later |

The specs are published at **<https://jrcligny.github.io/book-studio/>**. `npm run publish:specs` builds `site/` and pushes it to the `gh-pages` branch. If the site returns 404, enable it once in **Settings → Pages → Deploy from a branch → `gh-pages` / root**.

Longer design documents:

- [Reader specification](docs/reader/SPEC.md)
- [Annotation service specification](docs/annotations/SPEC.md)
- [Event schema](docs/annotations/annotation-event.schema.json) and [sample export](docs/annotations/example.jsonl)
- [Exports design](docs/exports/DESIGN.md)
- [Translation design](docs/translation/DESIGN.md)

## Quick start (local development)

Requirements: Node ≥ 22.18, and Postgres 16 (via Docker, or installed locally).

With Docker:

```bash
git clone https://github.com/jrcligny/book-studio
cd book-studio
docker compose up --build
```

[`docker-compose.yml`](docker-compose.yml) is **development only**: it starts Postgres and the service on <http://localhost:3000> with `AUTH_MODE=dev` and the fixture book mounted at `/books`.

Without Docker, start a Postgres 16 reachable at `postgres://annot:annot@127.0.0.1:5432/annot` (the dev default), then:

```bash
npm ci
git -C fixtures/books init -q && git -C fixtures/books add -A && git -C fixtures/books -c user.email=dev@localhost -c user.name=dev commit -qm fixture
DATABASE_URL=postgres://annot:annot@127.0.0.1:5432/annot \
BOOKS_PATH=$PWD/fixtures/books AUTH_MODE=dev npm run dev
```

In development, `BOOKS_PATH` must be a git repository with at least one commit: either a clone of `ai-generated-books`, or the fixture after `git init && git add -A && git commit -m fixture` in `fixtures/books`. Migrations are applied automatically when the database is first used. Stop the Docker stack first if it already uses ports 3000 or 5432.

`AUTH_MODE=dev` is refused when `NODE_ENV=production`.

## Quality gates

Run these before pushing:

```bash
npm run typecheck && npm run lint && npm run arch && npm test && npm run validate:specs
```

| Command | Checks |
|---|---|
| `npm run typecheck` | `tsc` on the whole repository (one strict `tsconfig.json`), plus `astro check` |
| `npm run lint` | ESLint (length limits, code rules) |
| `npm run arch` | dependency-cruiser: layer, module, and shared-kernel boundaries (every rule an error) |
| `npm test` | unit and integration tests, reader tests on `fixtures/books` (needs Postgres 16) |
| `npm run test:coverage` | tests with coverage over `src/` (`.c8rc.json`), failing below 86 % of lines |
| `npm run test:reader` | reader tests (`READER_ROOT` points at a books checkout) |
| `npm run validate:specs` | OpenSpec structure, `example.jsonl` against the event schema, `openspec validate --specs --strict` |
| `npm run policy` | no edits under `.github/workflows/`, no green/emerald/lime in the UI, no GitHub writes |

The same checks are defined in [`deploy/workflows/ci.yml`](deploy/workflows/ci.yml). The token used on this repository has no workflow scope, so workflow files live in `deploy/workflows/` and are copied into `.github/workflows/` by hand (see [`deploy/workflows/README.md`](deploy/workflows/README.md)).

## Deployment

Production runs on Coolify at <https://book-studio.jrc-solutions.ovh>: see [docs/deploy/COOLIFY.md](docs/deploy/COOLIFY.md). `main` is deployed automatically.

- Human login goes through **oauth2-proxy** (`auth.jrc-solutions.ovh`, GitHub login) with Traefik forward-auth. The app runs with `AUTH_MODE=proxy` and only accepts logins in `AUTH_ALLOWED_USERS`.
- `/mcp` is outside the proxy and requires a **Bearer API key**. Keys are created and revoked on the **`/keys`** page.
- Postgres 16 is a separate Coolify resource; the books are cloned into a persistent `/books` volume from `main`.

## Working with AI agents

[AGENTS.md](AGENTS.md) is the entry point for coding agents (`CLAUDE.md`, `.cursor/rules/` and `.github/copilot-instructions.md` point to it). It lists the repository map, the non-negotiable rules (specs in sync with code, no writes to `.github/workflows/`, shadcn/ui with no green, AI never resolves, read-only git) and the dependency rule.

## Decisions

Decisions D1–D21 are recorded as ADRs in [`docs/adr/`](docs/adr/README.md). Some early hosting decisions (k3s, Cloudflare Tunnel) were later replaced by the Coolify deployment described above.

## Priorities

1. Reader
2. Annotation MVP
3. Export add-ons (book PDF, chapter cheat sheets)
4. Translation (manual English edition)

## License

[MIT](LICENSE).
