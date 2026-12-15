# book-studio

Specifications and, in time, the implementation of a studio around AI-generated books: a shared Markdown **reader**, an **annotation** module with an MCP server so that Grok can assist human review, **export add-ons** (book PDF, cheat sheets), and a later **translation** module for a manual English edition of each book.

**Status: annotation MVP.** The reader code is in `packages/reader` (ported from [`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books) `tools/reader`, branch `feat/reader`, [PR #22](https://github.com/jrcligny/ai-generated-books/pull/22)). The annotation service, its API, MCP tools and reading UI are in `modules/annotation`. Translation and the export add-ons are still specifications only. The books themselves stay in `ai-generated-books`.

## Run locally

Postgres 16 and Node 22. From the repository root:

```bash
docker compose up --build
```

`docker-compose.yml` is **development only**. It starts Postgres and the service on port 3000, with `AUTH_MODE=dev` and the fixture book mounted at `/books`. Do not use it on the VPS. Without Docker, point `DATABASE_URL` and `BOOKS_PATH` at a local Postgres and a git clone (or `fixtures/books` after `git init`), then `npm ci && npm run dev`.

`AUTH_MODE=dev` is refused when `NODE_ENV=production`. Production is `AUTH_MODE=proxy` with `AUTH_ALLOWED_USERS` set (oauth2-proxy and Traefik on `book-studio.jrc-solutions.ovh`). See [docs/deploy/COOLIFY.md](docs/deploy/COOLIFY.md).

Workflow files are in `deploy/workflows/` and are copied into `.github/workflows` by hand (the token used for this repository has no workflow scope). See `deploy/workflows/README.md`.

Language: the specifications, the schema and all technical documentation are in English. The books stay in French. Chrome uses ink, slate, and blue, not green.

## Specifications

[`openspec/specs/`](openspec/specs) is the behavioral source of truth, in [OpenSpec](https://github.com/Fission-AI/OpenSpec) form (`## Purpose`, `### Requirement:`, `#### Scenario:` with `GIVEN` / `WHEN` / `THEN`). A change to behavior updates the matching requirement and the code in the same pull request. `docs/` stays the architecture record. Decisions D1–D21 are in [`docs/adr/`](docs/adr/README.md) and indexed from the annotation spec §3.1, so a shorter requirement does not drop a decision.

| Domain | What it contracts | Code |
|---|---|---|
| [reader](openspec/specs/reader/spec.md) | Renderer, source map, site shell | `packages/reader` |
| [annotations](openspec/specs/annotations/spec.md) | Events, projection, categories, identity | `modules/annotation` |
| [anchoring](openspec/specs/anchoring/spec.md) | Content hunks and triage | `packages/anchoring` |
| [reconcile](openspec/specs/reconcile/spec.md) | Default-branch advance | `modules/annotation` |
| [mcp](openspec/specs/mcp/spec.md) | Grok's tool channel | `modules/annotation` |
| [exports](openspec/specs/exports/spec.md) | PDF and cheat sheets (not built) | `addons/` later |
| [translation](openspec/specs/translation/spec.md) | Manual English edition (not built) | `modules/translation` later |

Proposed edits live in [`openspec/changes/`](openspec/changes) until they are archived into the specs. `npm run validate:specs` checks the OpenSpec structure, checks every line of `docs/annotations/example.jsonl` against the event schema, and runs `openspec validate --specs --strict`.

## Documents

- [Reader specification](docs/reader/SPEC.md)
- [Annotation service specification](docs/annotations/SPEC.md) (§18; decisions D1–D21 are in [docs/adr/](docs/adr/README.md))
- [Event schema](docs/annotations/annotation-event.schema.json) and [sample export](docs/annotations/example.jsonl)
- [Translation design](docs/translation/DESIGN.md) (later phase)
- [Exports design](docs/exports/DESIGN.md) (PDF, cheat sheets and other add-ons)
- [Coolify deployment](docs/deploy/COOLIFY.md)

## GitHub Pages

The specifications are published at **[https://jrcligny.github.io/book-studio/](https://jrcligny.github.io/book-studio/)**.

`site/` is an Astro site that reads `openspec/specs/**/spec.md`, the design docs, the event schema, and `example.jsonl` at build time. Nothing is copied into the site by hand. The build uses base path `/book-studio/` so asset and page links match a GitHub project site. `npm run build` inside `site/` also checks those links.

Two publish paths exist. The live site uses the branch below. The Actions workflow is the later replacement, once `pages.yml` is copied by hand.

### Branch publish (in use)

Pages deploys from the orphan branch `gh-pages`, folder `/` (root). That branch holds only the built site and a `.nojekyll` file, so GitHub Pages serves the files as-is and does not run Jekyll.

After a spec or design-doc change, from a clean checkout of `main` that matches `origin/main`:

```bash
npm run validate:specs
npm run publish:specs
```

`publish:specs` runs [`scripts/publish-specs.sh`](scripts/publish-specs.sh). The script runs `npm ci` and `npm run build` in `site/` with `SPECS_BASE=/book-studio`, then commits `site/dist` plus `.nojekyll` and pushes `gh-pages`. The first time, set **Settings → Pages → Deploy from a branch → `gh-pages` / root**. Later publishes only need the script. Pages rebuilds from the new branch tip, and the site updates when that build finishes.

### Actions workflow (later)

[`deploy/workflows/pages.yml`](deploy/workflows/pages.yml) builds the same site and deploys it with GitHub Actions. It is not under `.github/workflows/` because the token for this repository has no workflow scope. To switch:

1. Copy `deploy/workflows/pages.yml` to `.github/workflows/pages.yml`, and copy `deploy/workflows/ci.yml` to `.github/workflows/ci.yml` if that file is not there yet.
2. In **Settings → Pages**, set the source to **GitHub Actions**.
3. Push to `main`, or run the **pages** workflow. The site stays at `https://jrcligny.github.io/book-studio/`.

Switching the source to GitHub Actions leaves the `gh-pages` branch unused. Pages then serves the workflow artifact, and further `publish:specs` pushes do not change the live site. Delete the branch once you no longer need that history.

Build locally with `cd site && npm ci && npm run build`, then `npm run preview`. The preview is also under `/book-studio/`.

## Priorities

Work proceeds in this order. Translation is specified, but it is not the next thing to build.

1. **Reader** — finish and consume the shared renderer, source maps and site shell (and, if agreed, move the code into `packages/reader`).
2. **Annotation MVP** — capture, storage, triage, the reading app, the MCP server for Grok.
3. **Export add-ons** — book PDF (O'Reilly 7 × 9.19 in) and A4 chapter cheat sheets, **after** the annotation MVP (decision; [exports DESIGN](docs/exports/DESIGN.md#7-priority)).
4. **Translation** — manual English edition, including a one-chapter pilot. After the items above.

## Module layout

```text
book-studio/
  packages/
    reader/            # renderer, source maps, site shell (@jrcligny/reader)
    anchoring/         # content-based anchors: exact + prefix + suffix, fuzzy hunk apply, triage primitives
    platform/          # shared but thin: Access JWT, git mirror, ULID, event-envelope helpers
  modules/
    annotation/        # schema `annotation`. src/: domain, application, infrastructure, interface, config, compose.ts
    translation/       # later: tables, events, UI routes, MCP tools (schema `translation`)
  addons/
    pdf/               # whole-book PDF, O'Reilly 7 × 9.19 in print format
    cheatsheet/        # A4 revision-sheet template and builder
  charts/annot/        # Helm chart of the annotation module (to be added)
  deploy/              # Flux manifests, cluster entrypoint
  infra/terraform/     # Cloudflare, OVH object storage
  docs/
    reader/
    annotations/
    translation/
    exports/
  openspec/            # behavioral specs (source of truth) and change proposals
  site/                # GitHub Pages site generated from openspec/ and docs/
  scripts/             # validate:specs and publish:specs (gh-pages)
  .devcontainer/
  deploy/workflows/  # CI and the books-repo reconcile Action; copy into .github/workflows by hand
```

The books, their category files, hand-written cheat-sheet sources, `book.yml` / `books.yml`, and the GitHub Pages site remain in `jrcligny/ai-generated-books`.

## Dependency rules

- **Shared core** is only `packages/reader`, `packages/anchoring` and `packages/platform`.
- **`modules/annotation` and `modules/translation` do not import each other.** Each owns its Postgres schema, events, UI routes and MCP tools.
- **Add-ons** depend on `packages/reader` and on the book configuration. They do not import the annotation or translation modules. An English PDF, later, is just the reader pointed at `i18n/en/` files, if those files exist in git.
- `packages/reader` depends on nothing in `modules/` or `addons/`.
- `packages/anchoring` does not import `packages/reader`. The reader re-exports `normalizeSource` from anchoring. Anchoring does not depend on a module.
- `packages/platform` depends on neither module.

Annotations on a translated chapter do not couple the two modules: the annotation target is a file path such as `<book>/i18n/en/03-ch02.md`, plus an optional `lang` derived from that path. The annotation module treats it as another Markdown file in the git tree at a SHA (translation DESIGN §12.4, annotation SPEC §3.6).

## License

MIT (see [LICENSE](LICENSE)), **confirmed**. `jrcligny/ai-generated-books` has **no license** on file; this repository, which will also hold the service and reader code, is MIT.
