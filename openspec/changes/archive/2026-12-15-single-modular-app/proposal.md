# Proposal: Single modular app

## Why

book-studio has one deployable, the annotation service, but it is built as four npm workspaces. The reader also carries a static Pages site that was never deployed, a glossary feature the annotation app never used, and book-maintenance commands. On 2026-12-15 the owner decided to make book-studio one application organized in modules ([D22](../../../docs/adr/0022-single-modular-app.md)) and to drop the site, the glossary, and the book CLIs ([D23](../../../docs/adr/0023-reader-site-glossary-and-book-clis-dropped.md)).

## What Changes

- **Removed (user-visible):** the reader's static site for GitHub Pages (navigation, search, pager, glossary tooltips, `page.json` endpoints), glossary linking and `glossary.yml`, and the commands `check`, `report`, `init-books`, `init-glossary`, `gen-glossary`.
- **Kept:** the renderer, the source map, selection conversion, book configuration, category resolution, callout colours, and the light/dark/system theme of the annotation app.
- **No behavior change:** the move from workspaces to one app under `src/`, the boundaries enforced by dependency-cruiser, the split of long files, injected git configuration, one coverage gate. These are recorded in ADRs, `AGENTS.md`, and the README, not in OpenSpec.
- **Spec hygiene:** requirements that describe architecture rather than observable behavior move from `openspec/specs/*` to ADRs and docs: annotations "Postgres is the source of truth" (its observable part becomes "Annotation history is append-only") and "Modules stay separate"; exports "One Markdown pipeline", "Add-ons do not import modules", and "Later add-ons use the same interface" (observable parts become "Exports match the reading view" and "English artifacts follow the English files"); reader "One pure renderer" (becomes "The reading view shows the rendered chapter"); translation "Separate module". Purpose lines no longer name code paths.

The change is implemented across the pull requests listed in `tasks.md`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `reader`: the static site, glossary linking, and the package contract are removed; book configuration no longer includes `glossary.yml` or a `check` command; theme and chrome requirements apply to the annotation app.
- `annotations`, `exports`, `translation`: architecture-only requirements move to ADRs; the observable parts are restated as behavior (no behavior change). `exports` "Distribution" drops the published reader and the Pages copy (D23).

## Impact

- Code: everything under `packages/` and `modules/` moves to `src/`; `packages/reader/web`, `client`, `ci`, the glossary, and the CLIs are deleted.
- Deployment: the Dockerfile and `deploy/docker-entrypoint.sh` change in two pull requests; each is checked with a local image against Postgres 16 before merge.
- Books repository: book configuration only (ai-generated-books#23); no `tools/reader`, no `glossary.yml`.
