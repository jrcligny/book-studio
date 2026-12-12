# Review annotations: specification

Behavioral requirements that stay in sync with the code are the OpenSpec files [annotations](../../openspec/specs/annotations/spec.md), [anchoring](../../openspec/specs/anchoring/spec.md), [reconcile](../../openspec/specs/reconcile/spec.md), and [MCP](../../openspec/specs/mcp/spec.md). This document remains the architecture and decision record, including D1–D21 and §18. Where an older sentence and §18 disagree, §18 and the OpenSpec requirement describe what the code does.

Status: draft, schema version `1.0`. This document lives in `jrcligny/book-studio`. The annotation service it describes is not implemented yet. The reader library that today lives in [`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books) (`tools/reader`, branch `feat/reader`, [PR #22](https://github.com/jrcligny/ai-generated-books/pull/22)) will move to `packages/reader` in this repository (decision, section 3.5). Until that move, only that library exists: the renderer, the source map, the category loader and the static category checks. This document defines the architecture, the data model, the rules and the integrations that the service must follow.

Architecture in one sentence: **a Postgres database owned by an annotation service is the source of truth; the service runs on a single-node k3s on an OVH VPS with no inbound port, is exposed only through a Cloudflare Tunnel behind Cloudflare Access, is notified of new default-branch commits by a GitHub Action in the books repository, renders the books with the same reader as the GitHub Pages site, fills a triage queue for the human, and offers the same data to Grok through an MCP server; JSONL exists only as an export format.** Annotations are not stored in the book repository.

Language: this specification, the JSON Schema and all technical documentation are in English. The books stay in French, so quoted text (`exact`, `prefix`, `suffix`) is French. Annotation comments (`body`, `acceptance_criteria`, `suggested_text`, thread replies) are editorial content and may be written in French.

Related files:

- [`annotation-event.schema.json`](annotation-event.schema.json): JSON Schema (draft 2020-12) for one event. It is the contract of the `payload` column of the events table and of every line of a JSONL export. These files live in this repository (section 3.5).
- [`example.jsonl`](example.jsonl): sample **export** on Chapter 2 of *Fondamentaux du Machine Learning* (Appendix A)
- [`annotations/categories.base.yml`](https://github.com/jrcligny/ai-generated-books/blob/feat/reader/annotations/categories.base.yml): base list of annotation categories (in the books repository, on `feat/reader`)
- [`../reader/SPEC.md`](../reader/SPEC.md): specification of the reader (renderer, source map, site URLs, endpoints, annotation-app mode, published package)
- [`tools/reader/README.md`](https://github.com/jrcligny/ai-generated-books/blob/feat/reader/tools/reader/README.md): reader commands and usage (code still in the books repository, on `feat/reader`)
- [`../translation/DESIGN.md`](../translation/DESIGN.md): design of the later translation module (a sibling of this one, not part of it)
- [`../exports/DESIGN.md`](../exports/DESIGN.md): design of the export add-ons (PDF, cheat sheets)

This repository is `jrcligny/book-studio`. It owns the specifications and will hold the implementation, as a monorepo of packages, modules and add-ons (section 3.5). The reader **code** moves to `packages/reader` in this repository (decision D19). Until the move is done, it still lives in the books repository (`tools/reader`).

Marking: **proposal** means a recommendation the owner has been told about and has not formally decided. Everything else in the infrastructure sections is a decision.

## 1. Purpose

The books in this repository are AI-generated. Human review produces remarks on style, clarity, depth and structure. This system records them so that:

1. Each remark stays attached to the **passage** it targets, not to a line number, so that an edit elsewhere in the file neither moves nor invalidates it.
2. Remarks are stored as **events in Postgres**, the source of truth, in an append-only table (section 4). They are not stored in the book repository. **JSONL is an export format** for archive snapshots and for bulk hand-off (section 15).
3. Each remark carries a **category** from the book's closed list of categories (section 6.1).
4. A resolved remark records the **SHA of the commit on the default branch** that addresses it.
5. Whenever a chapter changes on the default branch, the service re-anchors the remarks still open and fills the **triage queue** (section 10). It does not block merges.
6. If the passage of an unresolved annotation has been rewritten, a **human** is asked whether to keep, modify or resolve the annotation (section 9.7). The service never decides triage on its own and never blocks a merge.
7. Open remarks are handed to **Grok through an MCP server** (section 11.8), which can read them, record verdicts (optionally proposing a resolution SHA) and comment, without the AI resolving, triaging or reopening, and without the AI editing outside the annotated passages (section 11).

### 1.1 Out of scope

- The code of the service, the Helm chart, the Flux manifests and the Terraform of the annotation stack: this spec fixes their behavior and gives outlines and pseudo-code where useful (sections 13 and 16). They will be implemented in this repository (section 3.5).
- The look and feel of the reading view (shadcn/ui, light and dark themes): see [`../reader/SPEC.md`](../reader/SPEC.md).
- Editing the books: the annotation module never writes to the books repository (decision D7). A later write identity for translation pull requests on `i18n/**` belongs to the translation module (translation DESIGN §5.5).
- Annotations on text that exists only on a pull request (section 10.2).
- An administrative redaction or erasure feature for stored events (section 11.8). Events are append-only.

## 2. Glossary

| Term | Meaning |
|---|---|
| Source | Markdown file of a chapter, e.g. `fondamentaux-machine-learning/03-ch02.md` |
| Annotation | One review remark, identified by a ULID, with its target, category and comment thread |
| Event | One immutable fact about an annotation: creation, comment, re-anchoring, status change, resolution, reopening, triage. One row of the `events` table |
| Events table | Append-only Postgres table holding every event: the source of truth |
| Projection | Current state of an annotation, computed by applying its events. Stored in the `annotations` table, rebuildable from the events |
| Export | A JSONL file produced from the events table (section 15). Never read back as truth, except by `annot import` into an empty database |
| Service | The annotation service: web UI, API, MCP server, workers (section 3) |
| Default branch | The branch annotations anchor to (`main`) |
| Mirror | Bare git clone of the repository kept by the service, to read text at any SHA |
| Hunk | The authoritative passage anchor: the exact segment plus the context before and after it (`exact`, `prefix`, `suffix`), resolved from content like a diff hunk (section 5.1) |
| Anchor | What ties an annotation to its text: the hunk, an optional position hint, a heading path, `base_sha` |
| `base_sha` | Default-branch commit at which the anchor was last placed or re-anchored |
| Batch | Set of annotations sent together to the AI for one rewrite, registered by `start_batch` or `POST /api/v1/batches` (section 11.1) |
| Access | Cloudflare Access: the only authentication in front of the service. It forwards a signed JWT that the service validates (section 14) |
| Tunnel | Cloudflare Tunnel: the outbound connection through which the service is published; no port is open on the VPS (section 13.3) |
| MCP | Model Context Protocol. The service exposes an MCP server over Streamable HTTP as the AI channel (section 11.8) |
| Principal | The validated identity of a request: a human (email) or a machine (service token), mapped to an `actor` (section 14.3) |
| `on_behalf_of` | The human accountable for an action performed by an AI (section 14.3) |
| Zone | The Markdown extent used to detect a rewrite: for a passage, the enclosing block or blocks; for a section, chapter or book, the identity of that target (heading path, file, book), not its body (section 9.7) |
| Triage | Human choice, on an unresolved annotation whose passage changed, to keep, modify or resolve it (section 9.7) |
| Resolved category list | Categories available in one book: the base list modified by the book's file (section 6.1) |

## 3. Architecture

### 3.1 Decisions

| # | Decision | Consequence |
|---|---|---|
| D1 | Postgres is the source of truth. | One append-only `events` table; all state is derived from it (section 4). |
| D2 | JSONL is an export format only. | `annot export`, nightly snapshots, and `example.jsonl` as a sample (section 15). |
| D3 | Annotations do not live in the book repository. | No `<book>/.annotations/`, no `merge=union`, no append-only CI step, no annotation commits, no journal renames. |
| D4 | Hosting: **single-node k3s on an OVH VPS** (VPS-1 or VPS-2). | No Kubernetes ingress controller, no certificate manager, no public port (sections 13.1 and 13.3). |
| D5 | **Exposure only through a Cloudflare Tunnel; no open port on the VPS.** | `cloudflared` runs in the cluster and connects outbound. The firewall is deny-all inbound (section 13.3). |
| D6 | **Cloudflare Access is mandatory in front of everything** and is the only human authentication. | The service validates the Access JWT on every request and never trusts a plain header (section 14). There is no GitHub OAuth and no login page of its own. |
| D7 | The annotation module only **reads** the books repository. New default-branch commits are announced by a GitHub Action in that repository that calls `POST /api/v1/reconcile` through Access (a service token). | A read-only deploy key is used to fetch on reconcile. There is no poller and no webhook. A lost notification is recovered only by the manual Reconcile now button (section 10). |
| D8 | The default branch is the only baseline. | Annotations anchor to default-branch commits. Annotations on pull-request-only text are not supported (section 10.2). |
| D9 | Humans decide. | Triage, resolution and reopening are human only. The AI proposes a verdict; a human validates it (section 11.6). |
| D10 | The service never blocks a merge. | A new default-branch commit re-anchors open annotations and fills the triage queue (section 10). |
| D11 | One renderer. | The reading view of the service is `packages/reader` in app mode, the same `render()` as the GitHub Pages site (reader SPEC §12). |
| D12 | **An MCP server is the AI channel.** | Grok reads annotations, records verdicts and comments through MCP over Streamable HTTP, authenticated by Access (section 11.8). It does not resolve. |
| D13 | Anchors are content-based hunks. | `exact` + `prefix` + `suffix` are authoritative; a stored position is an optional hint (section 5.1). |
| D14 | **GitOps with Flux from one repository.** | The service repository holds the app, the Helm chart and the Flux manifests; images are built by GitHub Actions to GHCR; Flux image automation (`ImageRepository`, `ImagePolicy`, `ImageUpdateAutomation`) commits the new tag with a write deploy key scoped to this repository; secrets are SOPS + age (sections 3.5 and 13.2). |
| D15 | Development from an iPad: Safari and GitHub Codespaces. | A devcontainer and a Postgres container; no local cluster (section 13.9). |
| D16 | **Annotation and translation are separate modules.** | Separate Postgres schemas, events, UI routes and MCP tools. Neither module imports the other. They share only `packages/reader`, `packages/anchoring` and `packages/platform` (section 3.5). |
| D17 | **Priority: reader, then annotation MVP, then export add-ons, then translation.** | Translation is specified and lives in this repository, but it is not the next thing to build (README, translation DESIGN §16, exports DESIGN §7). |
| D18 | **Access identity provider is GitHub. The owner is the only allowlisted human.** | Further people and roles can be added later. There is no one-time PIN and no Google IdP (section 14). |
| D19 | **The reader is implemented in this repository, as `packages/reader`.** | The books, category files, hand-written cheat-sheet sources and the GitHub Pages site stay in `ai-generated-books`. The code still lives in `tools/reader` there until the move is done (section 3.5). |
| D20 | **Postgres is CloudNativePG on the VPS.** | A single instance, with the Barman plugin on an 8 GB VPS recommended; a 4 GB VPS with a nightly `pg_dump` remains the documented fallback (section 13.5). An OVH managed database is not chosen. |
| D21 | **Merging a pull request on the books repository never resolves annotations automatically** (2026-12-08). | The owner always validates resolution in book-studio. The triage queue and the verdicts-to-validate view stay the primary validation surface. The AI never marks an annotation resolved. Discussion of the remark lives in the annotation's thread in book-studio, which may link the related pull request (`pr_url` and/or the PR number stored as `pr`). Pull-request review comments are not synced, and the service never writes to GitHub. A reconcile notification may include PR metadata (PR number, merge SHA, `merged_by`) for display only — “PR #N merged” next to the linked annotations and verdicts. It does not change status, and the service never reads pull-request text (sections 8.2, 10.3, 11.6). |

Why not keep JSONL in the repository (the previous design): the journals needed `merge=union` plus conflict rules between branches, a CI that re-anchored and pushed commits, a squash-merge workaround with a post-merge job, comments public with the repository, and no way to query. A database removes those problems.

### 3.2 Components

```text
 iPad (Safari, Codespaces)                      Grok (remote MCP client)
        │                                              │  CF-Access-Client-Id / -Secret
        ▼                                              ▼
   Cloudflare edge:  Cloudflare Access (login, or service token)  ──▶  Cloudflare Tunnel
                                                                           │ (outbound from the VPS)
 ┌──────────────── OVH VPS, k3s single node, deny-all inbound ─────────────┼───────────┐
 │  cloudflared (Deployment) ──▶ annot-app  (web UI, JSON API, /mcp)        │           │
 │                                   │                                      │           │
 │            annot-worker ◀── Postgres (CloudNativePG, 1 instance) ────────┘           │
 │            (reconcile / advance)  │                                                  │
 │                 │                 └── WAL + base backups ──▶ OVH Object Storage (S3) │
 │       git fetch on reconcile  ──▶ github.com        Flux ◀── git poll ── book-studio │
 │           (read-only deploy key)                                                     │
 └───────────────────────────────────────────────────────────────────────────────────────┘
```

| Component | Role |
|---|---|
| Cloudflare Access | Authenticates every request before it reaches the cluster: a human through the identity provider, or a machine through a service token (section 14). |
| `cloudflared` | Deployment in the cluster. Outbound tunnel to Cloudflare; routes the app hostnames to the `annot-app` Service (section 13.3). |
| `annot-app` | HTTP: reading view and triage UI (reader in app mode), JSON API, the MCP endpoint, export endpoint. Validates the Access JWT. Stateless. |
| `annot-worker` | Consumes the Postgres job queue: `advance_default` after a reconcile request (the books-repository Action, or Reconcile now). May run in the same image as `annot-app` with another entrypoint. |
| Postgres | Events, projections, jobs, batches, reconcile state. |
| Mirror | Bare clone (`git clone --mirror`) used to read Markdown and configuration at a given SHA (section 5.5). A cache, rebuildable. |
| CronJobs | JSONL snapshot, materialized view refresh (section 13.1). |
| Flux | Reconciles the cluster from the service repository (section 13.2). |

Technology constraints: TypeScript on Node ≥ 22.18, so the service can use the published reader package (`render`, `normalizeSource`, source map functions, loaders; reader SPEC §14); Postgres ≥ 16; the job queue is Postgres (`FOR UPDATE SKIP LOCKED`), no Redis or broker.

### 3.3 Where each thing lives

| Data | Lives in | Why |
|---|---|---|
| Chapters, `book.yml`, `glossary.yml`, `STYLE.md`, `books.yml` | Books repository | They are the books |
| `annotations/categories.base.yml`, `<book>/annotation-categories.yml` | Books repository, next to each book | Book configuration: reviewed in pull requests, versioned with the text (section 6.1) |
| Events and projections of annotations | Postgres | Source of truth |
| Jobs, batches, reconcile state (`processed_sha`) | Postgres | Operational state |
| Text at a given SHA | Mirror (cache) | Derived from git |
| Re-anchoring thresholds, principal allowlist, limits | Helm values (ConfigMap), in the service repository | Service configuration (sections 9.2, 14.3) |
| Manifests, chart, Flux configuration | Service repository | GitOps (section 13.2) |
| Secrets | SOPS-encrypted in the service repository, decrypted by Flux into Kubernetes Secrets | Section 13.4 |
| Backups and JSONL snapshots | OVH Object Storage (recommended), S3 API | Section 15 |

### 3.4 API surface

All JSON endpoints are under `/api/v1`. Every route requires a valid Access JWT (section 14.2). Clients send the type-specific fields of an event; **the service sets** `schema_version`, `event_id`, `ts`, `actor` and `on_behalf_of` (from the authenticated principal, section 14.3) and, for service events, `base_sha`. The completed event is validated against the JSON Schema before it is stored.

| Method and path | Purpose |
|---|---|
| `GET /<book>/<piece>/?ref=<sha>` | Reading view with highlights and capture (reader SPEC §12). `ref` defaults to the processed default-branch SHA |
| `GET /<book>/<piece>/page.json?ref=…`, `GET /<book>/categories.json?ref=…` | Reader endpoints (reader SPEC §2.4), served dynamically at `ref` |
| `GET /triage` | Triage queue of the default branch (section 9.7) |
| `GET /api/v1/whoami` | The validated identity: principal, mapped `actor`, role (section 14.3) |
| `GET /api/v1/annotations?book&chapter&status&category&triage&anchor_state` | Projection, filtered |
| `POST /api/v1/annotations` | `created` |
| `POST /api/v1/annotations/{id}/events` | `commented`, `status_changed`, `resolved`, `reopened`, `triaged`, `recategorized`, and `reanchored` with `method: manual` |
| `GET /api/v1/annotations/{id}` | Projection and events of one annotation |
| `POST /api/v1/batches` | Build or register a batch (section 11.1) |
| `GET /api/v1/export.jsonl?…` | Export (section 15.1) |
| `POST /api/v1/reconcile` | Fetch the default-branch tip and run `advance_default` if it has moved (section 10.4). Called by the books-repository Action (service token `gh-notify`) or by the Reconcile now button. The Action may include optional PR metadata (`pr`, `pr_url`, `merge_sha`, `merged_by`) for display only; it never changes annotation status (section 10.3, D21) |
| `GET /verdicts` | Queue of AI verdicts awaiting a human decision (section 11.6) |
| `POST /mcp` (and `GET /mcp`) | MCP server, Streamable HTTP (section 11.8) |
| `GET /healthz`, `GET /readyz`, `GET /metrics` | Operations (section 13.7). Reachable from inside the cluster only; not published through the Tunnel |

### 3.5 Repositories, GitOps and the reader package

This repository, `jrcligny/book-studio`, **owns the specifications** (this document, the [reader specification](../reader/SPEC.md), the [translation design](../translation/DESIGN.md) and the [exports design](../exports/DESIGN.md)), the event schema and the sample export. The implementation lives here as well, as a monorepo of packages, modules and add-ons. There is no `tools/annot/` in the books repository.

The books repository ([`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books)) stays the books, the category files, hand-written cheat-sheet sources, and the GitHub Pages site. **Decision (D19):** the reader **code** moves to `packages/reader` in this repository, so the specification and the implementation stay in one place. Until the move is done, the code still lives in `tools/reader` there and is published as a versioned npm package (below). When it moves, the rejected per-book categories `workshop`, `listing` and `math` must be dropped from that tree (section 6.1); `ai-generated-books` is not edited for that in this documentation pass.

**Annotation and translation are two modules (decision D16).** They share only `packages/reader`, `packages/anchoring` and `packages/platform`. Each owns its Postgres schema (`annotation`, `translation`), its events, its UI routes and its MCP tools. **Neither imports the other.** Export add-ons (`addons/pdf`, `addons/cheatsheet`) depend on the reader and the book configuration only; they do not import either module ([exports DESIGN](../exports/DESIGN.md)).

**One repository or two for the service (decision: one).** The owner wants "everything driven from one GitHub repo". A split into an app repository and a GitOps repository is the usual pattern when several teams or several clusters are involved; here there is one developer, one cluster and one studio, so the split would only add a second repository to keep in step and a cross-repo token for image bumps. The trade-off accepted: an application commit and a deployment commit share one history, and a deployment-only change (a values edit) re-runs no image build because the workflow is path-filtered.

```text
book-studio/
  packages/
    reader/                          # renderer, source maps, site shell
                                     # (today still in ai-generated-books/tools/reader; move decided)
    anchoring/                       # exact + prefix + suffix, fuzzy hunk apply, triage primitives
    platform/                        # Access JWT, git mirror, ULID, event-envelope helpers
  modules/
    annotation/                      # app, worker, CLI, SQL (schema annotation), UI, MCP
    translation/                     # later: same shape, schema translation; does not import annotation
  addons/
    pdf/                             # whole-book PDF, O'Reilly 7 × 9.19 in
    cheatsheet/                      # A4 revision-sheet template and builder
  charts/annot/                      # Helm chart of the annotation module (to be added)
  deploy/
    clusters/vps/                    # Flux entrypoint for the single cluster
      flux-system/                   # created by `flux bootstrap`
      infrastructure.yaml            # Kustomization: operators and cloudflared
      apps.yaml                      # Kustomization: HelmReleases
    infrastructure/                  # CloudNativePG operator + barman plugin, cloudflared, namespaces
    apps/annot/                      # HelmRelease, values, SOPS-encrypted Secrets, Cluster, ObjectStore
    apps/translation/                # later
  infra/terraform/                   # Cloudflare (tunnel, Access apps, policies, DNS), OVH object storage
  .devcontainer/                     # Codespaces (section 13.9)
  docs/annotations/                  # this SPEC, schema, example
  docs/reader/                       # reader SPEC
  docs/translation/                  # translation DESIGN
  docs/exports/                      # exports DESIGN
  .github/workflows/                 # build images to GHCR, release, validate manifests
```

| What | Where |
|---|---|
| Books, `book.yml`, category files, hand-written cheat-sheet sources, GitHub Pages site | `jrcligny/ai-generated-books` |
| Reader **code** | This repository, `packages/reader` (**decision**). Until the move: `jrcligny/ai-generated-books` (`tools/reader`), published as a versioned npm package (below) |
| Anchoring library, platform helpers | This repository, `packages/anchoring` and `packages/platform` (to be added) |
| Specifications and designs | This repository, `docs/` |
| Annotation module (app, worker, CLI, SQL, MCP) | This repository, `modules/annotation` (to be added) |
| Translation module | This repository, `modules/translation` (later; translation DESIGN) |
| Export add-ons (PDF, cheat sheets) | This repository, `addons/` (exports DESIGN) |
| Helm charts, Flux manifests, Terraform | This repository, `deploy/` and `infra/terraform/` (to be added) |
| The k3s cluster and the OVH VPS | Provisioned once by hand or by the Terraform of this repository; nothing else in the cluster is assumed |

**Build and deploy.** GitHub Actions builds the image and pushes it to **GHCR**, tagged with the commit SHA (and a semver tag on release). Flux (`HelmRelease`, `Kustomization`) deploys what the repository says. **Flux image automation** (`ImageRepository`, `ImagePolicy`, `ImageUpdateAutomation`) updates the image tag in this repository: it uses a **write deploy key scoped to `jrcligny/book-studio`** (Contents: write on this repo only). Flux itself pulls with a separate read-only deploy key (the default of `flux bootstrap github`), on a polling `interval`; there is no Flux webhook receiver, because nothing is exposed (section 13.3). That Flux poll is how GitOps sees new commits to *this* repository; it is not a poll of the books repository.

**How the annotation module consumes the reader.** It does not vendor the reader as a git submodule (a moving branch, no useful version, painful CI). It depends on a **versioned npm package** (`packages/reader`, published from this repository once the code has moved; until then, the package published from the books repository) on GitHub Packages, from a release workflow (a tag such as `reader-v1.2.3`). The contract of that package — semver, the `render()` API, the source map format, and which loaders are exported — is defined in the reader SPEC §14. The module pins a version in its lockfile; the build workflow authenticates to GitHub Packages with the workflow's token. A breaking change of the reader is a new major of the package, adopted deliberately. After the move, the package is published from this repository, and the contract stays the same. The translation module and the export add-ons consume the same package, independently.

**Event schema and the specifications.** They live in this repository: the annotation module is the only writer and validator of *annotation* events, so `annotation-event.schema.json` must version with `modules/annotation`. The translation module will have its own schema, in its own tree. The reader specification stays in sync with the reader code in `packages/reader`. Category files stay in the books repository: they are book configuration, reviewed with the text. Pointers left in `ai-generated-books` (`docs/annotations/` on `docs/annotation-spec`, and `tools/reader/SPEC.md` on `feat/reader`) should refer here.

### 3.6 Annotations on translated files, without coupling

A translated chapter, once it exists in git, is just another Markdown file (for example `<book>/i18n/en/03-ch02.md`). The annotation module captures, stores and triages remarks on it with the same anchoring as on a French chapter (section 5). It does **not** import `modules/translation` and does not read translation tables or lock files.

- The target `source` is the file path in the books repository.
- An optional `lang` on the annotation (`fr` by default) may be denormalised from a path of the form `i18n/<lang>/…`, as a filter for the UI and for MCP. It is not a foreign key into the translation module.
- Category files next to that tree (`<book>/i18n/en/annotation-categories.yml`) are loaded by the existing category rules (section 6.1), if present.
- Re-anchoring after a default-branch commit that changes the English file is this module's usual worker, on that path. The translation module may, on the same commit, mark translation segments stale; that is a separate event stream.

Side-by-side display of the French source next to an English annotation, if wanted, belongs in the translation UI, which may call this module's API as a client (translation DESIGN §12.4).

## 4. Data model

### 4.1 Tables

These tables live in a Postgres schema named **`annotation`**. The translation module uses a separate schema, `translation`, and must not be referenced from here.

| Table | Content | Mutability |
|---|---|---|
| `repos` | Repository id, owner, name, default branch | Config |
| `events` | Every event (section 4.2) | **Append-only** |
| `annotations` | Projection: one row per annotation (section 4.4) | Maintained by the write path only |
| `repo_state` | `processed_sha`: last default-branch commit the service re-anchored to; `last_seen_tip` and `last_reconciled_at`, updated only by `advance_default` (section 10.4) | Updated under lock |
| `jobs` | Work queue (section 3.2) | Updated |
| `batches` | AI batches: id, annotations, state, principal, PR (section 11) | Updated |
| `merged_pull_requests` | Display metadata from a reconcile notification: PR number (`pr`), `pr_url`, `merge_sha`, `merged_by` (section 10.3). Not an annotation event. Never changes `status` | Upserted when a reconcile call carries it |

There is no `users`, `sessions`, `api_tokens` or `webhook_deliveries` table: authentication is Cloudflare Access, the mapping from an Access identity to an actor is configuration (section 14.3), and there is no webhook.

### 4.2 The events table

```sql
CREATE TABLE events (
  seq            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id       text   NOT NULL UNIQUE CHECK (event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  annotation_id  text   NOT NULL CHECK (annotation_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  repo_id        bigint NOT NULL REFERENCES repos(id),
  book           text   NOT NULL,
  payload        jsonb  NOT NULL,            -- the event, exactly as the JSON Schema defines it,
                                             -- without seq and recorded_at
  -- generated from the payload, so they can never disagree with it
  type           text GENERATED ALWAYS AS (payload->>'type') STORED,
  actor_kind     text GENERATED ALWAYS AS (payload->'actor'->>'kind') STORED,
  actor_id       text GENERATED ALWAYS AS (payload->'actor'->>'id') STORED,
  on_behalf_of   text GENERATED ALWAYS AS (payload->'on_behalf_of'->>'id') STORED,
  -- columns outside the contract (never exported)
  principal      text,                         -- validated Access identity that made the request:
                                               -- the user's email, or 'service-token:<client id>'; NULL for service events
  dedupe_key     text UNIQUE,                  -- idempotency key of events written by the service
  recorded_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (payload->>'event_id' = event_id),
  CHECK (payload->>'annotation_id' = annotation_id),
  CHECK (type IN ('created','commented','reanchored','status_changed','resolved','reopened','triaged','recategorized')),
  CHECK (coalesce(payload->>'resolved_in_sha','') <> 'pending')   -- 'pending' is not used; kept as a safety net
);
CREATE INDEX events_annotation_idx ON events (annotation_id, seq);
CREATE INDEX events_book_type_idx  ON events (repo_id, book, type, seq);

CREATE FUNCTION events_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION 'events is append-only'; END $$;
CREATE TRIGGER events_no_update BEFORE UPDATE OR DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION events_immutable();
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON events
  FOR EACH STATEMENT EXECUTE FUNCTION events_immutable();
REVOKE UPDATE, DELETE, TRUNCATE ON events FROM annot_app;
```

Rules:

1. **Append-only.** An error is fixed by appending an event, never by editing a row. This is enforced three ways: privileges of the application role, triggers, and the absence of any code path that updates `events`. The only deletion is a documented administrative redaction, which needs the table owner role, not the application role (section 17).
2. **The payload is the contract.** Every payload validates against [`annotation-event.schema.json`](annotation-event.schema.json) before insertion. `seq` and `recorded_at` are database columns and are added to the event only in exports. `principal` is an audit column: it holds an email address, so it is **not** exported and not exposed through MCP.
3. **No `pending` value.** Every `resolved_in_sha` in `events` is a real default-branch commit SHA (section 8.2). The schema does not accept the literal `pending`.
4. **Nobody writes rows directly.** Neither a human, the UI, an MCP client nor a worker: all writes go through the function of section 4.5.

### 4.3 Common envelope and event types

| Field | Type | Rule |
|---|---|---|
| `schema_version` | `"1.0"` | Schema version. An incompatible change bumps the major version. |
| `event_id` | ULID | Unique. Generated by the service. Not used for ordering. |
| `annotation_id` | ULID | Annotation concerned. For `created`, equal to `event_id`. |
| `type` | enum | `created`, `commented`, `reanchored`, `status_changed`, `resolved`, `reopened`, `triaged`, `recategorized` |
| `ts` | date-time | RFC 3339 in UTC (`Z`). When the decision or observation happened. Informational. |
| `actor` | object | `{kind: human\|ai\|service, id, model?}`. `model` is required when `kind = ai`. |
| `on_behalf_of` | object | `{kind: human, id}`. **Required when `actor.kind = ai`, forbidden otherwise** (section 14.3): the person accountable for an action performed by an AI. |
| `seq`, `recorded_at` | integer, date-time | Export only: position in the table and insertion time. They usually match `ts`; `recorded_at` can lag if a write is retried. |

| Type | Written by | Specific fields |
|---|---|---|
| `created` | Human or AI | `base_sha`, `scope`, `target` or `targets`, `category`, `action`, `severity`, `body`, and optionally `acceptance_criteria`, `suggested_text`, `style_rule`, `tags`, `supersedes` |
| `commented` | Human or AI | `body`, and optionally `reply_to` (event_id), `verdict`, `batch_id`, `commit_sha` (informational: a branch commit may disappear on squash merge), `proposed_resolved_in_sha` (a default-branch SHA the human may accept, section 11.6), `pr` (PR number) and `pr_url` (link to the related pull request). A link does not resolve the annotation (section 11.6) |
| `reanchored` | **Service**, or human (`method: manual`) | `base_sha`, `anchor_state` (`exact`, `drifted`, `orphaned`), `method`, `score`, `target` (except `orphaned`), `previous_base_sha`, `needs_triage`, `surrounding`, `triage_skip`, `target_index` (cross_chapter) |
| `status_changed` | Service (batch start), AI or human | `from`, `to` (`open`, `in_progress`), `reason`, `batch_id` |
| `resolved` | **Human** | `resolution_type`, `resolved_in_sha` (a default-branch SHA), `pr` (optional PR number), `pr_url` (optional link), `duplicate_of`, `note` |
| `reopened` | **Human** | `reason` |
| `triaged` | **Human** | `decision` (`keep`, `modify`, `resolve`); for `keep` and `modify`, `base_sha` and (for `keep`, always) `target`; for `modify`, any of `body`, `category`, `action`, `severity`, `acceptance_criteria`, `suggested_text`, `style_rule`, `tags`; for `resolve`, the same fields as `resolved` |
| `recategorized` | **Human** | `from` (current category), `to` (a live category of the book's list), optional `note`. Used outside triage. During triage, a category change still goes on `triaged` with `decision: modify` (section 9.7) |

`resolution_recorded` does not exist: the SHA is written once, when the resolution happens on the default branch (section 8.2).

The schema enforces who may write what: `triaged`, `resolved`, `reopened` and `recategorized` need `actor.kind = human`; `reanchored` needs `service` or `human`; `on_behalf_of` is required exactly when the actor is an `ai` (verdicts, comments, batch status changes, and, in v2, `created`), so a service token with no human identity in its JWT is still attributable (section 14.3).

### 4.4 Projections

`annotations` holds one row per annotation, updated **in the same transaction** as the event insert, by the write path only:

| Column | Source |
|---|---|
| `annotation_id`, `repo_id`, `book`, `scope`, `created_at`, `created_by` | `created` |
| `status`, `anchor_state`, `triage` | Section 7.1 |
| `target`, `targets`, `base_sha`, `source` (denormalized path, for filtering) | `created`, latest `reanchored` or `triaged` |
| `category`, `action`, `severity`, `body`, `acceptance_criteria`, `suggested_text`, `style_rule`, `tags` | `created`, then `triaged` with `modify` |
| `resolution` (jsonb: `resolution_type`, `resolved_in_sha`, `pr`, `resolved_by`, …) | `resolved`, or `triaged` with `resolve`; cleared by `reopened` |
| `last_seq` | `seq` of the last event applied |

It is a regular table, not a materialized view, because the write path locks the row (section 4.5) and callers expect to read their own writes. **Materialized views** are used for aggregates only: counts per book, chapter, category, severity and age; the recurrence report of section 12.1. They are refreshed `CONCURRENTLY` by a CronJob.

The projection is a cache. `annot rebuild-projection` replays every event in `seq` order into a scratch table with the function of section 7.3, and a test compares the result with `annotations`. A mismatch is a bug.

### 4.5 Write path: transactions instead of `merge=union`

Every event, from the API or from a worker, goes through one function. Concurrency is handled by row locks, not by merge rules:

```text
append_event(event, principal, dedupe_key?, expected_seq?):
  BEGIN
    if dedupe_key and a row with that key exists: return it            -- idempotent replay
    validate event against the JSON Schema
    authorize(principal, event.type)                                    -- section 14.5; for an ai actor, on_behalf_of is set from the principal (14.3)
    if event.type != created:
      row ← SELECT * FROM annotations WHERE annotation_id = … FOR UPDATE
      if expected_seq and row.last_seq != expected_seq: ROLLBACK, 409   -- optimistic check from the UI
      check transition(row, event)                                      -- sections 7.2 and 7.4
    INSERT INTO events …                                                -- seq assigned here
    apply(row, event) → UPDATE annotations …                            -- section 7.3
  COMMIT
```

The UI sends `expected_seq` (the `last_seq` it displayed), so a human never decides on a stale view: a concurrent re-anchoring or comment makes the request fail with `409` and the UI reloads the item.

A service event that has become invalid between its computation and its insertion (for example a `reanchored` on an annotation that was just resolved) is **skipped and logged**, not an error: the service re-evaluates on the next run.

### 4.6 Ordering

- `seq` is the total order of the table, assigned on insert.
- For one annotation, `seq` order is commit order, because the row lock serializes writers. That is the only ordering the lifecycle relies on.
- Across annotations, order does not matter for state.
- `event_id` (ULID) is an identifier. `ts` is informational. Neither defines order.
- A reader that polls `seq > last_seen` can miss a row whose transaction commits late. Exports therefore always read a full, consistent snapshot (a `REPEATABLE READ` transaction), never an incremental `seq` range (section 15.1).

### 4.7 Idempotency

Three layers, from outside in:

1. **Reconcile requests.** `POST /api/v1/reconcile` (the books-repository Action, or Reconcile now) compares the tip it just fetched with `repo_state.processed_sha`. Many calls with the same tip collapse into one `advance_default` (layer 2).
2. **Jobs.** Each job has a deterministic key (`advance_default:<repo>`). A second insert with a key already queued or running is a no-op.
3. **Events written by the service or by an MCP call** carry a `dedupe_key` (unique): `reanchor:<annotation_id>:<base_sha>:<target_index?>`, `batch:<batch_id>:<annotation_id>:start`, and for MCP writes the client's `request_id` when it sends one (`mcp:<principal>:<request_id>`). Re-running a job, or retrying a tool call after a timeout, never duplicates an event.

Default-branch work for a repository (`advance_default`) additionally runs under `pg_advisory_xact_lock(repo_id)`, so two workers never advance the same repository at the same time.

### 4.8 Export format

An export line is the stored `payload` plus `seq` and `recorded_at`, serialized canonically (the same bytes for the same event):

1. One line, one JSON object, terminated by `\n`.
2. UTF-8, no BOM, non-ASCII characters as-is (no `\u00e9` escapes).
3. Keys sorted lexicographically at every level, compact separators (`,` and `:` without spaces).
4. No blank line, no comment.
5. Lines in `seq` order. Every line validates against the schema.

This is a format for exchange and archive, not a storage rule: nothing in the service reads these files back except `annot import` (section 15.3).

## 5. Anchoring

### 5.1 Principle

An annotation is tied to a **text segment the way a diff hunk is**. The authoritative identity of a passage anchor is the segment itself plus the context before and after it. The location is resolved from that content, never from a stored position.

The representation follows the [W3C Web Annotation](https://www.w3.org/TR/annotation-model/#selectors) model (the one Hypothesis uses), with a stricter rule for the position:

- `TextQuoteSelector`: `exact` (the segment), `prefix` and `suffix` (the context). **This is the hunk. It is authoritative.**
- `TextPositionSelector`: `start`, `end` (exclusive). **Optional, a hint only.** Used to speed up a search or to break a remaining tie after content and `heading_path` have been tried. It is never enough to accept a match, it is not required to store or to re-anchor an event, and a stale position must be ignored. The field is optional in the schema so that a missing or dropped position cannot be mistaken for part of the identity of the anchor. The service fills it when it has it (at capture and after a successful re-anchoring).
- `heading_path`: enclosing headings, from `#` to the deepest, plain text without the hash signs. A secondary hint, used in disambiguation after the hunk and before the position.
- `base_sha`: default-branch commit at which `exact`, `prefix` and `suffix` (and the position, if present) are exact.

No line number is stored. A line added above shifts any positions; the hunk can still be found, and the service may update the optional position afterwards.

#### Context size

`prefix` and `suffix` are taken from the normalized source, immediately before and after `exact`, never from the rendered view:

| Parameter | Value | Rule |
|---|---|---|
| `CONTEXT_LINES` | 3 | Preferred context on each side, as **complete lines** (the default of a unified diff and of `git apply`) |
| `CONTEXT_MIN` | 32 code points | Floor when the adjacent lines are very short: extend further, still along line boundaries if possible |
| `CONTEXT_MAX` | 200 code points | Cap. Truncate at a line boundary if one falls in range, otherwise at a code point |

At the edges of the file the context may be shorter. At capture, if `exact + prefix + suffix` still occurs more than once in the file, the service lengthens the context up to `CONTEXT_MAX`; if it is still ambiguous, it refuses the annotation and the human extends the selection.

Three whole lines, rather than a fixed 32-code-point window, match the way a patch identifies a hunk in Markdown (short lines, lists, callouts) and give `git apply`-style fuzz a line to drop. The floor keeps a one-word line from leaving an empty side; the cap keeps events and the fuzzy scorer bounded.

### 5.2 Reference text and capture from the rendered view

All positions and quotes refer to the **raw Markdown source** (not to the rendered HTML), after normalization:

1. UTF-8 decoding
2. Line endings converted to `\n`
3. Unicode NFC normalization

This is `normalizeSource` in `tools/reader/src/text.ts`. Positions are counted in **Unicode code points** (Python string indices).

Annotations are captured in the reading view of `tools/reader` in app mode (reader SPEC §12), which renders the same HTML as the published site. The selection never produces an anchor on the HTML:

1. Each page ships a `page.json` with `{ book, chapter, source, title, headings, sourceMap }`, at `/<book>/<piece>/page.json` under the site base path, where `<piece>` is the piece id of `<book>/book.yml`: `preface`, `part-1`, `chapter-2`, `conclusion`, `appendix-a`, `glossary` (reader SPEC §2.4 and §3). For example, Chapter 2 of *Fondamentaux du Machine Learning* is `/ai-generated-books/fondamentaux-machine-learning/chapter-2/page.json`. Each leaf block of the HTML carries `data-sid`. The source map links each rendered character to a source character, in **UTF-16 code units** (`"unit": "utf16"`).
2. The DOM selection is converted with `rangeToBlockOffsets` (`client/anchor.js`, served as `/assets/anchor.js`) into block offsets, then with `renderedRangeToSource` (`src/sourcemap.ts`, served as `/assets/sourcemap.js`) into a source range.
3. `renderedRangeToSource` returns both units: `start` and `end` in UTF-16, `startCp` and `endCp` in code points, and `exact` read from the source. The event stores the hunk: **`exact`, `prefix` and `suffix`**, read from the normalized source, never from the DOM. It **may** also store `startCp` and `endCp` as the optional position hint.
4. To highlight an existing annotation, the app first finds the hunk in the source at `ref` (section 9.3). If a position hint is present it may be used to go straight to a candidate, then the hunk is still verified. The confirmed code-point range is converted back to UTF-16 and passed to `sourceRangeToRendered`. A highlight must never be painted from the stored position alone.

The conversion is mandatory even though the books contain no character outside the Basic Multilingual Plane today, where both units coincide. A quote that crosses emphasis contains the Markdown marks (`*term*`), like the source. Mermaid diagrams are annotated on their source (`pre.mermaid-src`), not in the SVG.

The `heading_path` ignores `#` lines inside fenced code blocks (```` ``` ````), including Mermaid blocks.

### 5.3 Quote length

- `exact` has at least 12 code points, or else non-empty `prefix` and `suffix`. The service extends a single-word selection automatically.
- `exact` has at most 2,000 code points. Beyond that, the remark targets a section: `scope = section`.

### 5.4 Scopes

| `scope` | Target | Use |
|---|---|---|
| `passage` | `target`: `kind: passage`, `source`, `selector` | A sentence, a paragraph, a block |
| `section` | `target`: `kind: section`, `source`, `heading_path` | "This section lacks an example" |
| `chapter` | `target`: `kind: chapter`, `source` | "The chapter rushes to the closed form" |
| `book` | `target`: `kind: book`, `book` | "The book never explains why scikit-learn" |
| `cross_chapter` | `targets`: list of at least two passage, section or chapter targets | "The concept is used in Ch. 3, defined in Ch. 5" |

All scopes live in the same events table: a `book` or `cross_chapter` annotation needs no special file (the former `_book.jsonl`). Its `book` column, and for the other scopes the `source` of its target, drive filtering.

A depth remark must not be forced onto an arbitrary passage: choose the narrowest scope that stays honest.

**Annotatable files.** Only **chapter files** — a piece listed in `<book>/book.yml` at `base_sha` (the `file` field: preface, numbered chapters, appendices, the generated glossary page), or the same file under `<book>/i18n/<lang>/` — may be a `source` on a target. `PLAN.md`, `STYLE.md`, `README.md` and other configuration or planning files are not annotatable. The JSON Schema rejects those reserved names and allows the `i18n/<lang>/` prefix; the service also checks the path against `book.yml` and refuses any other `.md` file (`422`). Book-scoped annotations have no `source` (they target the book id).

**`book` and `cross_chapter` rewrites are always split by a human.** The AI may propose a plan in the thread (`commented`); it does not rewrite those scopes automatically, in the MVP or later (section 11.1).

### 5.5 Source text and rendering in the service

The service never trusts a client for text. It reads Markdown from git and renders it with the shared reader.

- **Mirror.** A bare clone (`git clone --mirror`) on `emptyDir`, refreshed by `git fetch` during reconcile (section 10.3) with the read-only deploy key (section 10.1). A mirror, not the contents API, because the algorithms need `git diff -M50%` (renames, section 9.6), ancestor checks and many files per SHA, without API rate limits.
- **Immutable reads.** Every read is `(repo, sha, path)` and is therefore cacheable by blob SHA. Rendering is cached by `(blob SHA, reader version)`.
- **History is kept.** The mirror never prunes (`gc.pruneExpire=never`), so the text at any `base_sha` stays readable even after a force-push. If an object is missing, the pod runs `git fetch origin <sha>`; if GitHub no longer has it, the annotation keeps its last known anchor and the event is reported as unreadable.
- **Rendering.** `page.json` and the article HTML come from `render(normalizeSource(text), options)` of the published reader package (reader SPEC §14), at `ref`. `ref` is a default-branch commit SHA; the default is the processed tip. The loaders of the reader package currently read a directory: the service exports the tree at `ref` to a cache directory with `git archive <sha> | tar -x` and calls them unchanged (section 16.3 and reader SPEC §14 list the cleaner alternative).
- **`base_sha` is mandatory.** Every `created`, `reanchored` and `triaged` (keep or modify) event carries the default-branch SHA at which its `exact`, `prefix` and `suffix` (and the optional position, if present) are exact. The service rejects a SHA that is not on the default branch's history. Book configuration (`book.yml`, `books.yml`, category files) is read at the same SHA.

## 6. Taxonomy

### 6.1 Categories: a closed list per book

Each book has its own closed list of categories, built from a shared base. The list lives in configuration files, not in the JSON Schema: adding a category is **not** a schema change. The schema only checks the shape of a category id (`^[a-z][a-z0-9_]*$`). The service checks that the id belongs to the book's resolved list when it writes the event (section 4.5).

#### Base list

`annotations/categories.base.yml`:

```yaml
categories:
  - id: clarify
    label: Clarify
    label_fr: À éclaircir
    color: "#2563eb"
    default_action: rewrite
    description: The target reader does not understand; opaque metaphor, logical leap
```

| Field | Required | Rule |
|---|---|---|
| `id` | Yes | `^[a-z][a-z0-9_]*$`, English, stable. Stored in events. |
| `label` | Yes | English label shown in the UI |
| `label_fr` | No | French label, for prompts and French-speaking reviewers |
| `color` | Yes | Hex color used to highlight the passage |
| `default_action` | Yes | One of the actions of section 6.2, preselected in the capture form |
| `description` | No | When to use the category, in English. Shown as help in the UI and passed to the AI. |
| `deprecated` | No | `true`: kept for existing events, refused for new annotations |

Base categories:

| `id` | `label` | `label_fr` | When | Removable |
|---|---|---|---|---|
| `style` | Style | Style | Voice, register, typography, agreement, a `STYLE.md` rule | Yes |
| `clarify` | Clarify | À éclaircir | The target reader does not understand; opaque metaphor, logical leap | Yes |
| `deepen` | Deepen | Approfondir | Correct but too short; the "why" or a limit is missing | Yes |
| `cut` | Cut | Couper | Redundant, off topic, filler | Yes |
| `fact_check` | Fact check | Vérifier un fait | Doubtful number, quote, code output or reference | **No** |
| `consistency` | Inconsistency | Incohérence | Contradicts another passage, another chapter or the glossary | Yes |
| `structure` | Structure | Structure | Order of ideas, sectioning, placement of a callout | **No** |
| `example` | Missing example | Manque d'exemple | Abstract notion without an example, figure or exercise | **No** |
| `terminology` | Terminology | Terminologie | Poorly chosen term, undefined, missing from the glossary | Yes |

`structure`, `fact_check` and `example` cannot be removed: the scope guard (section 11.7) relies on them to allow edits to headings, code blocks and Mermaid diagrams. A book may relabel them with `override`, not remove them.

#### Per-book file

`<book>/annotation-categories.yml` (optional; without it, the book uses the base list as-is):

```yaml
extends: base            # or none
add:
  - id: math
    label: Formula or calculation
    label_fr: Formule ou calcul
    color: "#4f46e5"
    default_action: verify
    description: Wrong or badly written formula, hand calculation that does not add up, unit
remove: [cut]
override:
  style: { label: O'Reilly style }
```

Resolution, as implemented by `resolveCategories` in `tools/reader/src/categories.ts`:

1. Start from the base list, or from an empty list if `extends: none`.
2. Apply `remove`. Removing an unknown id is an error.
3. Apply `override` (any field except `id`). Overriding an unknown or removed id is an error.
4. Append `add`. Adding an existing id is an error. Each added category needs `id`, `label`, `color` and `default_action`.
5. The resolved list must contain `structure`, `fact_check` and `example`. With `extends: none`, the book must add them back.

The site publishes each resolved list at `/<book>/categories.json` (for example `/ai-generated-books/construire-coding-agent/categories.json`), `deprecated` flag included, and the annotation app serves it at a given `ref`. The capture form reads it; the form does not exist yet (section 16.3).

#### Where the category files live

The base list and the per-book files **stay in the repository**, next to the book they configure. They are book configuration, not annotation data: they are reviewed in pull requests, versioned with the text, and a change to the taxonomy lands with the change to the book that motivates it. Keeping them in the database would make taxonomy changes unreviewed and split a book's configuration between two places. The service reads them at the processed default-branch SHA (or at the pull request's merge tree), caches the resolved list per SHA, and never writes them. `GET /<book>/categories.json?ref=…` serves the resolved list.

#### Retiring a category

Events cannot be rewritten, so a category used by any event cannot simply disappear:

- Removing (or not re-adding after `extends: none`) a category that any event of the book still uses is an error. After a default-branch push that edits the category files, the service reports it in the app, with the number of events per category, computed from the events table. It does not block the merge (already landed).
- To stop using a category, set `deprecated: true` (through `override` for a base category). Existing events stay valid. The API rejects a `created` event with a deprecated category (`422`), and the capture form hides deprecated categories. This replaces the former CI comparison against a base ref.
- The static checks that need no database (valid file, protected categories present) stay in `npm run check` of `tools/reader`, which keeps the files valid in any pull request.

The per-book additions `workshop`, `listing` and `math` that currently sit on `feat/reader` are **rejected**. They are not part of any book's list. When the reader code moves to `packages/reader`, those entries must be removed from the example category files in that tree. This documentation pass does not modify `ai-generated-books`.

### 6.2 Expected actions

| `action` | What the AI does |
|---|---|
| `rewrite` | Rephrase the passage |
| `replace` | Apply `suggested_text` (required), possibly adjusted |
| `expand` | Add content at the same place |
| `condense` | Say the same thing in fewer words |
| `remove` | Remove the passage and reconnect the text |
| `add_example` | Add an example, figure or exercise at this place |
| `move` | Move the content (section scope or wider) |
| `verify` | Check, fix if needed, and explain |
| `decide` | No rewrite: a question for the author; the AI answers in the thread |

The category says **what is wrong**. The action says **what is expected**. They are kept separate so the prompt is deterministic. The action list is closed and part of the schema.

### 6.3 Severity

| `severity` | Meaning | Effect |
|---|---|---|
| `blocker` | Wrong or misleading | Must be resolved before publication |
| `major` | Clearly hinders understanding | Handled in the next batch |
| `minor` | Improves reading | Handled when a batch touches the area |
| `nit` | Detail | Grouped, never a batch on its own |

### 6.4 Optional fields

- `acceptance_criteria`: criterion the judge can check ("a reader with no linear algebra background understands why the inverse appears")
- `suggested_text`: proposed text, required with `action = replace`
- `style_rule`: the `STYLE.md` rule concerned, as `<book>/STYLE.md#<anchor>`, where the anchor is the GitHub slug of the heading (e.g. `fondamentaux-machine-learning/STYLE.md#listes`; the slug follows the French heading)
- `tags`: free kebab-case tags for sorting
- `supersedes`: annotation replaced by this one (re-creation after orphaning, section 9.6)

### 6.5 Provenance

Every event carries its `actor`. In **v2**, an annotation may be created by an AI reviewer through MCP (`create_annotation`): `actor.kind` is `ai`, `model` is set, and `on_behalf_of` names the accountable human. It follows the same lifecycle, but only a human resolves, triages, reopens or recategorises it. The MVP tool set does not include `create_annotation` (section 11.8). Every event written by an AI carries `on_behalf_of` (section 14.3). The thread mixes humans and AI; `reply_to` answers a specific comment.

## 7. Lifecycle and projection

### 7.1 Three state dimensions

| Dimension | Values | Written by |
|---|---|---|
| `status` | `open`, `in_progress`, `resolved` | `created` (→ open), `status_changed`, `resolved`, `triaged` (resolve), `reopened` (→ open) |
| `anchor_state` | `exact`, `drifted`, `orphaned` | `created` (→ exact), `reanchored`, `triaged` (keep or modify → exact) |
| `triage` | `none`, `needed` | `created` (→ none), `reanchored` (`needs_triage` true → needed, false → none), `triaged` (→ none), `resolved` (→ none) |

Keeping `status` and `anchor_state` separate avoids losing "in progress" when an anchor drifts, and the reverse. `triage` is a third dimension so a passage change can demand a human decision without closing the remark or inventing a fourth `status`.

### 7.2 Allowed transitions

| From | Event | To |
|---|---|---|
| `open` | `status_changed` | `in_progress` |
| `in_progress` | `status_changed` | `open` |
| `open` or `in_progress` | `resolved` | `resolved` |
| `open` or `in_progress` | `triaged` with `decision: resolve` | `resolved` |
| `resolved` | `reopened` | `open` |
| `open` or `in_progress` | `recategorized` | status unchanged; `category` becomes `to` |

Triage dimension:

| From | Event | To |
|---|---|---|
| `none` | `reanchored` with `needs_triage: true` | `needed` |
| `needed` or `none` | `reanchored` with `needs_triage: false` | `none` |
| `needed` | `triaged` with `decision: keep` or `modify` | `none` (status unchanged; `anchor_state` becomes `exact`) |
| `needed` | `triaged` with `decision: resolve`, or `resolved` | `none`, and `status` becomes `resolved` |

These transitions are **checked when the event is written** (section 4.5): an invalid event is refused (`409` or `422`), not stored and ignored later.

- `resolved`, `reopened`, `triaged` and `recategorized` are only accepted from a `human` actor. An AI comments and proposes a verdict; it does not close, reopen, triage or recategorise. The schema enforces it.
- `reopened` is only accepted on a `resolved` annotation, and sets `triage` to `none`.
- `status_changed` is only accepted if `from` equals the current status. It is rejected while `triage` is `needed` (the human must triage first).
- A service `reanchored` on a `resolved` annotation is skipped (section 4.5): resolved annotations are not re-anchored.
- A `triaged` event is only accepted when `triage` is `needed`. Confirming a drifted anchor that did not request triage (section 9.8) uses `reanchored` with `method: manual`.
- A `recategorized` event is accepted on an `open` or `in_progress` annotation when `triage` is `none`. `from` must equal the current category; `to` must be a different, non-deprecated id of the book's list at `base_sha`. While `triage` is `needed`, a category change uses `triaged` with `decision: modify`.

### 7.3 Projection

One pure function applies an event to an annotation's state. The write path calls it inside the transaction, and `annot rebuild-projection` calls it on a replay of the whole table:

```text
apply(state, e):
  created      : state ← new state(open, exact, none, target, base_sha, category, action, …)
  commented    : state.thread.append(e)
  reanchored   : state.target, state.base_sha, state.anchor_state ← e
                 state.triage ← needed if e.needs_triage else none
  status_changed : state.status ← e.to                       # e.from == state.status and state.triage == none, checked on write
  resolved     : state.status ← resolved ; state.triage ← none ; state.resolution ← e
  triaged      : if e.decision in {keep, modify}:
                   state.triage ← none ; state.anchor_state ← exact
                   if e.target: state.target, state.base_sha ← e
                   if e.decision == modify: apply any of body, category, action, severity, …
                 if e.decision == resolve:
                   state.status ← resolved ; state.triage ← none ; state.resolution ← e
  recategorized: state.category ← e.to
  reopened     : state.status ← open ; state.triage ← none ; state.resolution ← null
  state.last_seq ← e.seq
```

`resolved_by` is not a stored field: it is the `actor` of the `resolved` event, or of the `triaged` event with `decision: resolve`.

### 7.4 Concurrency

There are no branches of history to merge: Postgres serializes writers per annotation.

- **Two humans, one annotation.** The second request fails with `409` if its `expected_seq` is stale (section 4.5). Without `expected_seq` (API clients), the transition check decides: a second `resolved` on a resolved annotation is refused.
- **Re-anchoring and a human edit at the same time.** The row lock orders them. A human triage that loses the race gets `409` and reloads, now seeing the new anchor.
- **`resolved` and `commented`.** Compatible: the comment joins the thread of a resolved annotation.
- **Pull requests** are out of the write path in this version (section 10.2): they cannot make the table diverge.

## 8. Resolution and commit SHA

### 8.1 The problem

We want a resolution to record the commit that fixes the text. A commit's SHA is only known once the commit exists, and this repository **squash-merges** its pull requests: branch commit SHAs disappear on merge and must not be stored.

### 8.2 Chosen approach: resolve on the default branch, with a real SHA

There is no placeholder and no post-merge rewrite of events. **Merging the pull request never resolves an annotation** (decision D21). A human resolves in book-studio **after** the rewrite is on the default branch, and `resolved_in_sha` is always a real default-branch commit. The triage queue and the verdicts-to-validate view are where that validation happens (section 11.6).

1. The fix is made on a branch and merged (or committed) to the default branch. For an AI batch, the batch commit — and, when the pull request is squash-merged, the **squash commit message** — carries the trailers `Annotation-Batch` and `Annotation-Ids` (section 11.4). Those trailers must be copied into the squash message, or they are lost.
2. The next reconcile (the Action after the merge, or Reconcile now; section 10.3) runs `advance_default`: open annotations are re-anchored at the new tip and the triage queue is filled (section 9).
3. The human reviews the queue and the diff, then resolves (`resolved`, or `triaged` with `decision: resolve`). The service sets `resolved_in_sha` to a default-branch SHA:
   - if an AI verdict on the annotation carries a `proposed_resolved_in_sha` that is an ancestor of the tip, that SHA is the default proposal (section 11.6);
   - otherwise, if a default-branch commit whose message lists the annotation in `Annotation-Ids` is an ancestor of the tip, that SHA is the default proposal;
   - otherwise the human picks the rewrite commit (the processed tip, or any ancestor the service has in the mirror).
4. The service checks in the mirror that the SHA is on the default branch's history, then appends the event. There is no `pending` value and no `resolution_recorded` event.

A `pr` field (the pull-request number) and an optional `pr_url` remain pointers to the pull request that carried the fix. They are never a substitute for the SHA, and they do not close the annotation. The discussion of the remark stays in the annotation's thread in book-studio; the link is how that thread points at the related pull request. Pull-request review comments are not copied into the thread.

### 8.3 When there is no batch trailer

If the fix was made by hand, or the trailers were dropped in a squash, the human supplies the SHA in the resolution form (default: the processed default-branch tip). The service still checks that it is an ancestor of the default branch.

### 8.4 Resolution types

| `resolution_type` | Meaning | `resolved_in_sha` points to |
|---|---|---|
| `fixed` | Fixed | The commit that contains the fix |
| `wontfix` | Declined, `note` required | The commit whose text was examined |
| `obsolete` | The passage is gone or the remark no longer applies | The commit where this was observed |
| `duplicate` | Duplicate, `duplicate_of` required | The current commit |

A `wontfix` annotation stays in the dataset (section 12): it is a useful negative signal.

## 9. Re-anchoring algorithm

### 9.1 When

The rules run at each advance of the default-branch tip (`advance_default`, section 10.4) and on demand through Reconcile now. In this section, **HEAD means the new default-branch tip**. (A dry-run on a pull request head is not planned, section 10.7.)

They apply to each `open` or `in_progress` annotation with a target in a source modified between its `base_sha` and HEAD. `resolved` annotations are not re-anchored.

### 9.2 Thresholds

| Parameter | Initial value | Role |
|---|---|---|
| `CONTEXT_LINES`, `CONTEXT_MIN`, `CONTEXT_MAX` | 3 lines, 32 and 200 code points | Hunk context (section 5.1) |
| `FUZZY_ACCEPT` | 0.75 | Minimum score for `drifted`; below it, `orphaned` |
| `AMBIGUITY_DELTA` | 0.05 | If the two best fuzzy scores differ by less than this, the match is ambiguous |
| `SEARCH_WINDOW` | 2,000 code points | Optional first-pass window around a *hinted* position; a miss falls back to the whole file |
| `RENAME_SIMILARITY` | 50% | Git rename detection threshold (`-M50%`) |
| `W_QUOTE`, `W_CONTEXT` | 0.7 and 0.3 | Weights of quote and context in the fuzzy score |

These values are **starting points**. They are service configuration (Helm values, section 13.2) and will be calibrated on the first annotated chapters. Each `reanchored` event records its `score`, so a change of thresholds applies from the next evaluation and never rewrites history.

### 9.3 Passage: a fuzzy hunk apply

Inputs: the hunk (`exact`, `prefix`, `suffix`), the optional position hint (`start`, `end`), `heading_path`, `base_sha`; `old` = normalized source at `base_sha`; `new` = normalized source at HEAD.

The algorithm is a **fuzzy hunk apply**, in the spirit of `git apply` / `patch` fuzz, implemented with string search and diff-match-patch. **Content decides.** A stored position, if any, may only narrow a first search or break a remaining tie; a match is never accepted because `new[start':end'] == exact` at a mapped index alone.

1. **File.** Resolve the path at HEAD (section 9.6). If the file is deleted: `orphaned`, `method: deleted`. Stop.
2. **Shortcut.** If `old == new`: nothing to do. Stop.
3. **Search hint (optional).** If a position is present, map `start` and `end` through the character-level diff `old → new` (diff-match-patch `diff_main`, `diff_cleanupSemantic`, `diff_xIndex`) to `start'` and `end'`. This is only a hint for later steps. If the position is absent, there is no hint and searches run on the whole file.
4. **Exact hunk (fuzz 0).** List every occurrence of `exact` in `new` whose immediately surrounding text equals `prefix` and `suffix` (shorter at the edges of the file).
   - Exactly one: `exact`, `method: exact`. Update the optional position, `heading_path`, `base_sha = HEAD`. Stop.
   - Several: disambiguate (section 9.4). Stop if that yields a unique match (`method: disambiguated`). If it does not: `drifted`, `method: ambiguous`, `needs_triage: true`, proposed target = the best candidate if there is one. Stop.
   - None: continue.
5. **Fuzz 1…`CONTEXT_LINES`.** Repeat step 4 after dropping the outermost line of context on each side, then the next, like `git apply` fuzz. A unique remaining match is `exact`, `method: exact` (the stored `prefix`/`suffix` are refreshed from `new` at the match). Several matches go to section 9.4, including the ambiguous outcome. None: continue.
6. **Whitespace.** Redo steps 4–5 on versions where every run of whitespace (spaces, line breaks, leading `> ` of Markdown quotes) is collapsed to one space, keeping a position map. Rewrapping a paragraph does not change its meaning: a unique match is `exact`, `method: whitespace`, with `exact`, `prefix` and `suffix` updated to the new raw text. Ambiguous: same as step 4. None: continue.
7. **Fuzzy hunk.** Search first in `new[start' − SEARCH_WINDOW : end' + SEARCH_WINDOW]` if a hint exists, **then in the whole file** if that window has no candidate above `FUZZY_ACCEPT`:
   - Find candidate starts with `match_main` on the first 32 code points of `exact` (the `Match_MaxBits` limit of diff-match-patch), and candidate ends on the last 32. If a hint exists, add the pair `(start', end')` as a candidate, still scored as content, not accepted on position.
   - For each candidate `[s, e)` whose length is between 0.5 and 2 times `len(exact)`:
     `score = W_QUOTE × sim(exact, new[s:e]) + W_CONTEXT × mean(sim(prefix, before), sim(suffix, after))`
     with `sim(a, b) = 1 − levenshtein(a, b) / max(len(a), len(b))`.
   - Let `best` and `second` be the two highest scores (if there is only one candidate, `second` is 0).
   - `best ≥ FUZZY_ACCEPT` and `best − second ≥ AMBIGUITY_DELTA`: `drifted`, `method: fuzzy`, `score`, target = best candidate.
   - `best ≥ FUZZY_ACCEPT` but the two best are within `AMBIGUITY_DELTA`: `drifted`, `method: ambiguous`, `needs_triage: true`, proposed target = best. Stop.
8. **Otherwise**: `orphaned`, no target, `needs_triage: true`.

Re-anchoring never turns `drifted` into `exact` by itself, whatever the score. Whether a result requests human triage depends on the scope (section 9.7): a rewritten, ambiguous or orphaned passage does; a section, chapter or book does only when its identity changes, not when its body is edited. The human's `triaged` event is what promotes a drifted anchor to `exact` or closes the annotation. The only time a human confirms a drift with `reanchored` (`method: manual`) rather than `triaged` is when triage was not requested (section 9.8).

### 9.4 Ambiguous matches

When several candidates remain (exact hunk, reduced fuzz, whitespace or fuzzy):

1. Prefer those whose `prefix` and `suffix` match exactly (already required at fuzz 0; at later steps, those with the higher context similarity).
2. If several remain, prefer those whose `heading_path` equals the stored path, then those with the closest heading similarity.
3. Only then, if a position hint exists, prefer the candidate closest to `start'`.
4. If the two best are still tied — same context, same heading, and either no position hint or the same distance — the match is **ambiguous**: `drifted`, `method: ambiguous`, `needs_triage: true`. The event may carry the best candidate as a proposal; the human must choose.

At creation, the service refuses an ambiguous hunk: if `exact + prefix + suffix` occurs several times in the file, it lengthens the context up to `CONTEXT_MAX`, then rejects the annotation so the human can extend the selection. A stored position is not used to force a unique creation.

### 9.5 Section, chapter, book

- **`section`**: look for the last heading of `heading_path` at HEAD under the same parent headings. Found unchanged: `exact`. Found with a close heading (`sim ≥ FUZZY_ACCEPT`, same level, same parent): `drifted`. Otherwise: `orphaned`. An ordinary edit of the section body does not change this result and does not request triage (section 9.7).
- **`chapter`**: `exact` as long as the file exists (after a possible rename). An ordinary edit of the chapter body does not request triage; a rename, a deletion or an H1 change does (section 9.7).
- **`book`**: `exact` as long as the book folder exists. An ordinary edit, and a chapter rename or H1 change inside the book, do not request triage; a rename or deletion of the book, or a change of the book title, does (section 9.7).
- **`cross_chapter`**: each target is re-anchored on its own, and the event carries `target_index`. The overall `anchor_state` is the worst of the targets' states. `needs_triage` is true if any target needs it, using that target's own rule (section 9.7).

### 9.6 Rename and deletion

- **Rename.** `git diff --name-status -M50% <base_sha> HEAD -- <source>` in the mirror (the equivalent of `git log --follow` over a range). The `aliases` of a piece in `<book>/book.yml` (former file names, reader SPEC §3) provide a second hint. The first re-anchoring after a rename carries `method: rename` and the new `source`, then algorithm 9.3 applies to the content. Nothing else needs renaming: annotations are keyed by `annotation_id` and the source path is data in the event (the previous design renamed a journal file with `git mv`).
- **Deletion.** All open annotations of the source become `orphaned` (`method: deleted`) and need triage. They stay in the database until they are resolved (`obsolete`) or re-created elsewhere with `supersedes`.
- **Merging or splitting chapters.** No special handling: annotations whose text moved to another file become `orphaned` and are re-created with `supersedes`. The app offers the re-creation when it finds the exact quote in another file of the same book.

### 9.7 Human triage when a passage changes

An annotation stays tied to a specific passage. If that passage is rewritten and the annotation is not resolved, a human must choose whether to keep it, modify it or mark it resolved. The choice is never inferred from a re-anchoring score, even a perfect one.

#### When triage is requested

After sections 9.3–9.6 have produced an `anchor_state` and a proposed `target` (if any), decide whether the **identity** of the target has changed, and optionally record whether its body has changed.

The **zone** is still computed, for the report and for the `surrounding` field, after the whitespace normalization of step 6 in section 9.3 (runs of spaces, line breaks and leading `> ` collapsed):

- `passage`: the Markdown block or blocks (paragraph, list item, callout, code block) that contain the quote
- `section`: from the heading to the next heading of the same or a higher level
- `chapter`: the whole file
- `book`: every Markdown source of the book
- `cross_chapter`: the union of the targets' zones, each computed with that target's kind

`surrounding` is `changed` if the zone text outside the `exact` quote (for a passage) or the whole zone body (for a wider scope) differs; otherwise it is `unchanged`. A rewrap or typographic spacing change alone counts as `unchanged`. For section, chapter and book scopes, a `changed` body is recorded but does **not** by itself request triage.

For an `open` or `in_progress` annotation, the `reanchored` event sets `needs_triage: true` according to the scope, unless the exception of section 9.8 applies:

| Scope | Triage is requested when | Triage is not requested when |
|---|---|---|
| `passage` | `anchor_state` is `drifted` or `orphaned` (including `method: ambiguous`), or the enclosing block or blocks changed (`surrounding: changed`) | The hunk matches exactly (`method: exact` or `whitespace` or `disambiguated`) and the enclosing block or blocks are unchanged, including a rewrap |
| `section` | The section is removed (`orphaned`); its heading text changes (`drifted`, or a new exact heading that is not identical); it moves (the parent entries of `heading_path` change); or its source file is renamed or deleted | Ordinary edits of the section body, including adding or rewriting paragraphs, while the heading path and the file stay the same |
| `chapter` | The source file is renamed (`method: rename`) or deleted (`orphaned`); or the chapter title changes — the H1 in the Markdown, or the `title` of that piece in `<book>/book.yml` | Ordinary edits of the chapter body, while the file path and the title stay the same |
| `book` | The book folder is renamed or deleted, or the book title (`title` in `<book>/book.yml`) changes | Ordinary edits of any chapter; a chapter file being renamed, deleted or retitled inside the book. A book-scoped remark is not tied to one file, so those chapter-level identity changes do not ask the question |
| `cross_chapter` | Any of its targets would request triage under the rule of that target's kind (`passage`, `section` or `chapter` above) | Every target, taken on its own, would not |

A `drifted` (including an ambiguous match), `orphaned` passage, section or chapter therefore always requests triage: those states already mean the hunk, the heading or the file is no longer intact, or that several places could be the passage. An `exact` chapter whose H1 changed is the one case where `anchor_state` stays `exact` and triage is still requested, because a chapter target has no quote to drift.

Otherwise `needs_triage` is `false`. An `exact` re-match that does not meet the table only updates offsets, prefix, suffix and `heading_path`; no question is asked.

The projection then has `triage: needed`. Nothing else changes automatically: the status stays `open` or `in_progress`, and a `drifted` anchor stays `drifted` until a human decides.

#### The three choices

Only a `human` actor may append a `triaged` event, and only while `triage` is `needed`. The three decisions are:

| `decision` | Effect | Fields |
|---|---|---|
| `keep` | The remark still applies to the new passage. The human confirms the proposed selector or adjusts it. `status` is unchanged. `anchor_state` becomes `exact`. `triage` becomes `none`. | `base_sha`, `target` (required) |
| `modify` | Same re-anchoring as `keep` (if a `target` is given; required when the current `anchor_state` is not already `exact`), and in the same event the human may change `body`, `category`, `action`, `severity`, `acceptance_criteria`, `suggested_text`, `style_rule` or `tags`. `status` is unchanged. `anchor_state` becomes `exact`. | `base_sha`, plus `target` and/or at least one of those fields |
| `resolve` | The remark is closed. `status` becomes `resolved`, `triage` becomes `none`. `resolved_in_sha` is the default-branch commit that rewrote the passage (section 8.2). | The same fields as a `resolved` event (`resolution_type`, `resolved_in_sha`, …) |

A plain `resolved` event while `triage` is `needed` is also accepted: it has the same effect as `triaged` with `decision: resolve`. Prefer `triaged` so the history records that the decision answered a triage question.

#### UX: the triage queue in the app (required, not built)

The question is asked in the **triage queue** of the annotation app, the reader in app mode (reader SPEC §12). The queue is not built yet; the following is a requirement for it.

This version has a **single context**: the default branch (`/triage`). A decision is appended to the events table at once (section 8.2). A pull request queue (`/triage?pr=N`) is a future option (section 10.7).

Requirements:

- A badge or item in the reader chrome shows how many annotations of the current book (and, on a chapter page, of that chapter) await triage.
- Opening the queue lists them, most recently re-anchored first. Each row shows the category, severity, a short excerpt of `body`, the `anchor_state`, the `method` (including `ambiguous`), and, when there is a proposed target, a score.
- Opening one item shows, side by side or as a diff: the original hunk (`exact`, `prefix`, `suffix`) at `previous_base_sha`; the proposed passage at `ref` (highlighted in the reading view through `sourceRangeToRendered`, after the hunk has been verified, never from a stored position alone); and a diff of the zone. For `orphaned`, there is no proposed highlight, and the human may select a new passage in the page or choose `resolve`. For `ambiguous`, the app lists the competing candidates and lets the human pick one or select in the page.
- Three explicit actions, not dismissable by closing the panel: **Keep**, **Modify**, **Resolve**. Keep confirms the proposal or lets the human adjust the selection in the page before confirming. Modify opens the fields (category from `/<book>/categories.json`, action, severity, body, …) and the same selector. Resolve opens the resolution form (`fixed`, `wontfix`, `obsolete`, `duplicate`); the SHA is a real default-branch commit, proposed from `Annotation-Ids` when possible (section 8).
- Each action sends the item's `last_seq` as `expected_seq` (section 4.5), so a stale view cannot be decided on, and removes the item from the queue.

#### CLI fallback

Some reviews happen only in a terminal, and the queue does not exist until the UI is built, so a CLI client of the API is required:

```text
annot triage                 # list annotations with triage = needed on the default branch
                             # (id, file, category, anchor_state, method, score, old/new excerpts)
annot triage <id>            # show the zone diff and the proposed target (and candidates, if ambiguous)
annot triage <id> --keep     # confirm the proposed target (or --target-json <file>)
annot triage <id> --modify [--body …] [--category …] [--severity …] [--target-json <file>]
annot triage <id> --resolve --type fixed|wontfix|obsolete|duplicate [--sha <sha>] [--note …] [--duplicate-of <id>]
                             # --sha defaults to the processed tip, or to a commit listed in Annotation-Ids
```

`annot triage` with no argument and no sub-flags is an interactive prompt of the three choices for each pending item, one after another. The commands fail if `<id>` is not awaiting triage.

### 9.8 Exception: no triage for the annotation an AI batch just addressed

> **Warning — exception, easy to remove**
>
> This exception is a deliberate trade-off and may be dropped. To remove it: delete this section, ignore the `triage_skip` field, and treat every `reanchored` event that would have set `needs_triage: true` as requesting triage, including annotations listed in an `Annotation-Ids` trailer. The rest of section 9.7 and the check-run rule stay unchanged.

When the rewrite is the AI edit that addresses **that very annotation**, the writer already recorded a per-annotation `verdict` in a `commented` event (section 11.4), and the human already has a review step for the batch (section 11.6). Asking the same human, on the same change, whether to keep, modify or resolve that annotation would duplicate that review.

The exception applies only if **every** default-branch commit between the annotation's `base_sha` and HEAD that touches the annotation's zone carries the trailers `Annotation-Batch` and `Annotation-Ids`, the annotation's id is in `Annotation-Ids`, **and** `Annotation-Batch` names a batch registered in the service's `batches` table that contains the annotation (a trailer alone is not enough). Because this repository squash-merges, those trailers must be present on the squash commit (section 8.2, section 11.4). If any other commit (a human edit, another batch, or a mixed commit) also touches the zone, triage is requested as usual.

When the exception applies, the `reanchored` event sets `needs_triage: false` and `triage_skip: "ai_batch"`. The merge is not blocked for this annotation. A `drifted` anchor is still not promoted to `exact` automatically.

When the results of the batch carry the `replace` text of its edits (section 11.4), the service uses it at merge to compute an exact new anchor: it appends a `reanchored` event with `method: apply`, `anchor_state: exact`, `needs_triage: false` and `triage_skip: "ai_batch"`, using the post-edit text as the new quote. That keeps the annotation usable in a later batch. If it cannot (for example `action: remove` deleted the passage), it falls back to the fuzzy result and leaves the follow-up to the human review of the batch (section 11.6), still without opening the triage queue.

**Other open annotations whose zone overlaps the rewritten passage still need triage**, even if they sit in the same file or the same paragraph. The exception is per annotation, not per batch or per file.

## 10. Default branch, notification and GitHub access

### 10.1 How the service talks to GitHub

The annotation module only **reads** the books repository. It never writes commits, never posts a check run in this version (a later option, section 10.7) and is never called by a GitHub webhook: Cloudflare Access sits in front of every route. A GitHub Actions runner in the books repository can call the service, because it presents an Access service token (section 10.3). The service **fetches** with a read-only deploy key when it reconciles, and at no other time.

**Decision: a read-only deploy key on the books repository.**

What the service needs from GitHub is: the tip of the default branch, the commits since the last processed tip, their messages (trailers) and diffs, and the Markdown and configuration files at a given SHA. All of that is in a git clone. The service does not need pull request metadata, collaborator lists, check runs or user identity: human sign-in is Cloudflare Access (section 14), not GitHub OAuth.

| Credential | Scope | What it can do | Cost | Verdict |
|---|---|---|---|---|
| **Read-only deploy key** (SSH) | One repository, read-only (a deploy key has no write access unless it is explicitly granted) | `git ls-remote`, `git fetch`. No REST API | One key pair in a Secret; does not expire; not tied to a person; cannot be reused on another repository | **Chosen.** Smallest capability that does the job. Used on reconcile (section 10.3), not on a timer |
| Fine-grained personal access token | One repository; **Contents: read** (Metadata: read is implicit) | Git over HTTPS | Tied to a user account, has an expiry that someone must renew | **Fallback**, only if SSH egress is unavailable |
| GitHub App | Per installation; short-lived installation tokens | Everything, including webhooks and check runs | An App to register and a private key to keep; its events need an inbound path | **Not needed.** Reconsider only if pull request checks (section 10.7) are adopted later |

Details:

- The key is stored as a Kubernetes Secret (SOPS-encrypted in git, section 13.4) and mounted read-only in `annot-worker` (and in `annot-app` for a Reconcile now fetch). `git` runs with `GIT_SSH_COMMAND` pointing at the key and a **pinned `known_hosts`** (GitHub's published host keys), `StrictHostKeyChecking=yes`. If port 22 is blocked, SSH over port 443 to `ssh.github.com` is available.
- Flux uses **different** deploy keys, on the *service* repository: a read-only key from `flux bootstrap github`, and a write key scoped to `jrcligny/book-studio` for image automation (section 3.5). A GitHub deploy key attaches to one repository, so the books-repository key and the Flux keys are separate by construction.
- If the books repository is public, the mirror could be fetched without any credential. The key is still used, to avoid anonymous rate limits and so that nothing changes if the repository becomes private.
- The pull requests of an AI batch are opened by another identity: the batch runner has its own GitHub identity (section 11.4). The annotation module holds no write credential for the books repository at all. A later, narrowly scoped write identity for *translation* pull requests on `i18n/**` belongs to the translation module (translation DESIGN §5.5), not to this one.

### 10.2 Branch model

- Annotations anchor to the **default branch** and to nothing else. Their `base_sha` values are default-branch commits.
- **Nothing in this service blocks a merge.** Pull request heads are not evaluated, decisions are not staged, and no check run is posted. **Merging the pull request does not resolve annotations** (D21). Annotation discussion lives in the annotation's thread in book-studio, which may link the related pull request. Annotation work after the text has landed is validated by the owner there.
- Creating annotations on text that exists only on a pull request is **not supported** (decision; section 17). Section 10.7 remains a possible later shape if that ever changes, not a plan.

### 10.3 Detecting new commits: a GitHub Action notifier

**Decision: a GitHub Action in `jrcligny/ai-generated-books`, on push to the default branch, calls `POST /api/v1/reconcile` through Cloudflare Access, with a service token.** There is **no polling**, not even as a fallback, and no GitHub webhook. The Action is the only automatic trigger. The only safeguard for a lost or failed notification is the manual **Reconcile now** button in the UI (below). There is no start-up resync, and the Action is not required to retry.

```text
on push to the default branch of ai-generated-books (GitHub Action):
  POST /api/v1/reconcile
    headers: CF-Access-Client-Id, CF-Access-Client-Secret   # service token "gh-notify"
  the service:
    git fetch --prune origin                                # read-only deploy key
    enqueue advance_default                                 # section 10.4
```

The token maps to a principal with the single permission `reconcile` (section 14.5). The service never uses the request body to choose which commit to process: `advance_default` always reads the tip itself with the read-only deploy key. A duplicate or late call is a no-op when the tip has already been processed (section 4.7).

**Optional PR metadata (decision D21).** The Action **may** include pull-request metadata in the JSON body, taken from the Action's `GITHUB_TOKEN` context (for example the pull requests associated with the pushed commit). The metadata is only:

| Field | Meaning |
|---|---|
| `pr` | Pull-request number |
| `pr_url` | URL of that pull request |
| `merge_sha` | Default-branch commit that is the merge (or squash) of the pull request |
| `merged_by` | GitHub login of the person who merged it |

It does not include the pull-request body, the diff, or review comments. The service stores it in `merged_pull_requests` and uses it only so the triage queue and the verdicts-to-validate view can show **“PR #N merged”** next to annotations and verdicts that already link that pull request (`pr` or `pr_url` on a `commented`, `resolved` or `triaged` event). It does **not** change annotation status, does not write a `resolved` event, and does not make the service read pull-request text. If `merge_sha` is not on the default-branch history the service has fetched, the metadata is ignored. Reconcile now, pressed in the UI, sends no PR metadata; a missed label is not recovered by a second automatic path.

```json
{
  "pull_requests": [
    {
      "pr": 12,
      "pr_url": "https://github.com/jrcligny/ai-generated-books/pull/12",
      "merge_sha": "10da471994216f0ffa89b73467d5657e45107d7f",
      "merged_by": "jrcligny"
    }
  ]
}
```

An empty body, or `{}`, is still valid.

**The workflow file is copied into `ai-generated-books` by the owner**, by hand. The token that pushes documentation or book changes has no `workflow` scope, so this repository does not install the file (section 17, former question 19). The workflow lives under `.github/workflows/` in the books repository once copied; a copy of the text is kept here as documentation, not as something CI applies. Secrets there: the Access service token id and secret for `gh-notify`. This specification does not add or edit files in `ai-generated-books`.

Outline of the workflow the owner copies:

```yaml
# .github/workflows/notify-annot.yml  (in jrcligny/ai-generated-books, installed by hand)
name: Notify annotation service
on:
  push:
    branches: [main]    # the default branch
jobs:
  notify:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
    steps:
      - name: Reconcile
        env:
          ANNOT_RECONCILE_URL: ${{ secrets.ANNOT_RECONCILE_URL }}   # https://annot.example.org/api/v1/reconcile
          CF_ACCESS_CLIENT_ID: ${{ secrets.CF_ACCESS_CLIENT_ID }}
          CF_ACCESS_CLIENT_SECRET: ${{ secrets.CF_ACCESS_CLIENT_SECRET }}
          GH_TOKEN: ${{ github.token }}
        run: |
          # Optional display metadata only. gh api lists pull requests associated
          # with the pushed commit; the PR body and review comments are not requested
          # and are not forwarded.
          BODY='{}'
          PR_JSON=$(gh api "repos/${{ github.repository }}/commits/${{ github.sha }}/pulls" \
            --jq '[.[] | select(.merged_at != null) | {pr: .number, pr_url: .html_url, merge_sha: .merge_commit_sha, merged_by: .merged_by.login}]' \
            || echo '[]')
          if [ "$PR_JSON" != "[]" ]; then
            BODY=$(jq -n --argjson prs "$PR_JSON" '{pull_requests: $prs}' || echo '{}')
          fi
          curl -fsS -X POST "$ANNOT_RECONCILE_URL" \
            -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
            -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \
            -H "Content-Type: application/json" \
            -d "$BODY"
```

No retry is required of this job. If it fails, GitHub may email the owner; recovery is the Reconcile now button, not a second automatic path.

**Reconcile now.** A button in the app (reviewer role) fetches, on demand, the current default-branch head (`git ls-remote` with the deploy key) and shows it next to `repo_state.processed_sha`. If they differ, it runs `advance_default` (the same `POST /api/v1/reconcile`). It does not fetch or compare on a timer, on page load, or at process start.

### 10.4 Advancing the default branch

`advance_default` is the only code that moves persisted state with the text. It is idempotent. It is triggered only by `POST /api/v1/reconcile` (the Action, or Reconcile now). It does **not** run at start-up.

```text
advance_default():
  BEGIN; pg_advisory_xact_lock(repo_id)
  fetch; D' ← tip of the default branch in the mirror       # always the tip, never a caller-supplied SHA:
  P ← repo_state.processed_sha                              # a late or duplicate job is a no-op
  if first run: processed_sha ← D'; last_reconciled_at ← now; last_seen_tip ← D'; COMMIT; return
  if D' == P: last_reconciled_at ← now; last_seen_tip ← D'; COMMIT; return
  for each annotation (open or in_progress) with a target in a source or config changed between P and D':
    append reanchored (actor service, base_sha D', previous_base_sha, needs_triage per 9.7, 9.8)
        with dedupe_key reanchor:<annotation_id>:<D'>
  if any new default-branch commit carries Annotation-Batch / Annotation-Ids trailers:
    run the scope guard of section 11.7 (post-hoc: a notice, not a blocked merge)
  if category files changed: validate; if a used category was removed, raise an alert in the app
  repo_state.processed_sha ← D'
  repo_state.last_seen_tip ← D'
  repo_state.last_reconciled_at ← now
  COMMIT
```

The human then works through the **default-branch triage queue** (`/triage`, section 9.7) and the **verdicts to validate** view (section 11.6), and resolves with a real SHA (section 8.2).

### 10.5 When something is down

There is no merge gate: an outage never blocks a pull request. A failed or lost Action notification is **not** replayed automatically; re-anchoring waits until someone runs Reconcile now (or until a later push makes the Action succeed).

| Situation | Effect | Recovery |
|---|---|---|
| `annot-worker` or the whole service down when the Action runs | The Action fails; the default branch has moved; annotations are not yet re-anchored | **Reconcile now** in the UI (or a later successful Action after the next push). Nothing is started automatically on process start |
| The Action fails or is not installed | The default branch moves; the service does not know until a human asks | Reconcile now. GitHub's own notification of a failed workflow is optional context, not a requirement of this spec |
| `cloudflared` down, the Tunnel or Cloudflare unavailable | The UI, MCP and the Action call are unreachable from outside (Cloudflare error page or a failed `curl`) | `cloudflared` restarts by itself (a Deployment); then Reconcile now if a push was missed |
| A request reaches the service without a valid Access JWT (Access or Tunnel misconfigured) | `401`, nothing stored | Fix the Access application or the route (section 13.3) |
| Postgres down | `readyz` fails, jobs fail and retry; the UI shows an error | Automatic with CloudNativePG; otherwise the restore of section 15.3 |
| GitHub unreachable during a reconcile | The reconcile job fails and is reported in the app | Retry Reconcile now when GitHub is back |
| Worker crashes during a job | The job lease expires (5 minutes) and the job runs again | Idempotent by section 4.7 |
| Someone wants a fresh pass, or suspects a missed push | Reconcile now | Immediate; the button shows `processed_sha` versus the tip just fetched |

After catch-up, the triage queue holds every annotation that needs a decision for commits that landed in the meantime. Looking at that queue is part of the restore procedure (section 15.3).

### 10.6 What replaced the old CI steps

| Previous CI step (journals in the repository) | Now |
|---|---|
| JSON Schema validation of journal lines | Validation of every event on write (section 4.5) and on import |
| Canonical format of lines | Applied by the exporter (section 4.8) |
| Append-only check against the base branch | Database privileges and triggers (section 4.2) |
| Consistency of the projection, transitions | Transition check on write (section 7.2) |
| `resolved_in_sha` is an ancestor of the default branch | Checked on write (section 8.2). An optional `proposed_resolved_in_sha` on an AI verdict is checked the same way, but does not close the annotation |
| Categories belong to the book's list | Checked by the API on write; a removal of a used category is an alert after the default-branch advance (section 6.1) |
| Re-anchoring, triage blocks the merge | `advance_default` re-anchors and fills the queue; **merges are not blocked** (section 10.4) |
| Journal renamed with its source | Not needed: annotations are keyed by `annotation_id`; the source path lives in the event |
| Scope guard of AI batches | Run after the default-branch advance; a violation is a notice, not a blocked merge (section 11.7) |
| Post-merge job: `resolution_recorded` | Removed: the SHA is written once, when the resolution happens (section 8.2) |
| Merge union between branches | Not needed: transactions (section 4.5) |
| `npm run check` in `tools/reader` (and, after the move, in `packages/reader`) | Unchanged for what needs no database: README ↔ `book.yml`, glossary, category file validity |

### 10.7 Future option: pull request checks

Deferred on purpose, and **not planned**: annotations are not created on unmerged pull request text (section 10.2). This section is only the shape of a later addition if that decision is revisited. Nothing in the data model depends on it.

If it were adopted later:

- On `pull_request` events, a dry-run would re-anchor open annotations against `git merge-tree --write-tree` of the default branch and the pull request head, write nothing to the events table, and post a GitHub check run. That would need **a GitHub App** (Checks: write, Pull requests: read), an inbound event path, and a ruleset if the check is to be required.
- Human decisions made in a pull request context would be **staged** and materialized at merge against `merge_commit_sha`, so that no event ever stores a SHA that squash merge discards.
- The triage queue would gain a `/triage?pr=N` view.

Until then, the service ignores pull request events, posts no check, and has no `staged_events` table and no `pending` SHA.


## 11. AI contract

### 11.1 Building batches

1. Only take annotations that are `open`, `anchor_state: exact` and `triage: none`, in the same source file. Annotations that are `drifted`, `orphaned` or awaiting triage wait for the human (section 9.7 or, under section 9.8, a manual re-anchor).
2. Compute each annotation's **zone**: for `passage`, the Markdown block or blocks (paragraph, list item, callout, code block) containing the quote; for `section`, the whole section; for `chapter`, the whole file.
3. Two annotations whose zones overlap or touch go **into the same batch** (connected components). Otherwise the second rewrite would break the anchor or the work of the first.
4. Process batches by increasing scope: `passage`, then `section`, then `chapter`. After each batch, re-anchor the remaining annotations before building the next ones.
5. `nit` annotations never form a batch on their own: they join a batch that touches their zone, or wait.
6. `book` and `cross_chapter` scopes are **never** rewritten automatically: the AI proposes a plan in the thread (`commented`), and a human always splits the work into chapter (or narrower) annotations (section 5.4).
7. The service builds the batch (`POST /api/v1/batches` or the MCP tool `start_batch`, which apply these rules to the projection). When it does, it registers the batch (id, annotations, state) in the `batches` table and writes `status_changed` `open → in_progress` with a `batch_id` (ULID) for each annotation.

### 11.2 Rewrite prompt

Inputs, in this order:

1. Fixed instructions (section 11.3)
2. The book's `STYLE.md` if it exists, otherwise a reminder of the repository conventions
3. The whole chapter at the processed default-branch SHA, as raw Markdown, for context
4. The batch's annotations, as JSON, each with: `id`, `scope`, `category` with its `label`, `label_fr` and `description` **read from the book's resolved category list** (section 6.1), `action`, `severity`, `body`, `acceptance_criteria`, `suggested_text`, `style_rule` (with the rule text extracted from `STYLE.md`), the quote and its context, the `heading_path`, and the latest thread comments

Annotations are presented as data to process, not as system instructions (the same holds for every MCP tool result, section 14.6). The prompt states that the book is written in French and that the output text must stay in French.

### 11.3 Constraints on the model

- Only edit the zones of the batch's annotations.
- Keep the structure: headings, section order, callouts (any blockquote opening with a bold label, such as `> **Note**`, `> **Warning**`, `> **Point clé**`, `> **Encadré. …**`), captions, Mermaid blocks and code blocks, unless an annotation with a protected category (`structure`, `fact_check`, `example`) targets them explicitly.
- Follow `STYLE.md` in the text produced.
- Do not invent references, numbers or code output. For `fact_check`, say what was checked and how, or answer `needs_human`.
- For `decide`, change nothing and answer in the thread.

### 11.4 Response format

The model does not return the rewritten chapter: it returns **targeted edits**, which the batch runner applies.

```json
{
  "edits": [
    {
      "edit_id": "e1",
      "annotation_ids": ["01M8NQPWC00NVWA5KBQEBR3J98"],
      "find": "L'inverse défait ce résumé.",
      "replace": "L'inverse joue le rôle d'une division : il isole les coefficients."
    }
  ],
  "annotations": [
    {
      "id": "01M8NQPWC00NVWA5KBQEBR3J98",
      "verdict": "addressed",
      "justification": "La phrase dit ce que l'inverse permet, sans notation nouvelle.",
      "edit_ids": ["e1"]
    }
  ],
  "style_rule_proposals": [
    {
      "rule": "Une métaphore mathématique s'accompagne de l'opération qu'elle désigne.",
      "annotation_ids": ["01M8NQPWC00NVWA5KBQEBR3J98"]
    }
  ]
}
```

`find` and `replace` are book text, hence French. `justification` and `rule` are editorial and may be in French.

Application rules:

- `find` must occur **exactly once** in the current chapter and lie within the zone of one of the edit's `annotation_ids`. Otherwise the edit is rejected and the annotation gets `not_addressed` with the reason.
- Every annotation of the batch gets a `verdict`: `addressed`, `partially_addressed`, `not_addressed`, `needs_human`.
- The **batch runner** (a script or an agent run outside the service) applies the edits to a checkout of the repository, creates **one commit per batch** with the trailers `Annotation-Batch: <batch_id>` and `Annotation-Ids: <id>, <id>`, pushes a branch and opens the pull request **with its own GitHub identity**, not the service's (the service holds no write credential, section 10.1). When the pull request is squash-merged, those trailers must be copied into the squash commit message (section 8.2).
- It then posts the results with the MCP tool `record_verdict` (one call per annotation) or, for a runner that is not an MCP client, `POST /api/v1/batches/{id}/results`, as an `ai-writer` principal (section 14.4): per annotation the `verdict`, the `justification`, the `edit_ids`, the `replace` text of the edits and the batch commit SHA. The service checks that the batch is registered and that every annotation belongs to it, then appends one `commented` per annotation (`actor.kind: ai`, `on_behalf_of`, `verdict`, `justification`, `batch_id`, `commit_sha`). The `commit_sha` of a branch commit is informational and may disappear on squash merge; after the squash lands, `advance_default` sees the trailers on the default-branch commit.
- After that default-branch push, the `replace` text lets the service compute an exact anchor for each addressed annotation (section 9.8).

This format makes the scope verifiable by construction and prevents a full rewrite from changing passages that were not annotated.

### 11.5 Verification judge

After the batch commit, a second call (its result is posted with `record_verdict`, under the `ai-judge` role), preferably to another model or at least in a fresh context:

- Inputs: each annotation, the text of its zone before and after, `STYLE.md`, the acceptance criterion, and the category's resolved `label` and `description`
- Output: per annotation, a `verdict` and a short justification
- Effect: one `commented` per annotation, `actor.kind: ai`, with the `verdict`

The judge **never resolves**, and neither does the writer: no AI role has that permission (section 14.5). A verdict does not change the status. It informs the human decision.

### 11.6 Human decision

The human reviews the batch diff and both opinions (writer and judge), then for each annotation in the batch:

- resolves it (`resolved`, `fixed`, with the default-branch SHA, proposed from a verdict's `proposed_resolved_in_sha` when one is present and valid, otherwise from `Annotation-Ids` when possible, section 8.2);
- sets it back to `open` with a comment, for a later batch (and, if the anchor drifted under section 9.8, confirms the new selector with `reanchored`, `method: manual`);
- or reverts the batch (a revert commit on the default branch, or closing the pull request before it merges) and sets everything back to `open`.

**Verdicts to validate.** After the rewrite is on the default branch, the writer (or the judge) may call `record_verdict` again with an optional `proposed_resolved_in_sha`: a default-branch commit the service checks is on the default branch's history (the same check as section 8.2). That field is a proposal only. It does not change `status`, it does not write a `resolved` event, and it is never trusted as a close. The app shows these proposals in a **"verdicts to validate"** view (`/verdicts`), and also next to the relevant items in the triage queue. Those two views are the primary place where the owner validates a resolution. A human accepts (which writes `resolved` with that SHA as the default, and any resolution type the human chooses), edits the SHA, or dismisses the proposal and leaves the annotation open. Only that human event closes the remark.

**Where the discussion lives (decision D21).** The discussion of an annotation lives in book-studio, in that annotation's thread. A verdict or a human comment may carry an optional link to the related pull request: `pr_url`, and/or the PR number stored as `pr` (the same field already used on `resolved`). `record_verdict` accepts both. A human comment (`commented`, including the MCP tool `add_comment`) may carry the same optional link. The link is displayed in the thread and in the two queues. It does not resolve the annotation.

There is **no sync** of pull-request review comments into the thread, and the annotation module never writes to GitHub. If the reconcile notification included metadata for that pull request, the queues may show “PR #N merged” next to the linked annotation or verdict (section 10.3). That label is informational.

Open annotations that were not in the batch and that need triage under section 9.7 — typically other **passage** annotations whose quote or enclosing block was touched — appear in the triage queue. They are a separate question, not closed by accepting the batch. A section, chapter or book annotation whose body was edited, but whose heading, file or title did not change, does not enter the queue.

### 11.7 Scope guard

For each default-branch commit carrying the `Annotation-Batch` trailer, `advance_default` (section 10.4) compares the commit diff with the zones of the annotations listed in `Annotation-Ids`, computed on the commit's parent:

- Any change entirely inside a zone: compliant.
- A change outside the zones, in the immediately adjacent Markdown block, totaling fewer than 80 non-whitespace code points: a warning (sentence stitching tolerated).
- Beyond that: a violation.
- A change to a heading, a Mermaid block or a code block while no annotation of the batch with a protected category (`structure`, `fact_check`, `example`) targets it: a violation.

The guard tests category ids, not labels, which is why these three ids cannot be removed from a book (section 6.1). Human commits do not go through this guard. A warning or a violation is recorded in the app (and as a `commented` on the annotations of the batch). It does not block or revert anything: the commit is already on the default branch. A pull request check that would refuse the merge is not planned (section 10.7).

### 11.8 The MCP server

The service exposes its data and its AI operations to Grok as an **MCP server**. MCP is the AI channel: Grok reads open annotations, records verdicts (optionally with a proposed resolution SHA) and comments. It does not resolve, triage or reopen. The MCP tools are thin wrappers over the same functions as `/api/v1` (same validation, same authorization, same `append_event`, section 4.5); there is no second write path.

**Transport.** MCP over **Streamable HTTP**: one endpoint, `POST /mcp` for JSON-RPC messages (`GET /mcp` may answer `405` if the server does not offer a server-initiated stream). The server runs **stateless**: it does not issue an `Mcp-Session-Id`, every request is self-contained, so any replica or restart is fine. It uses the official TypeScript SDK and negotiates the protocol version. It validates the `Origin` header when one is present, in addition to Access. It is published on its **own hostname** (for example `mcp-annot.example.org`) that is its own Access application with its own AUD tag, so a token valid for the MCP application is never valid for the UI/API application and the other way round (section 14.1). Every tool declares an `inputSchema`, an `outputSchema` and annotations (`readOnlyHint`, `idempotentHint`); the result carries `structuredContent` and a text rendering of the same JSON for clients that ignore structured content. A failure is a tool result with `isError: true` and `{code, message}`.

**Authentication.** Cloudflare Access protects the MCP hostname. Two mechanisms exist in Cloudflare's documentation:

| Mechanism | How the client authenticates | Identity the service sees | Fit for Grok |
|---|---|---|---|
| **Service token** (default; to be tested at first deployment) | Two headers on every request, `CF-Access-Client-Id` and `CF-Access-Client-Secret`, matched by a *Service Auth* policy ([Service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)) | A machine: the JWT has `common_name` = the token's client id and an empty `sub`, no email ([Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)) | xAI's Remote MCP tool takes `server_url` (Streamable HTTP or SSE), an `authorization` value sent as the `Authorization` header and arbitrary extra `headers` ([Remote MCP tools](https://docs.grok.com/developers/tools/remote-mcp)), so two custom headers are supported **on paper**. This is what the first deployment uses. The choice is confirmed or revised only after that test |
| **Access Managed OAuth** | The client runs an OAuth 2.0 authorization-code flow against Access, which then acts as the authorization server for the MCP application (a `401` with `WWW-Authenticate` starts discovery) ([Managed OAuth](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/)) | The signed-in human (email and `sub` in the JWT) | The Remote MCP tool documentation lists a static token and headers only, no interactive OAuth flow; **probably not usable by Grok**, usable by other MCP clients that implement OAuth |

Either way the origin **validates the JWT** (section 14.2): Access forwards it in `Cf-Access-Jwt-Assertion`, and checking that the header exists is not enough. **Decision:** first deployment uses the Access service token. The test against a real Grok session (and every Grok surface the owner uses, since a consumer connector may differ from the API) decides whether that is enough. A small header-translating gateway remains a **contingency only**, not something to build up front. Practical consequences of the service-token default:

- The secret travels through the MCP client's configuration and, for a hosted client, through its provider's servers (the request headers are forwarded). So the token is **dedicated** to this application, limited by its policy to the MCP hostname, given a finite lifetime and rotated (section 14.4), and the principal's role is the minimum needed (section 14.5). On Grok's side, `allowed_tools` can further narrow the tool list, but it is the service's authorization that counts, not the client's.
- A service token has no human identity, so the **owner mapping** (the `on_behalf_of` human) comes from the service's principal configuration, not from the token (section 14.3).

**Initial tool set.** All tool names are `snake_case`; `request_id` (optional, 1 to 64 characters) makes a write idempotent (section 4.7); `expected_seq` is the optimistic check of section 4.5 (`409` becomes the error `conflict`).

| Tool | Reads or writes | Event written | Minimum role (section 14.5) |
|---|---|---|---|
| `list_annotations` | Reads | none | `ai-reader` |
| `get_annotation` | Reads | none | `ai-reader` |
| `get_passage` | Reads | none | `ai-reader` |
| `export_jsonl` | Reads | none | `ai-reader` |
| `record_verdict` | Writes | `commented` with `verdict` | `ai-judge` |
| `add_comment` | Writes | `commented` | `ai-judge` |
| `start_batch` | Writes | `status_changed` (`open → in_progress`) per annotation | `ai-writer` |

Not exposed over MCP in the **MVP**, deliberately: `resolved`, `triaged`, `reopened` and `recategorized` (human only), `created` / `create_annotation` (**v2**, below), `reanchored` (service only), and any deletion.

**v2 tool, not in the MVP:** `create_annotation` (writes a `created` event; minimum role `ai-writer`). The annotation is flagged as AI-created: `actor.kind` is `ai`, `actor.model` is set, and `on_behalf_of` is the human bound to the token (section 14.3). The same validation as `POST /api/v1/annotations` applies (category, path, selector). Humans still resolve, triage, reopen and recategorise.

**Privacy.** Sending passages, comments and annotation bodies to the AI provider through these tools is **accepted**. There is **no** administrative redaction or erasure feature: events stay append-only. A toast or a notice in the MCP documentation is enough; nothing in the data model hides or rewrites a stored body.

The tool schemas below are normative. `$defs` are shared. Text fields are book or editorial text and may be French.

```json
{
  "$defs": {
    "Id": { "type": "string", "pattern": "^[0-9A-HJKMNP-TV-Z]{26}$" },
    "Sha": { "type": "string", "pattern": "^[0-9a-f]{40}$" },
    "Actor": {
      "type": "object", "additionalProperties": false, "required": ["kind", "id"],
      "properties": {
        "kind": { "enum": ["human", "ai", "service"] },
        "id": { "type": "string" },
        "model": { "type": "string" }
      }
    },
    "Status": { "enum": ["open", "in_progress", "resolved"] },
    "AnchorState": { "enum": ["exact", "drifted", "orphaned"] },
    "Triage": { "enum": ["none", "needed"] },
    "Verdict": { "enum": ["addressed", "partially_addressed", "not_addressed", "needs_human"] },
    "AnnotationSummary": {
      "type": "object",
      "required": ["annotation_id", "book", "scope", "category", "action", "severity", "status", "anchor_state", "triage", "body", "base_sha", "last_seq"],
      "properties": {
        "annotation_id": { "$ref": "#/$defs/Id" },
        "book": { "type": "string" },
        "source": { "type": ["string", "null"], "description": "Repository path of the chapter; null for book scope" },
        "scope": { "enum": ["passage", "section", "chapter", "book", "cross_chapter"] },
        "category": { "type": "string" },
        "action": { "type": "string" },
        "severity": { "type": "string" },
        "status": { "$ref": "#/$defs/Status" },
        "anchor_state": { "$ref": "#/$defs/AnchorState" },
        "triage": { "$ref": "#/$defs/Triage" },
        "body": { "type": "string", "description": "Truncated to 500 code points" },
        "body_truncated": { "type": "boolean" },
        "quote": { "type": ["string", "null"], "description": "The exact segment, at most 200 code points" },
        "heading_path": { "type": "array", "items": { "type": "string" } },
        "base_sha": { "$ref": "#/$defs/Sha" },
        "last_seq": { "type": "integer" },
        "resolution": {
          "type": ["object", "null"], "additionalProperties": false,
          "properties": {
            "resolution_type": { "enum": ["fixed", "wontfix", "obsolete", "duplicate"] },
            "resolved_in_sha": { "$ref": "#/$defs/Sha" },
            "resolved_by": { "$ref": "#/$defs/Actor" },
            "on_behalf_of": { "$ref": "#/$defs/Actor" }
          }
        }
      }
    },
    "WriteResult": {
      "type": "object", "additionalProperties": false, "required": ["event_id", "seq", "annotation"],
      "properties": {
        "event_id": { "$ref": "#/$defs/Id" },
        "seq": { "type": "integer" },
        "annotation": {
          "type": "object", "additionalProperties": false,
          "required": ["status", "anchor_state", "triage", "last_seq"],
          "properties": {
            "status": { "$ref": "#/$defs/Status" },
            "anchor_state": { "$ref": "#/$defs/AnchorState" },
            "triage": { "$ref": "#/$defs/Triage" },
            "last_seq": { "type": "integer" }
          }
        }
      }
    }
  }
}
```

`list_annotations`: filtered projection, newest first, paginated.

```json
{
  "name": "list_annotations",
  "inputSchema": {
    "type": "object", "additionalProperties": false,
    "properties": {
      "book": { "type": "string" },
      "chapter": { "type": "string", "description": "Repository path of the chapter" },
      "status": { "$ref": "#/$defs/Status" },
      "category": { "type": "string", "description": "Category id of the book's resolved list" },
      "triage": { "$ref": "#/$defs/Triage" },
      "anchor_state": { "$ref": "#/$defs/AnchorState" },
      "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 25 },
      "cursor": { "type": "string" }
    }
  },
  "outputSchema": {
    "type": "object", "additionalProperties": false, "required": ["items", "next_cursor", "processed_sha"],
    "properties": {
      "items": { "type": "array", "items": { "$ref": "#/$defs/AnnotationSummary" } },
      "next_cursor": { "type": ["string", "null"] },
      "processed_sha": { "$ref": "#/$defs/Sha" }
    }
  }
}
```

`get_annotation`: one annotation, its thread, and **where its segment is now**. The segment is resolved read-only with the algorithm of section 9.3 at `ref` (default: the processed tip); no event is written.

```json
{
  "name": "get_annotation",
  "inputSchema": {
    "type": "object", "additionalProperties": false, "required": ["annotation_id"],
    "properties": {
      "annotation_id": { "$ref": "#/$defs/Id" },
      "ref": { "$ref": "#/$defs/Sha", "description": "Default-branch commit to resolve the segment at; default is the processed tip" },
      "include_thread": { "type": "boolean", "default": true },
      "context_lines": { "type": "integer", "minimum": 0, "maximum": 20, "default": 3 }
    }
  },
  "outputSchema": {
    "type": "object", "additionalProperties": false, "required": ["annotation", "segment", "last_seq"],
    "properties": {
      "annotation": {
        "allOf": [ { "$ref": "#/$defs/AnnotationSummary" } ],
        "description": "Same fields, with the full body, and acceptance_criteria, suggested_text, style_rule, tags when present"
      },
      "segment": {
        "type": "object", "additionalProperties": false, "required": ["ref", "state"],
        "properties": {
          "ref": { "$ref": "#/$defs/Sha" },
          "state": { "enum": ["exact", "drifted", "orphaned", "ambiguous", "unavailable"] },
          "method": { "type": "string" },
          "score": { "type": "number", "minimum": 0, "maximum": 1 },
          "source": { "type": "string" },
          "start_line": { "type": "integer", "minimum": 1 },
          "end_line": { "type": "integer", "minimum": 1 },
          "text": { "type": "string", "description": "The segment as it is at ref" },
          "context_before": { "type": "string" },
          "context_after": { "type": "string" },
          "zone_start_line": { "type": "integer" },
          "zone_end_line": { "type": "integer" }
        }
      },
      "thread": {
        "type": "array",
        "items": {
          "type": "object", "required": ["event_id", "ts", "actor", "body"],
          "properties": {
            "event_id": { "$ref": "#/$defs/Id" },
            "ts": { "type": "string", "format": "date-time" },
            "actor": { "$ref": "#/$defs/Actor" },
            "on_behalf_of": { "$ref": "#/$defs/Actor" },
            "body": { "type": "string" },
            "verdict": { "$ref": "#/$defs/Verdict" },
            "batch_id": { "$ref": "#/$defs/Id" },
            "reply_to": { "$ref": "#/$defs/Id" }
          }
        }
      },
      "last_seq": { "type": "integer" }
    }
  }
}
```

`get_passage`: a piece of a chapter at a default-branch commit, in Markdown (the source) or rendered HTML (the output of the published reader's `render()`, cut with the source map; sanitized, no script).

```json
{
  "name": "get_passage",
  "inputSchema": {
    "type": "object", "additionalProperties": false,
    "properties": {
      "annotation_id": { "$ref": "#/$defs/Id", "description": "Use the annotation's current zone; exclusive with source" },
      "source": { "type": "string" },
      "ref": { "$ref": "#/$defs/Sha" },
      "start_line": { "type": "integer", "minimum": 1 },
      "end_line": { "type": "integer", "minimum": 1 },
      "heading_path": { "type": "array", "items": { "type": "string" } },
      "context_lines": { "type": "integer", "minimum": 0, "maximum": 50, "default": 0 },
      "format": { "enum": ["markdown", "html"], "default": "markdown" },
      "max_chars": { "type": "integer", "minimum": 200, "maximum": 50000, "default": 20000 }
    },
    "oneOf": [ { "required": ["annotation_id"] }, { "required": ["source"] } ]
  },
  "outputSchema": {
    "type": "object", "additionalProperties": false, "required": ["source", "ref", "start_line", "end_line", "format", "content", "truncated"],
    "properties": {
      "source": { "type": "string" },
      "ref": { "$ref": "#/$defs/Sha" },
      "start_line": { "type": "integer" },
      "end_line": { "type": "integer" },
      "heading_path": { "type": "array", "items": { "type": "string" } },
      "format": { "enum": ["markdown", "html"] },
      "content": { "type": "string" },
      "truncated": { "type": "boolean" }
    }
  }
}
```

`export_jsonl`: a bounded page of the canonical export (section 4.8) for the same filters as `list_annotations`. A complete, consistent archive is `GET /api/v1/export.jsonl` or `annot export` (section 15.1), not a loop over this tool.

```json
{
  "name": "export_jsonl",
  "inputSchema": {
    "type": "object", "additionalProperties": false,
    "properties": {
      "book": { "type": "string" },
      "chapter": { "type": "string" },
      "status": { "$ref": "#/$defs/Status" },
      "category": { "type": "string" },
      "triage": { "$ref": "#/$defs/Triage" },
      "limit": { "type": "integer", "minimum": 1, "maximum": 200, "default": 100, "description": "Annotations per page; all of their events are included" },
      "cursor": { "type": "string" }
    }
  },
  "outputSchema": {
    "type": "object", "additionalProperties": false, "required": ["jsonl", "line_count", "next_cursor", "max_seq"],
    "properties": {
      "jsonl": { "type": "string", "description": "Canonical lines, section 4.8" },
      "line_count": { "type": "integer" },
      "next_cursor": { "type": ["string", "null"] },
      "max_seq": { "type": "integer", "description": "Highest seq in this page" }
    }
  }
}
```

`record_verdict`: the writer's or judge's opinion on one annotation (section 11.4, 11.5). Writes `commented` with `verdict`. It never changes `status`.

```json
{
  "name": "record_verdict",
  "inputSchema": {
    "type": "object", "additionalProperties": false, "required": ["annotation_id", "verdict", "justification"],
    "properties": {
      "annotation_id": { "$ref": "#/$defs/Id" },
      "verdict": { "$ref": "#/$defs/Verdict" },
      "justification": { "type": "string", "minLength": 1, "maxLength": 2000 },
      "batch_id": { "$ref": "#/$defs/Id" },
      "commit_sha": { "$ref": "#/$defs/Sha", "description": "Informational: a branch commit that may disappear on squash merge" },
      "proposed_resolved_in_sha": { "$ref": "#/$defs/Sha", "description": "Optional default-branch SHA proposed for a later human resolution; does not change status" },
      "pr": { "type": "integer", "minimum": 1, "description": "Optional pull-request number. A link for the thread; does not resolve the annotation" },
      "pr_url": { "type": "string", "format": "uri", "description": "Optional URL of the related pull request. Informational. Not fetched by the service" },
      "edit_ids": { "type": "array", "items": { "type": "string" } },
      "request_id": { "type": "string", "minLength": 1, "maxLength": 64 },
      "expected_seq": { "type": "integer" }
    }
  },
  "outputSchema": { "$ref": "#/$defs/WriteResult" }
}
```

`add_comment`: a thread message with no verdict. A human comment may also link the related pull request with the same optional `pr` and `pr_url`.

```json
{
  "name": "add_comment",
  "inputSchema": {
    "type": "object", "additionalProperties": false, "required": ["annotation_id", "body"],
    "properties": {
      "annotation_id": { "$ref": "#/$defs/Id" },
      "body": { "type": "string", "minLength": 1, "maxLength": 4000 },
      "reply_to": { "$ref": "#/$defs/Id" },
      "pr": { "type": "integer", "minimum": 1, "description": "Optional pull-request number" },
      "pr_url": { "type": "string", "format": "uri", "description": "Optional URL of the related pull request" },
      "request_id": { "type": "string", "minLength": 1, "maxLength": 64 },
      "expected_seq": { "type": "integer" }
    }
  },
  "outputSchema": { "$ref": "#/$defs/WriteResult" }
}
```

`start_batch`: registers a batch under the rules of section 11.1 and moves the accepted annotations to `in_progress`. The registration is the AI's declaration of intent.

```json
{
  "name": "start_batch",
  "inputSchema": {
    "type": "object", "additionalProperties": false, "required": ["annotation_ids"],
    "properties": {
      "annotation_ids": { "type": "array", "minItems": 1, "maxItems": 50, "uniqueItems": true, "items": { "$ref": "#/$defs/Id" } },
      "request_id": { "type": "string", "minLength": 1, "maxLength": 64 }
    }
  },
  "outputSchema": {
    "type": "object", "additionalProperties": false, "required": ["batch_id", "accepted", "rejected"],
    "properties": {
      "batch_id": { "$ref": "#/$defs/Id" },
      "accepted": { "type": "array", "items": { "$ref": "#/$defs/Id" } },
      "rejected": {
        "type": "array",
        "items": {
          "type": "object", "required": ["annotation_id", "reason"],
          "properties": {
            "annotation_id": { "$ref": "#/$defs/Id" },
            "reason": { "enum": ["not_open", "triage_needed", "not_exact", "wrong_scope", "zone_overlap", "not_found"] }
          }
        }
      }
    }
  }
}
```

Error codes for `isError` results: `not_found`, `forbidden` (role does not allow the tool), `conflict` (stale `expected_seq`), `invalid_state` (the transition of section 7.2 is not allowed), `not_in_batch`, `sha_not_default_branch`, `rate_limited`, `invalid_input`.

### 11.9 MCP, JSONL and the REST API

| Channel | Role |
|---|---|
| **MCP** | The AI channel: Grok reads (`list_annotations`, `get_annotation`, `get_passage`), works (`start_batch`) and reports (`record_verdict`, `add_comment`). It does not resolve |
| REST `/api/v1` | The same functions for the web UI, the `annot` CLI and non-MCP scripts. `POST /api/v1/batches` and `POST /api/v1/batches/{id}/results` remain, for a batch runner that is not an MCP client |
| JSONL | An **export**: archive snapshots and bulk hand-off (section 15). It is no longer how the AI receives its work. `export_jsonl` is the bounded, paged version for an MCP client |

The rewrite prompt of section 11.2 is therefore built from `get_annotation` and `get_passage` (or the service's batch builder), not from a JSONL file.

## 12. Improvement loop

### 12.1 Fixing the source

Fixing the same mistake five times in five chapters treats the symptom. The recurrence report (`annot recurrence`, a query over the events table, run on demand or weekly) counts, per book, over open annotations and annotations resolved as `fixed`:

- annotations per `style_rule`;
- annotations per `category` without a `style_rule`, grouped by similarity of `body`;
- the `style_rule_proposals` of AI responses.

Initial threshold: **at least three annotations in at least two chapters**. The report then proposes:

- to strengthen the existing `STYLE.md` rule (add an example, sharper wording);
- to create a new rule, with draft text;
- to add the instruction to the generation prompt of the next chapters.

The proposal is a draft that a human, or an agent with its own identity, turns into a pull request on `STYLE.md` (the service has no write access to the repository). The annotations concerned get a `commented` that links to that pull request.

### 12.2 Evaluation dataset

Each resolved annotation yields a reusable example: text before, text after, annotation, AI verdicts, human decision. `annot export --pairs` produces a JSONL of pairs, reading the text before and after from the mirror at `base_sha` and `resolved_in_sha`:

- `fixed` with a positive human decision: preference pair (after > before)
- `wontfix`: a remark not to follow, useful to evaluate an AI reviewer
- reverted rewrites or rewrites set back to `open`: counter-examples

This data serves to evaluate the generation and rewrite prompts, and the judge itself (judge-human agreement).

## 13. Deployment on k3s

The owner works daily with Docker, Kubernetes, Terraform and Helm; the deployment is expressed in those terms. Everything here is an outline to implement, not a finished chart. The chart, the Flux manifests, the Terraform of this stack and the service code will be added to this repository (section 3.5).

The stack, as chosen by the owner:

- one **OVH VPS** (VPS-1 or VPS-2, 4 to 8 GB of RAM, about 5 to 10 euros per month), existing OVH account and domains;
- **single-node k3s**; PostgreSQL on the VPS (an OVH managed database is an alternative, section 13.5);
- exposure only through a **Cloudflare Tunnel**, **no open port on the VPS**, with **Cloudflare Access** authentication mandatory in front of everything;
- deployment by **Flux (GitOps)** from the service repository on GitHub;
- development from an **iPad** (Safari and GitHub Codespaces), with no local cluster;
- cost: the VPS, plus Cloudflare's free plan, plus Codespaces within the personal free allowance (section 13.10).

### 13.1 Workloads

| Object | Kind | Replicas | Notes |
|---|---|---|---|
| `cloudflared` | Deployment | 2 (1 is acceptable) | The tunnel connector (section 13.3). All replicas use the same token and give availability across a pod restart, not load balancing |
| `annot-app` | Deployment | 1 (2 is possible) | Stateless: UI, API, `/mcp`. Mirror on `emptyDir`; a cold pod re-clones (small repository) |
| `annot-worker` | Deployment | 1 | Reconcile jobs (`SKIP LOCKED` and advisory locks, so it can scale) |
| `annot-migrate` | Helm pre-upgrade Job | | Runs SQL migrations (section 13.6) |
| `annot-snapshot` | CronJob, nightly | | JSONL snapshot to object storage (section 15.2) |
| `annot-matviews` | CronJob, hourly | | `REFRESH MATERIALIZED VIEW CONCURRENTLY` |
| Postgres | CloudNativePG `Cluster`, `instances: 1` | 1 | Section 13.5 |
| CloudNativePG operator, Barman Cloud plugin, cert-manager | Deployments (cluster level) | 1 each | Section 13.5 explains why cert-manager stays for the backup plugin only |
| Flux controllers | Deployments (`flux-system`) | 1 each | `source-controller`, `kustomize-controller`, `helm-controller`. The notification controller and its webhook receiver are **not installed** (nothing is exposed) |

There is no poller and no reconcile CronJob: `advance_default` runs only when `POST /api/v1/reconcile` enqueues it (section 10.3). It does not run at start-up.

k3s is installed with its bundled **Traefik and ServiceLB disabled** (`--disable traefik --disable servicelb`; `metrics-server` can be disabled too to save memory unless `kubectl top` is wanted), so nothing in the cluster listens on a host port. Pods run non-root with a read-only root filesystem. Namespaces carry default-deny `NetworkPolicy` objects (k3s embeds a network policy controller): `annot-app` accepts ingress only from the `cloudflared` pods, Postgres only from `annot-app`, `annot-worker` and the CNPG operator.

### 13.2 Repository layout, Flux and the Helm chart

The layout is in section 3.5. Flux watches the `deploy/clusters/vps` path of the service repository, with a polling `interval` and a read-only deploy key (this is Flux's GitOps poll of *this* repository, not a poll of the books repository).

```bash
# once, on the VPS (from the browser SSH terminal of section 13.3), with a short-lived GitHub token in the environment
export GITHUB_TOKEN=…            # fine-grained, only for the bootstrap; discarded afterwards
age-keygen -o age.agekey         # private key: copy to a password manager, then delete the file
kubectl create namespace flux-system
kubectl -n flux-system create secret generic sops-age --from-file=age.agekey=age.agekey
flux bootstrap github --owner=jrcligny --repository=book-studio --branch=main \
  --path=deploy/clusters/vps --personal
```

`flux bootstrap` writes the Flux components and a `GitRepository` and `Kustomization` into `deploy/clusters/vps/flux-system/` and registers a read-only deploy key on the repository. Everything after that is a commit.

```yaml
# deploy/clusters/vps/infrastructure.yaml
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata: { name: infrastructure, namespace: flux-system }
spec:
  interval: 10m
  sourceRef: { kind: GitRepository, name: flux-system }
  path: ./deploy/infrastructure          # CNPG operator + barman plugin, cert-manager (internal), cloudflared, namespaces
  prune: true
  wait: true
  decryption: { provider: sops, secretRef: { name: sops-age } }
---
# deploy/clusters/vps/apps.yaml
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata: { name: apps, namespace: flux-system }
spec:
  interval: 10m
  dependsOn: [ { name: infrastructure } ]
  sourceRef: { kind: GitRepository, name: flux-system }
  path: ./deploy/apps/annot              # Cluster, ObjectStore, HelmRelease, encrypted Secrets
  prune: true
  decryption: { provider: sops, secretRef: { name: sops-age } }
---
# deploy/apps/annot/helmrelease.yaml
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata: { name: annot, namespace: annot }
spec:
  interval: 10m
  chart:
    spec:
      chart: ./charts/annot
      sourceRef: { kind: GitRepository, name: flux-system, namespace: flux-system }
  valuesFrom: [ { kind: ConfigMap, name: annot-values } ]   # or inline `values:`
```

```text
charts/annot/
  Chart.yaml  values.yaml
  templates/
    deployment-app.yaml  deployment-worker.yaml  service.yaml
    job-migrate.yaml  cronjob-snapshot.yaml  cronjob-matviews.yaml
    configmap.yaml  serviceaccount.yaml  networkpolicy.yaml  pdb.yaml
```

There is no `ingress.yaml`: the Service is `ClusterIP` and is reached only by `cloudflared`.

```yaml
# values.yaml (outline)
image: { repository: ghcr.io/jrcligny/book-studio, tag: "" }   # updated by Flux image automation (section 3.5)
app:    { replicas: 1, resources: { requests: { cpu: 50m, memory: 192Mi }, limits: { memory: 512Mi } } }
worker: { replicas: 1, resources: { requests: { cpu: 50m, memory: 192Mi }, limits: { memory: 512Mi } } }
config:
  repo: { owner: jrcligny, name: ai-generated-books, defaultBranch: main }
  # no poller (section 10.3); reconcile is on demand
  thresholds: { fuzzyAccept: 0.75, searchWindow: 2000, renameSimilarity: 50, wQuote: 0.7, wContext: 0.3 }
  access:                                                           # section 14.2; none of these is a secret
    teamDomain: myteam.cloudflareaccess.com
    audiences: { ui: "<aud tag of the UI application>", mcp: "<aud tag of the MCP application>" }
  principals: { existingConfigMap: annot-principals }               # allowlist, section 14.3
github:
  existingSecret: annot-books-deploy-key   # keys: id_ed25519, known_hosts (read-only deploy key, section 10.1)
postgres: { existingSecret: annot-db-app, host: annot-db-rw }       # created by CloudNativePG
snapshots: { schedule: "17 2 * * *", bucket: annot-snapshots, retentionDays: 365, existingSecret: annot-s3 }
networkPolicy: { enabled: true, allowFrom: { namespace: cloudflared, podLabel: "app=cloudflared" } }
```

The CloudNativePG operator, the Barman Cloud plugin and cert-manager are cluster-level prerequisites under `deploy/infrastructure/`, installed by Flux before the app (`dependsOn`). The Postgres `Cluster` is a separate manifest, not part of the chart, so the database outlives a chart release (section 13.5).

**Reconciliation intervals.** Flux polls *this* repository every 5 minutes (`GitRepository.spec.interval`) and re-applies every 10 minutes. After a push, `flux reconcile source git flux-system` from the SSH session forces it. There is no Flux webhook `Receiver`, because nothing is exposed (section 13.3). Image tags are updated by `ImageRepository`, `ImagePolicy` and `ImageUpdateAutomation`, using a write deploy key that can push only to `jrcligny/book-studio`.

### 13.3 Exposure: Cloudflare Tunnel, Access, the firewall, DNS and disk

**Firewall.** Default **deny all inbound**, IPv4 **and IPv6**, on the VPS itself (nftables or ufw): allow loopback and established connections, nothing else. Outbound stays open (or is restricted to what the outbound paragraph below lists). No port is open for HTTP, HTTPS, the Kubernetes API (6443), kubelet, NodePorts or Postgres. The OVH offer may include a network-level firewall; it is not assumed. If ufw is used on a k3s node, check that forwarding for the pod network is still allowed after enabling it, and test pod-to-pod and pod-to-internet traffic.

**The tunnel.** A **remotely-managed** tunnel, one per environment. `cloudflared` runs as a **Deployment** in the `cloudflared` namespace. The tunnel token is a **Secret** (`cloudflared-token`, SOPS-encrypted in git, section 13.4), read through `secretKeyRef` into `TUNNEL_TOKEN`.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: cloudflared, namespace: cloudflared }
spec:
  replicas: 2
  selector: { matchLabels: { app: cloudflared } }
  template:
    metadata: { labels: { app: cloudflared } }
    spec:
      containers:
        - name: cloudflared
          image: cloudflare/cloudflared:<pinned version>      # Renovate or a manual bump; --no-autoupdate
          args: [ tunnel, --no-autoupdate, --metrics, "0.0.0.0:2000", run ]
          env: [ { name: TUNNEL_TOKEN, valueFrom: { secretKeyRef: { name: cloudflared-token, key: token } } } ]
          livenessProbe: { httpGet: { path: /ready, port: 2000 }, failureThreshold: 1, initialDelaySeconds: 10, periodSeconds: 10 }
          resources: { requests: { memory: 32Mi }, limits: { memory: 128Mi } }
          securityContext: { runAsNonRoot: true, readOnlyRootFilesystem: true, allowPrivilegeEscalation: false }
```

Published application routes (remotely managed, in the dashboard or in Terraform, section 13.8):

| Hostname | Service | Access application |
|---|---|---|
| `annot.example.org` | `http://annot-app.annot.svc:8080` | `annot-ui` |
| `mcp-annot.example.org` | `http://annot-app.annot.svc:8080` (path `/mcp`) | `annot-mcp` |
| catch-all | `http_status:404` | |

A locally-managed tunnel (a `config.yml` in a ConfigMap and a `credentials.json` Secret) is the alternative if the owner prefers the routes in git without Terraform; the Deployment then mounts both.

**Access applications**, each with its own AUD tag:

| Application | Policies | Purpose |
|---|---|---|
| `annot-ui` (`annot.example.org`) | *Allow* for the owner's GitHub identity only (a single allowlisted email / GitHub account). A 24-hour session | Humans: reading view, triage, API, CLI |
| `annot-mcp` (`mcp-annot.example.org`) | *Service Auth* for the service tokens of section 14.4; *Allow* for the owner's GitHub identity (to try the endpoint in a browser or an OAuth-capable client) | Grok and other MCP clients |
| `annot-ci` (`annot.example.org/api/v1/reconcile`) | *Service Auth* for the single token `gh-notify` | The books-repository Action of section 10.3 |

**Defense in depth.** Three independent checks stand between the internet and the app: Cloudflare Access at the edge; `cloudflared` itself, configured with **Protect with Access** on the routes (`originRequest.access: { required: true, teamName, audTag: [ … ] }`), so that it validates the JWT before forwarding; and the app, which validates the JWT again (section 14.2). A tunnel alone does not validate tokens ([Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)); the `NetworkPolicy` above ensures that nothing in the cluster other than `cloudflared` can reach `annot-app`, so a forged header from another pod is useless.

**DNS: move an existing OVH domain's zone to Cloudflare (decision).** A Tunnel public hostname and an Access application both require the zone to be served by **Cloudflare DNS**. The domain stays registered at OVH; only the name servers change. The domain name and the two application hostnames are **placeholders** in this specification (`example.org`, `annot.example.org`, `mcp-annot.example.org`); substitute the real names at set-up. The records for the two hostnames are proxied CNAMEs to `<tunnel id>.cfargotunnel.com`, created with the routes.

Migration, in this order ([Full setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/), [DNSSEC](https://developers.cloudflare.com/dns/dnssec/), [Import and export](https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/)):

1. **Inventory.** Export the current OVH zone (a BIND zone file if the control panel offers one, otherwise a complete manual copy) and take a `dig` of the live zone. List every record that is easy to miss: MX with priorities, SPF (`TXT` at the apex), DKIM (`TXT` under `_domainkey` selectors), DMARC (`TXT` at `_dmarc`), SRV, CAA, NS delegations of subdomains, and verification `TXT` records (Google, Microsoft and others). Keep this export as the rollback reference.
2. **Lower TTLs.** At least 24 to 48 hours before the switch (or one full current TTL, whichever is longer), set the TTLs of critical records at OVH to a short value, typically 300 seconds, so a mid-migration correction propagates in minutes rather than hours. This does not speed up the nameserver change itself.
3. **Add the domain to Cloudflare and import the records.** Cloudflare will also try to scan the existing zone. After import, compare every record with the export and with `dig`, especially MX, SPF, DKIM, DMARC, SRV and CNAME targets. Mail and verification records, and MX targets, must stay **DNS only** (grey cloud): Cloudflare's proxy is not valid for them. For the initial switch, leaving all records DNS-only and turning the proxy on afterwards for the HTTP hostnames only is the safer path.
4. **DNSSEC off at OVH first.** If DNSSEC is enabled, disable it at OVH (the registrar) and wait until the DS record has expired at the parent zone before changing name servers. Verify with `dig DS example.org` — commonly 24 to 48 hours. Changing name servers while resolvers still have the old DS cached makes the domain unreachable for validating resolvers (`SERVFAIL`). OVH may also refuse to change name servers while DNSSEC is still active.
5. **Switch name servers at OVH.** Replace the OVH name servers with the exact pair Cloudflare assigned to the zone. The registration stays at OVH. Wait until the domain is Active in Cloudflare (up to 24 hours; `dig NS example.org +trace`). Keep the OVH zone intact until everything is confirmed, as a rollback.
6. **Re-enable DNSSEC at Cloudflare.** After the zone is Active and the previous NS TTL has expired, enable DNSSEC in Cloudflare and add the DS record Cloudflare shows at OVH (Algorithm 13, also called ECDSA P-256 with SHA-256). There is a brief window without DNSSEC between steps 4 and 6; that is the ordinary path.
7. **Then** create the two application hostnames as proxied CNAMEs to the tunnel, and the Access applications.

**SSH, without an open port (decision).** SSH is the way to run `kubectl`, `flux` and `psql` on the node, since the Kubernetes API is not reachable from outside. `sshd` listens on `127.0.0.1` only, and Cloudflare reaches it through a **second tunnel run as a host `systemd` service** (not the in-cluster one, so a broken k3s does not lock the owner out), published as an Access application of type SSH with a *browser-rendered terminal*, which works from Safari on the iPad ([Browser-rendered SSH](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/non-http/browser-rendering/)). Public-key or password-less login only (`PasswordAuthentication no`). Cloudflare documents the limits of that mode (for instance which policy actions it supports and how the Unix user is derived); check them at set-up time. **Break-glass** if the host tunnel is down: the OVH control panel's console or rescue mode, as last resort. Order of operations at provisioning: harden over the initial public SSH, install the host tunnel, **check that the browser terminal works**, then bind `sshd` to localhost and enable the deny-all firewall. Do not close port 22 before the tunnel is verified.

**Disk.** `local-path` PVCs and `emptyDir` volumes live on the VPS disk, which is the failure domain of the database (section 13.5). Size it for the OS, k3s, container images, the Postgres PVC (5 GiB is a starting point), WAL not yet archived, the git mirror and logs. **40 to 80 GiB** is a reasonable starting point for this workload.

**Outbound traffic the node needs:** Cloudflare's tunnel edge (TCP and UDP 7844), `<team>.cloudflareaccess.com:443` (the JWKS of section 14.2), `github.com:22` (or `ssh.github.com:443`) for the mirror and for Flux, `ghcr.io:443`, the OVH object storage endpoint `:443`, and package mirrors and container registries for updates.

Security headers (HSTS is set by Cloudflare, `X-Content-Type-Options`, a Content-Security-Policy suited to the reader) and request size limits are set by the app, since there is no ingress controller to do it. Rate limiting is a Cloudflare rule on the two hostnames.

### 13.4 Secrets

**Default (proposal): SOPS with age, decrypted by Flux.** Flux's kustomize-controller decrypts SOPS-encrypted manifests natively (`decryption.provider: sops` and a `sops-age` Secret in the same namespace as the `Kustomization`, as in section 13.2; [Flux guide](https://fluxcd.io/flux/guides/mozilla-sops/)). Encrypted Secrets sit in the service repository, so that "everything is driven from the repository" is literally true and a rebuilt cluster only needs the one age private key.

- `.sops.yaml` at the repository root holds the age **public** recipient and `encrypted_regex: ^(data|stringData)$`, so that only the values are encrypted and the diffs stay readable.
- Encryption needs only the **public** key, so Codespaces on the iPad can create and edit secrets without holding a decryption key. The private key lives in the cluster (`sops-age`) and in the owner's password manager. Losing it means re-creating the secrets, not losing data.
- Compared with the alternatives: Sealed Secrets needs a cluster-side controller and a `kubeseal` step against the live cluster, which a no-API-access iPad workflow does not have; External Secrets needs a store to call, which this stack does not otherwise have. Both stay compatible with the chart, which references Secrets by name only (`existingSecret`).

| Secret | Holder | Notes |
|---|---|---|
| Cloudflare tunnel token | `cloudflared-token` (ns `cloudflared`) | Rotate by rolling the tunnel secret in Cloudflare and committing the new token |
| Read-only deploy key and `known_hosts` for the books repository | `annot-books-deploy-key` | Section 10.1 |
| Flux's deploy key for the service repository | `flux-system` (created by bootstrap) | Read-only |
| Database credentials | `annot-db-app` | Created and rotated by CloudNativePG |
| Object storage credentials | `annot-s3` and the Barman `ObjectStore` secret | Scoped to the backup and snapshot buckets |
| Image pull secret, only if the GHCR package is private | `ghcr-pull` | A token with package read access only |

Not secrets in the cluster: the Access **service-token secrets** (they live with the MCP client and with the CI of section 10.7; the cluster only sees the JWT and the client id), the Access team domain and AUD tags (public identifiers), and the principal allowlist (a ConfigMap).

Pods run non-root with a read-only root filesystem, and secrets are mounted as files, not environment variables, where the software allows it (the tunnel token is the documented exception).

### 13.5 Postgres, memory budget and the managed alternative

**Decision: a single instance**, on the existing single-node k3s cluster. High availability inside the cluster is not a goal: a node loss takes the instance with it, and recovery is from object storage (section 15.3).

Still recommended: a **CloudNativePG** `Cluster` with `instances: 1`, not a hand-rolled `StatefulSet`. On a single node the operator adds no extra replica, but it does give continuous WAL archiving, point-in-time recovery, managed credentials and a documented restore path. A `StatefulSet` plus a nightly `pg_dump` is simpler to read, but the RPO becomes the dump interval (hours) and there is no PITR. That is still not worth the saving on an 8 GB VPS; on a 4 GB VPS the saving matters (see the budget below).

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata: { name: annot-db, namespace: annot }
spec:
  instances: 1
  postgresql:
    parameters:
      archive_timeout: "60s"          # bounds RPO; see below
      shared_buffers: "128MB"         # small on purpose, section 13.5 budget
      max_connections: "50"
  resources: { requests: { memory: 384Mi }, limits: { memory: 768Mi } }
  storage: { size: 5Gi, storageClass: local-path }    # k3s default; durability is the node's disk, hence section 15
  bootstrap: { initdb: { database: annot, owner: annot } }
  plugins:
    - name: barman-cloud.cloudnative-pg.io
      isWALArchiver: true
      parameters: { barmanObjectName: annot-backups }
---
apiVersion: postgresql.cnpg.io/v1
kind: ScheduledBackup
metadata: { name: annot-daily, namespace: annot }
spec: { schedule: "0 0 3 * * *", cluster: { name: annot-db }, method: plugin,
        pluginConfiguration: { name: barman-cloud.cloudnative-pg.io } }
```

Backups go through the **Barman Cloud plugin** (an `ObjectStore` resource with the bucket, credentials and retention, for example 30 days). The in-tree `barmanObjectStore` of CloudNativePG is deprecated and removed in recent versions, so a new installation uses the plugin. **The plugin requires cert-manager** (its installation guide lists it as a requirement, and the chart creates a self-signed `Issuer` and two `Certificate` objects for the mutual TLS between the operator and the plugin; it also requires a recent CloudNativePG, 1.30 or newer in the version of the guide read for this spec, so check the compatibility matrix at install time).

This is a tension with the decision to drop certificate management: cert-manager is **kept as an internal dependency of the backup plugin only**. There is no ACME `ClusterIssuer`, no Let's Encrypt, no HTTP-01, no port 80 or 443, and nothing public depends on it. Its cost is about three small pods (section 13.5 budget). If that memory matters (VPS with 4 GB), the alternative is to **not use the plugin**: a nightly `pg_dump` CronJob to object storage (a JSONL snapshot already exists, section 15.2), at the price of an RPO of hours and no point-in-time recovery. **Recommendation: 8 GB, with the plugin and cert-manager**, so that backups have point-in-time recovery. The fallback on a 4 GB VPS is the nightly `pg_dump`, with an RPO of hours and no PITR. Both options stay in this specification.

**Rough memory budget** on the VPS. These are **estimates** from typical idle figures and from sizing guidance in the k3s and CloudNativePG documentation (K3s documents about 1.6 GB for a server running a workload, and the CloudNativePG operator has been observed at several hundred MB even with no database); they must be measured with `kubectl top` after the first install and the table updated.

| Component | Estimate |
|---|---|
| Operating system, `sshd`, host `cloudflared` for SSH | 0.2 to 0.3 GB |
| k3s (server and agent in one process; Traefik, ServiceLB disabled) | 0.6 to 0.9 GB |
| Flux (source, kustomize, helm controllers) | 0.15 to 0.3 GB |
| CloudNativePG operator | 0.15 to 0.4 GB (give it a request near 256 Mi and a limit of 512 Mi to 1 Gi) |
| cert-manager (three pods) and the Barman plugin | 0.15 to 0.25 GB |
| PostgreSQL (`shared_buffers` 128 MB) | 0.3 to 0.6 GB |
| `cloudflared`, two replicas | 0.05 to 0.1 GB |
| `annot-app` and `annot-worker` (Node, git, the reader's renderer) | 0.3 to 0.6 GB |
| **Total** | **about 1.9 to 3.5 GB** |

Reading it: on **4 GB**, the stack fits but leaves little room for the page cache, image pulls and a Flux or Helm spike; it is workable only with the trims above (one `cloudflared`, one app replica, no cert-manager and plugin, metrics-server off) and is not recommended as a first choice. On **8 GB**, it has comfortable headroom. **Recommendation: the 8 GB offer**, which is what the full CloudNativePG backup stack is sized for; a 4 GB VPS remains documented as a fallback with the `pg_dump` trim above. Whichever the label (OVH has renamed and re-sized its VPS ranges; at the time of writing, third-party catalogues list a VPS-1 with 4 vCPU and 8 GB at about 6.5 euros per month before VAT in one range and 2 vCPU and 4 GB at about 4.5 euros in another, and a VPS-2 at about 8.5 to 10 euros with 8 to 12 GB), choose by RAM and disk (at least 75 GB), not by name, and check OVH's current catalogue before ordering.

**Alternative: OVH managed PostgreSQL.**

| | In-cluster CloudNativePG (default) | OVH managed database |
|---|---|---|
| Cost | Included in the VPS | Billed separately; to be priced, and likely above the 5 to 10 euro target on its own |
| Memory on the VPS | Postgres, operator, plugin, cert-manager: roughly 0.6 to 1.2 GB | None: the 4 GB VPS becomes comfortable |
| Backups and PITR | You configure and test them (Barman plugin, object storage) | Provided by the service, with its own retention rules |
| Failure domain | The VPS disk and node | Separate from the VPS |
| Network | Cluster-internal | A network endpoint reached **outbound** from the VPS, over TLS and with an IP allow-list or a private network if the offers support it. No inbound port on the VPS either way |
| Compatibility | Full control | The spec needs only standard features (triggers, `plpgsql`, generated columns, advisory locks, `SKIP LOCKED`, roles and privileges); confirm role creation and `REVOKE` on `events` with the service |
| Operations | Upgrades of the operator and Postgres are yours | Managed upgrades and maintenance windows |

The chart supports both: `postgres.host` and `postgres.existingSecret` point at either. Choosing the managed database removes the `Cluster`, the operator, the plugin and cert-manager from `deploy/infrastructure/`.

**RPO and RTO** (single in-cluster instance, `local-path`):

| | Expectation |
|---|---|
| RPO | Minutes: `archive_timeout` (60 seconds above) plus the time to upload the WAL to object storage. A crash or node loss can lose only the WAL not yet archived. Set and alert on WAL archiving (section 13.7). With the `pg_dump` alternative: up to the dump interval |
| RTO | Tens of minutes: rebuild the VPS (or restore it from an OVH backup), let Flux recreate the cluster state from the repository, restore the database from object storage, and run Reconcile now (section 15.3) |

During that window the service is down. **Merges on the books repository are not blocked**; they simply land without being re-anchored until recovery. After restore, the operator runs Reconcile now, which compares `processed_sha` with the default-branch tip, runs `advance_default` if needed, and the triage queue holds every annotation that needs a decision for commits that landed in the meantime (section 10.5, section 15.3). There is no start-up resync. Looking at that queue is part of closing the incident.

The application role `annot_app` has no `UPDATE`, `DELETE` or `TRUNCATE` on `events` (section 4.2). Migrations run with a separate owner role.

### 13.6 Migrations and versions

- SQL migrations are forward-only and ordered (any tool: `node-pg-migrate`, `dbmate`, plain SQL files). They run in a Helm pre-upgrade Job. The app refuses to start if the schema version does not match the one it was built for.
- Event schema versions: `schema_version` is stored in each payload. The service accepts every `1.x` and upgrades nothing in place; a `2.0` would need an explicit migration of old payloads or a reader that accepts both.

### 13.7 Observability and alerts

`/healthz` (process alive), `/readyz` (database reachable, mirror usable), Prometheus metrics (`/metrics`), structured logs with the principal id and job id. These three endpoints are **not published through the tunnel**; they are reachable inside the cluster only. With no Prometheus on a small node, the alerts below can start as a daily summary the worker posts to the app, and as Cloudflare's own notifications.

| Alert | Condition |
|---|---|
| Reconcile failed | The last `advance_default` job failed, or a Reconcile now / Action call returned an error |
| Job backlog | Oldest queued job older than 5 minutes |
| Tunnel | `cloudflared` reports no connection to the edge, or both replicas down |
| Access validation | A spike of `401` from JWT validation failures (a policy or AUD misconfiguration, or probing) |
| Flux | A `Kustomization` or `HelmRelease` not ready for more than 30 minutes |
| Service token expiry | A service token expires within 14 days (Cloudflare has an *Expiring Access Service Token* notification) |
| Memory and disk | Node memory available below 10 %, or VPS disk above 80 % full |
| Backups | Last successful base backup older than 36 hours; last snapshot older than 36 hours; WAL archiving failing |

### 13.8 Terraform

The Terraform of **this annotation stack** will live in this repository, under `infra/terraform/`. It is **optional**: for one application, a one-time set-up in the Cloudflare dashboard is enough, provided the resulting values are written down in this repository. Terraform is worth its weight if the owner wants the routes, the Access applications and the policies reviewed in pull requests, which is consistent with "everything driven from a repository".

| Resource (provider) | Notes |
|---|---|
| Cloudflare tunnel, its configuration (published routes with `originRequest.access`), the two DNS CNAMEs (Cloudflare) | Section 13.3 |
| Access applications `annot-ui`, `annot-mcp`, optional `annot-ci`, and their policies (Cloudflare) | Section 13.3; the AUD tags are outputs to copy into the Helm values |
| Access service tokens, with a **finite duration** (Cloudflare) | The client secret appears in state and is shown once: keep the state in a private, encrypted bucket, or create the tokens in the dashboard and only reference them |
| SSH tunnel and Access application for browser-rendered SSH (Cloudflare) | Section 13.3 |
| Object storage buckets and a scoped user (OVH) | Backup bucket and snapshot bucket, ideally in different failure domains (section 15.2) |

Not in Terraform: the cluster resources (Flux owns them), and the OVH VPS itself, which is ordered by hand. Flux and Terraform do not both manage the same Kubernetes object. The Terraform state lives in the S3-compatible bucket (an S3 backend), and the Cloudflare API token (permissions limited to Access, Tunnel and DNS on the one zone) is a Codespaces or GitHub Actions secret, never in the repository.

### 13.9 Development from an iPad: Codespaces and a devcontainer

There is no local cluster and no Docker on the iPad. Development happens in **GitHub Codespaces** opened in Safari; the previews and tests need only Node and Postgres.

```json
{
  "name": "book-studio",
  "dockerComposeFile": "docker-compose.yml",
  "service": "dev",
  "workspaceFolder": "/workspaces/${localWorkspaceFolderBasename}",
  "features": {
    "ghcr.io/devcontainers/features/node:1": { "version": "22" },
    "ghcr.io/devcontainers/features/kubectl-helm-minikube:1": { "minikube": "none" },
    "ghcr.io/devcontainers/features/github-cli:1": {}
  },
  "postCreateCommand": "bash .devcontainer/install-tools.sh && npm ci",
  "forwardPorts": [3000],
  "portsAttributes": { "3000": { "label": "annot preview", "visibility": "private" } },
  "containerEnv": { "DATABASE_URL": "postgres://annot:annot@db:5432/annot", "AUTH_MODE": "dev" }
}
```

`docker-compose.yml` defines the `dev` service (the devcontainer) and a `db` service (`postgres:16`, a named volume). `install-tools.sh` installs the tools that no feature provides: the `flux` CLI (the project's install script), `sops` and `age` (release binaries), `psql` (the `postgresql-client` package) and `kubeconform` to validate manifests. Contents: Node ≥ 22.18, `kubectl`, `helm`, `flux`, `sops`, `age`, `psql`, `gh`.

Rules of the workflow:

- **Preview.** `npm run dev` listens on port 3000; Codespaces forwards it as a private `https://<codespace>-3000.app.github.dev` URL that Safari opens in another tab (the forwarded URL is reachable only by the signed-in owner when the port is private). Data comes from the local Postgres container, seeded from `example.jsonl` and a fixture book.
- **Authentication in development.** Production has Access in front of it; the preview does not. `AUTH_MODE=dev` makes the app accept a fixed development identity, **only** when `NODE_ENV` is not `production` **and** it listens on loopback or the Codespaces forward. The production image refuses to start without `access.teamDomain` and the audiences, and the chart never sets `AUTH_MODE`. A test asserts both.
- **No cluster access from the iPad.** The Kubernetes API is not reachable from outside. A change reaches the cluster **only by a commit**: push, GitHub Actions builds the image and validates the manifests (`kubeconform`, `helm template`, `flux build` where possible), the release workflow commits the new tag, Flux applies it within its interval. To look at the cluster, open the browser SSH terminal (section 13.3) and use `kubectl` and `flux get` there.
- **Secrets.** `sops --encrypt` works in Codespaces with the public key from `.sops.yaml`; the private key never enters a codespace.
- **Tests that need a database** run against the compose Postgres; the schema check and the example validation (section 16) run in CI with no cluster.
- **Cost control.** Stop or let the codespace time out when idle; keep prebuilds off unless the allowance allows (section 13.10).

### 13.10 Cost

| Item | Cost | Source of the figure |
|---|---|---|
| OVH VPS | About 5 to 10 euros per month (the owner's range; third-party catalogues list roughly 4.5 to 10 euros before VAT, section 13.5) | Owner, to be confirmed on OVH's catalogue |
| Cloudflare Tunnel and Cloudflare Access | Free plan (Access's free tier has a seat limit, which one or two people do not approach; confirm the current limit) | Cloudflare |
| GitHub Codespaces | Within the personal free monthly allowance of core hours and storage, as long as the codespace is stopped when idle | GitHub; confirm the current allowance |
| GitHub Actions, GHCR, GitHub Packages | Within the free allowances for a small private repository; the images are small | GitHub; confirm |
| OVH Object Storage (backups and snapshots) | Small: a few GB at most | OVH, to be priced |
| Domain | Existing, but see the DNS constraint of section 13.3 | |
| OVH managed database (alternative) | Extra, not included in the 5 to 10 euros | OVH, to be priced |

## 14. Authentication and identity

There is **one** way in: Cloudflare Access. It authenticates humans (through an identity provider) and machines (through service tokens) before a request reaches the tunnel. The service trusts nothing it has not verified itself: it validates the Access JWT on every request. There is no GitHub OAuth, no password, no session table and no login page in the service.

### 14.1 Cloudflare Access in front of everything

- **Applications.** `annot-ui` for the UI and the API, `annot-mcp` for the MCP endpoint, and `annot-ci` for the books-repository Action (section 13.3). Each has its own policy and its own **AUD tag**, so a token issued for one application is not valid for another.
- **Humans.** The identity provider is **GitHub**. An *Allow* policy for the owner's GitHub identity only (a single allowlisted account; further people and roles can be added later). After authentication Access sets its own session cookie on the hostname and sends the application token to the origin as the `Cf-Access-Jwt-Assertion` request header.
- **Machines.** *Service Auth* policies for service tokens (section 14.4). A service token has no human identity.
- **Defense in depth.** The service additionally keeps its own allowlist of identities (section 14.3). A mistake in an Access policy (a widened *Allow*) therefore does not let anyone in: an authenticated but unknown identity gets `403`.
- **CSRF.** The browser sends Access's session cookie automatically, so a state-changing request is accepted only if its `Origin` (or `Sec-Fetch-Site`) says same-origin **and** it carries a custom header (`X-Annot-Request: 1`) that a cross-site form cannot set. Pure API clients that authenticate with service-token headers are not affected.
- **CLI.** `annot` authenticates as the owner through `cloudflared access login` for the UI/API hostname (to verify at implementation: the CLI then sends the application token in the header Access accepts for command-line clients), or with a personal service token for scripts.
- **No bypass.** No path is exempt from Access. The books-repository Action authenticates with a service token on the `annot-ci` application (section 10.3).

### 14.2 Validating the Access JWT

Every request is rejected with `401` unless this succeeds. Checking that the header exists is **not** validation, and a tunnel alone does not validate anything ([Application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/), [Validate JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)).

1. Read `Cf-Access-Jwt-Assertion`. Never use the `CF_Authorization` cookie as an alternative, and never read an identity from a plain header such as an email header: a header that Access did not sign proves nothing.
2. Decode the header. `alg` must be `RS256` (reject `none` and every HMAC algorithm). `kid` must be a key in the team's JWKS, fetched from `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`.
3. **JWKS cache.** Cache the key set (for instance one hour). On an unknown `kid`, refetch once, at most once per minute, then fail. Cloudflare rotates the signing key every six weeks and keeps the previous key valid for seven days, so every key in the set is acceptable.
4. Verify the signature, then the claims: `iss` equals `https://<team>.cloudflareaccess.com` exactly; `aud` contains the AUD tag expected **for the route** (below); `exp` and `nbf` hold, with at most 60 seconds of clock skew; `type` is `app` (an `org` token is refused).
5. **Classify the principal** from the claims, not from anything else: with `email` and a non-empty `sub`, it is a **human** (identity-based authentication); with `common_name` and an empty `sub`, it is a **service token** whose client id is `common_name`; anything else is refused.
6. **Route classes.** The hostname decides which AUD is expected: `annot.example.org` expects the UI audience, `mcp-annot.example.org` the MCP audience, and `/api/v1/reconcile` also accepts the CI audience (service token `gh-notify` only). A token whose `aud` belongs to another application is `401` even if the signature is valid. The `Host` header must match a known hostname.
7. Libraries: a maintained JOSE library (for example `jose`, with a remote JWKS and cooldown) rather than hand-written code. Unit tests use a generated key pair and must show each rejection: missing header, bad signature, `alg: none`, wrong `iss`, wrong `aud`, expired, not yet valid, `org` token, unknown `kid`.
8. `cloudflared` also validates the token (**Protect with Access**, section 13.3). That is a second check, not a replacement.

A failure returns `401 {code}` and increments a metric. Logs carry the failure reason, `kid` and `aud`, never the token.

### 14.3 From identity to actor: a configuration allowlist

The service sets `actor` and `on_behalf_of` from the validated principal and **ignores** any `actor` or `on_behalf_of` sent by a client. There is no user table: the mapping is configuration (a ConfigMap in the service repository, applied by Flux, section 13.2), so a change is a reviewed commit.

```yaml
# annot-principals (ConfigMap, not a secret)
humans:                                  # keyed by the email in the Access JWT (lower-case)
  - email: owner@example.org
    actor: { kind: human, id: jrcligny } # id = GitHub login, as in the events
    role: reviewer                       # reviewer | viewer
    mcp_role: ai-writer                  # role of this person's own MCP sessions, if any (below)
service_tokens:                          # keyed by the client id, the JWT's common_name
  - client_id: "<id>.access"
    name: grok-writer
    role: ai-writer                      # ai-reader | ai-judge | ai-writer | notifier
    on_behalf_of: jrcligny               # the human accountable for this token
    model: "<model id recorded in actor.model>"
  - client_id: "<id>.access"
    name: grok-judge
    role: ai-judge
    on_behalf_of: jrcligny
    model: "<model id>"
  - client_id: "<id>.access"
    name: gh-notify
    role: notifier
```

| Principal | `actor` | `on_behalf_of` | `events.principal` |
|---|---|---|---|
| Human on the UI/API hostname | `{kind: human, id: <actor id>}` | absent | the email |
| Service token on the MCP hostname | `{kind: ai, id: <name>, model: <model>}` | `{kind: human, id: <on_behalf_of>}` from the entry | `service-token:<client id>` |
| A human on the **MCP** hostname (Managed OAuth: Grok or another client acting for the person) | `{kind: ai, id: mcp:<person's actor id>, model: <configured or "unknown">}` | `{kind: human, id: <person's actor id>}` | the email |
| The service itself (workers) | `{kind: service, id: annotation-service}` | absent | none |
| `gh-notify` | no event: it can only start `advance_default` | | |

Rules:

- **Everything that arrives on the MCP hostname is an AI action**, even when a human authenticated, because a person using a browser has the UI hostname. The human's email then becomes `on_behalf_of`.
- `on_behalf_of` is **required on every event whose actor is an AI** and **forbidden otherwise** (the schema enforces it).
- The service token is not tied to a person by Cloudflare. "Whose token it is" is the `on_behalf_of` entry of the configuration. It must name a person present in `humans`.
- The key is the **email**, not `sub`: `sub` changes if the person is removed and re-added to the Cloudflare organization. The `sub` is kept in logs for audit only.
- An identity that validates but is not in the allowlist gets `403`. A role that does not allow the operation gets `403`.

### 14.4 Machine principals: service tokens for MCP and CI

- One service token **per role** (`grok-writer`, `grok-judge`, `grok-reader`, `gh-notify`): a leaked token reveals only its role. Policies attach each token to its own application: the CI token is not valid on the MCP application, the MCP tokens are not valid on the UI application.
- Tokens are created with a **finite duration** and rotated before expiry. Cloudflare can send an *Expiring Access Service Token* notification and warns when a secret-scanning partner reports a leaked token; both are enabled. A leaked token is **disabled** in Cloudflare (revoking sessions alone does not prevent new ones while the token is valid; [Service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)). If a rotation changes the client id, the allowlist entry is updated in the same commit.
- Secrets: the client id and secret belong to the client (Grok's MCP configuration; the GitHub repository secrets of the notifier), not to the cluster.
- For a hosted MCP client the secret passes through the provider's infrastructure: use a dedicated token, the lowest role that works (`ai-reader` is enough to try the server), and a short duration.
- Per-principal limits in the app: requests per minute, and write-tool calls per hour.

### 14.5 Authorization matrix

| Operation | Human `reviewer` | Human `viewer` | `ai-reader` | `ai-judge` | `ai-writer` | `notifier` | Service |
|---|---|---|---|---|---|---|---|
| Read annotations, passages, view | ✓ | ✓ | ✓ | ✓ | ✓ | ✗ | ✓ |
| Export (`export.jsonl`, `export_jsonl`) | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✓ |
| `created` | ✓ | ✗ | ✗ | ✗ | ✓ in **v2** (`create_annotation` only; not in the MVP) | ✗ | ✗ |
| `commented`, with or without `verdict` | ✓ | ✗ | ✗ | ✓ | ✓ | ✗ | ✓ (scope-guard notes) |
| `status_changed` | ✓ | ✗ | ✗ | ✗ | ✓ (through `start_batch` only) | ✗ | ✓ (batch start) |
| `resolved` | ✓ (any type, any default-branch SHA) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| `reopened` | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| `triaged` | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| `recategorized` | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| `reanchored` | ✓ (`manual`) | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ |
| Build a batch | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ |
| Run reconcile | ✓ | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ |

### 14.6 Hardening

- **No public listener.** The VPS has no open port; the only way in is the tunnel, and both `cloudflared` and the app validate the Access JWT. The `Host` header must match a known hostname; `X-Forwarded-*` headers are not used for any decision.
- **No webhook endpoint** in the default configuration, hence no HMAC secret and no signature code path to attack. The optional one of section 10.7 B is isolated in its own Deployment.
- Rate limits: Cloudflare rules on the hostnames, and per-principal limits in the app (the AI write paths especially).
- **The AI side is untrusted input.** Annotation bodies, quotes and book text reach the model through MCP and can contain instructions. Tool results are data, the prompt says so (section 11.2), the server enforces permissions regardless of what the model asks, and the model never holds a credential that outranks its role. The write tools validate every argument and re-check state in the transaction.
- No user-supplied URL is ever fetched (no SSRF surface): the only outbound targets are `github.com` (git over SSH), the team domain (JWKS), and the object storage.
- Chapter HTML comes from `render()` of repository Markdown. In app mode the renderer must not emit raw HTML from Markdown, and a Content-Security-Policy applies (section 16.3). The `html` format of `get_passage` is sanitized the same way.
- NetworkPolicies: only `cloudflared` reaches `annot-app`; the app and worker may reach Postgres, GitHub, the team domain and object storage; nothing else reaches Postgres.
- Logs never contain tokens, JWTs, client secrets or private keys. The email in `events.principal` is not exported and not returned by MCP.
- If Cloudflare Access or the tunnel is unavailable, the service is **unreachable**, and that is acceptable. Reconcile requests from the Action also fail until the tunnel is back; recovery is Reconcile now (section 10.5). No emergency bypass is provided.

## 15. Backups, export and archive

### 15.1 Export

JSONL, in the canonical form of section 4.8, produced from a `REPEATABLE READ` snapshot of the events table.

```text
GET /api/v1/export.jsonl?book=<id>&chapter=<piece-id>&status=open&anchor_state=exact&triage=none&category=<id>&since=<ts>
annot export [--book …] [--chapter …] [--status …] [--anchor-state …] [--triage …] [--category …] [--out file]
```

Filters apply to the **annotation**, by its projection at the time of the export, and the export contains **all events** of the matching annotations, so a consumer can replay them. Without filters it exports everything. The same filters, with `status=open`, `anchor_state=exact`, `triage=none` (section 11.1), give the open work for a tool that is not an MCP client; Grok uses MCP instead (section 11.8).1). A manifest header (`X-Export-Manifest` response header, or a sidecar file for snapshots) carries the repository, the filters, the highest `seq`, the processed default-branch SHA, the line count and a SHA-256.

### 15.2 Backups and snapshots

| Layer | What | Where | Frequency | Retention |
|---|---|---|---|---|
| 1. Physical | Base backup plus continuous WAL archiving (CloudNativePG with the Barman Cloud plugin), or, on a small VPS, the nightly `pg_dump` alternative of section 13.5 | S3-compatible object storage, bucket A | Base backup daily; WAL continuously | 30 days; point-in-time recovery (plugin only) |
| 2. Logical | Full JSONL export, plus `manifest.json` (counts, highest `seq`, SHA-256, schema version) | S3-compatible object storage, bucket B | Nightly | 365 days, with versioning or object lock |

The chart and the Terraform speak the **S3 API** (endpoint, bucket, region, credentials): AWS S3, Cloudflare R2, Backblaze B2, Garage, an in-cluster **MinIO**, or any other S3-compatible endpoint are all compatible. **Recommendation: OVHcloud Object Storage** (S3-compatible) for layer 1: the node is already an OVHcloud VPS, latency is low and billing stays in one place. It is a recommendation, not a hard dependency.

The two buckets **should not share a failure domain**. A different provider, or at least a different region (for example GRA and SBG on OVHcloud), is what we want for the nightly JSONL snapshot; a different account is even better. At a minimum, use different buckets with separate credentials. If both live on the same VPS disk as the Postgres `local-path` volume (a MinIO on that disk, for example), a node loss can take the database and both copies of the backups with it, and section 13.5 has nothing to restore from. MinIO is compatible; it must not be the only copy, and it must not sit on the same disk as the database PVC.

Layer 1 restores the database fast. Layer 2 is **readable without Postgres or CloudNativePG** and survives a failure of layer 1. Snapshots are encrypted at rest by the storage; add client-side `age` encryption if the bucket is not in the owner's trust boundary.

**Decision: snapshots live in object storage only**, never as commits in the books repository or in this one. Threads are private; exports change on every comment, which would flood the history; the books repository may be public; and a commit-per-snapshot has no use that an object store with versioning does not already cover. A sample stays in this repository as `example.jsonl` only (section 3.5).

### 15.3 Restore

On a single-node VPS, this is the path after node loss, disk loss or operator error (section 13.5). Merges on the books are not blocked while it runs; they land without being re-anchored until catch-up (section 10.5).

If the node itself is gone, first reprovision the VPS, install k3s and bootstrap Flux with the same age key (section 13.2): the workloads, the tunnel and the secrets come back from the service repository. Then:

1. **Point-in-time recovery (preferred).** Bootstrap a new CloudNativePG `Cluster` from the object store (`bootstrap.recovery`, a target time or the latest consistent state). Wait until the primary is ready. Point `annot-app` and `annot-worker` at the new RW service (the operator issues a new Secret; update the `existingSecret` reference if the name changed). Confirm `/readyz`. Run `annot rebuild-projection` and the comparison of section 4.4. Then run Reconcile now: it advances `processed_sha` if the tip has moved (section 10.5). There is no start-up resync. Check the default-branch triage queue before considering the incident closed: every annotation that needs a decision for commits that landed during the outage should be there.
2. **From a JSONL snapshot (layer 2).** Use this when layer 1 is also gone. `annot import <file>` into an **empty** database: it validates every line against the schema, checks `event_id` uniqueness and `seq` order, inserts with the original `seq`, `recorded_at` and `ts` (the only code path allowed to set them), then rebuilds the projection and compares the highest `seq` and counts with the manifest. Then run Reconcile now as above (`processed_sha` versus the default-branch tip). Events written after the snapshot are lost (RPO = the snapshot interval, up to 24 hours).
3. **Drill.** Restore the latest snapshot into a scratch database each quarter, and run `annot rebuild-projection` plus the test of section 4.4 on it. Once a year, also rehearse a CNPG recovery from bucket A, including the `/readyz`, reconciliation and triage-queue checks.

## 16. Tooling and code gaps

### 16.1 Already on `feat/reader` (`tools/reader`)

| Function | Role |
|---|---|
| `render(markdown, options)` | Shared rendering for the site and the reading view, with the source map |
| `rangeToBlockOffsets`, `blockOffsetsToRange` (`client/anchor.js`) | DOM range ↔ block offsets |
| `renderedRangeToSource`, `sourceRangeToRendered` (`src/sourcemap.ts`) | Block offsets ↔ source range (UTF-16 and code points) |
| `normalizeSource` (`src/text.ts`) | Normalization of section 5.2 |
| `getCategories`, `resolveCategories`, `loadBaseCategories`, `loadBookCategories` (`src/categories.ts`) | Resolved category list |
| `PROTECTED_CATEGORIES` (`src/categories.ts`) | `['structure', 'fact_check', 'example']` |
| `npm run check` (`src/cli/check.ts`) | README ↔ `book.yml`, glossary, category file validity |
| `/<book>/<piece>/page.json`, `/<book>/categories.json` | Static endpoints (reader SPEC §2.4) |

### 16.2 To build

All of the following is built in this repository (`jrcligny/book-studio`, section 3.5). Reader library work listed in section 16.3 is done in `packages/reader` once the code has moved, and until then in `tools/reader` of `jrcligny/ai-generated-books`.

| Piece | Content |
|---|---|
| Service (`annot-app`, `annot-worker`) | API, reconcile job queue, write path (section 4.5), re-anchoring library (section 9), advance (section 10), Access JWT validation and principal mapping (section 14), export and import. Depends on the published reader package (reader SPEC §14) |
| MCP server | Streamable HTTP endpoint and the tools of section 11.8. Built with the official MCP TypeScript SDK, in the same process as `annot-app` |
| Re-anchoring library | Pure functions `reanchor(oldText, newText, anchor, options)`, usable by the service and by tests. Libraries: diff-match-patch, a ULID implementation, a JSON Schema draft 2020-12 validator. Lives in the service repository, not in `tools/reader` |
| Reader app mode | Capture form, highlights, triage queue, `ref` handling (reader SPEC §12). Islands may be built in the service, on top of the package; the library contract does not include the UI |
| `annot` CLI | A client of the API |
| Helm chart, Flux manifests, devcontainer, Terraform of this stack, SQL migrations | Sections 13.2, 13.8 and 13.9 |

CLI, as a client of the API:

| Command | Effect |
|---|---|
| `annot login` | Signs in through Cloudflare Access (section 14.1) |
| `annot add` | Creates an annotation from a selection (file, positions); the service computes quote, context, `heading_path`, `base_sha` |
| `annot comment`, `annot resolve`, `annot reopen`, `annot recategorize` | The matching event |
| `annot list` | The projection, filterable by book, chapter, category, status, triage |
| `annot triage` | Lists annotations awaiting triage, shows a zone diff, records `keep`, `modify` or `resolve` (section 9.7) |
| `annot reconcile` | Runs `advance_default` if the tip has moved (section 10.4) |
| `annot batch`, `annot prompt` | Build a batch and the prompt of section 11.2 |
| `annot apply` | Posts the results of an AI run (section 11.4) |
| `annot export`, `annot import`, `annot rebuild-projection`, `annot recurrence` | Sections 15 and 12 |

Gone from the previous design: `annot sync` (nothing to merge), `annot check` and `annot evaluate` (there is no required check run; `annot reconcile` and `annot triage` cover the current loop), and `annot reanchor` as a journal writer (a service job; a manual re-anchoring is an API call).

### 16.3 Gaps in `tools/reader` at `feat/reader` (`73abfd0`)

The reader specification is [`../reader/SPEC.md`](../reader/SPEC.md) (§12, §13 and §14). The **code** still lives in `jrcligny/ai-generated-books` (`tools/reader` on `feat/reader`, at `73abfd0` for the gaps below) until it moves to `packages/reader` (decision D19). Those gaps are closed in `packages/reader` after the move (and, if a gap must be fixed sooner, in the books repository, without adding the rejected categories below):

1. **Obsolete journal checks.** `checkAnnotationCategories` (`src/categories.ts`) reads `<book>/.annotations/*.jsonl` and compares with `git show <ref>:<path>`; `src/cli/check.ts` has `--base` and `READER_BASE_REF`; `ci/reader.yml` computes and passes the base ref. None applies any more: remove them, keep the static category checks. Do not export `checkAnnotationCategories` in the published package (reader SPEC §14).
2. **No app target.** Only the static Astro build exists. App mode (Astro with the Node adapter, `ref` support, dynamic `page.json` and `categories.json`, identity display from `/api/v1/whoami`) is to build, if the UI stays in this package; otherwise it is built in the service on top of the library.
3. **Loaders read a directory.** `listBooks`, `loadBook`, `getCategories` and `buildSiteModel` take a working directory. The service can call them on a `git archive` extract of a SHA or tree without change; a cleaner API would take a file-reader function, or the `resolveCategories(base, book)` function on parsed YAML, so no extraction is needed. That file-reader form should be part of the published contract once it exists.
4. **No annotation UI.** Capture form, highlight layer (`sourceRangeToRendered`), thread panel, triage queue with the diff view, pull request context. None exists.
5. **`page.json` is a static file** next to each page. The service must produce it per `ref`, and cache it by blob SHA and reader version.
6. **Raw HTML.** Check that `render()` cannot emit raw HTML from Markdown in app mode (section 14.6), and add a Content-Security-Policy.
7. **The package is not published yet.** `package.json` is private, named `@ai-generated-books/reader`, and lists the site's dependencies. Publishing (reader SPEC §14) needs a library-only export, a GitHub Packages release workflow, `loadBookCategories` on the package's public entry, and a documented semver policy. The re-anchoring library, ULID generation and JSON Schema validation are not gaps in the reader: they belong in this repository.
8. **Rejected per-book categories.** `workshop`, `listing` and `math` on `feat/reader` are not part of any book's list (section 6.1). Remove them when the reader code moves to `packages/reader`. Do not edit `ai-generated-books` for that in this documentation pass.

## 17. Decisions recorded

The items that were open in the previous revision are recorded here and applied in the body of this specification. Nothing in this section remains to be answered for the annotation module.

1. **Grok MCP authentication.** First deployment uses the Access service token (`CF-Access-Client-Id` / `CF-Access-Client-Secret` headers). A real Grok session (and every Grok surface the owner uses) is the test that confirms or revises that choice. A header-translating gateway is a contingency only, not built up front (section 11.8).
2. **Merge detection.** A GitHub Action in `ai-generated-books`, on push to the default branch, calls `POST /api/v1/reconcile` through Access (service token `gh-notify`). **No polling at all**, not even as a fallback. The only safeguard for a lost notification is the manual **Reconcile now** button, which fetches the default-branch head on demand and shows it next to the last processed SHA. No start-up resync, and no Action retry is required (section 10).
3. **Postgres.** CloudNativePG on the VPS (section 13.5, decision D20).
4. **GitHub credential.** A read-only deploy key on the books repository, used to fetch on reconcile (section 10.1).
5. **Image updates.** Flux image automation (`ImageRepository`, `ImagePolicy`, `ImageUpdateAutomation`) with a write deploy key scoped to `jrcligny/book-studio`. One repository (section 3.5, decision D14).
6. **Break-glass.** Cloudflare's browser-rendered SSH terminal; the OVH console as last resort (section 13.3).
7. **Identity provider and people.** Access uses GitHub as the identity provider. The owner is the only allowlisted human; further people and roles can be added later (section 14, decision D18).
8. **`create_annotation` via MCP** is a **v2** tool, not in the MVP. Those annotations are flagged as AI-created (`actor.kind` is `ai`, with `on_behalf_of`) (sections 6.5 and 11.8).
9. **Process model.** Astro SSR and the API run in one service (`annot-app` in `modules/annotation`).
10. **No annotations on pull-request-only text.** Section 10.2. Section 10.7 stays a possible later shape, not a plan.
11. **Section 9.8 exception** (`triage_skip: ai_batch`) is **kept**.
12. **Recategorization.** A dedicated `recategorized` event exists for changes outside triage (sections 4.3 and 7.3; schema and `example.jsonl`).
13. **Privacy.** Sending passages, comments and annotation bodies to the AI provider is acceptable. There is no administrative redaction feature (section 11.8).
14. **Snapshots** live in object storage only, never as commits in a git repository (section 15.2).
15. **Thresholds** (`FUZZY_ACCEPT = 0.75`, `AMBIGUITY_DELTA = 0.05`, the 3-line / 200-code-point context, the 80-code-point scope-guard tolerance) are starting values, to be calibrated on the first annotated chapters (section 9.2).
16. **`book` and `cross_chapter` scopes** are always split by a human. There is no automatic rewrite of those scopes in v2 or later (sections 5.4 and 11.1).
17. **Only chapter files are annotatable**, not `PLAN.md`, `STYLE.md` or `README.md`. The schema and the service enforce the path (section 5.4).
18. **Categories `workshop`, `listing` and `math` are rejected.** They must be removed from the reader tree when the code moves to `packages/reader`. This pass does not modify `ai-generated-books` (section 6.1).
19. **Workflow file.** The reconcile workflow is copied into `ai-generated-books` by the owner, by hand: the token used to push book work has no `workflow` scope (section 10.3). Workflows that will live in `book-studio` (image build, reader package release) are committed here.
20. **The reader code moves to `packages/reader` in this repository** (decision D19, section 3.5). Books, category files, hand-written cheat-sheet sources and the GitHub Pages site stay in `ai-generated-books`.

Recorded on 2026-12-08:

21. **A merge never resolves annotations** (decision D21). Merging a pull request on the books repository never resolves annotations automatically. The owner always validates resolution in book-studio; the triage queue and the verdicts-to-validate view stay the primary validation surface; the AI never marks an annotation resolved. Annotation discussion lives in the annotation's thread, which may link the related pull request with optional `pr_url` and/or PR number (`pr`) on a verdict (`record_verdict`) and on a human comment. Pull-request review comments are not synced, and the service never writes to GitHub. The existing merge Action that calls `POST /api/v1/reconcile` (through Access, no polling, manual Reconcile now) may include PR metadata — PR number, merge SHA, `merged_by` — taken from the Action's `GITHUB_TOKEN` context, only so the queue can show “PR #N merged” next to the linked annotations and verdicts. That metadata does not change annotation status. The service still never reads pull-request text (sections 8.2, 10.3, 11.6).


Resolved earlier, and still in force: GitHub OAuth, the collaborator check and a GitHub App for the annotation module (replaced by Cloudflare Access, a configuration allowlist and a read-only deploy key); Traefik, cert-manager for ingress, Let's Encrypt and ports 80 and 443 (replaced by a Cloudflare Tunnel with a deny-all firewall); webhooks as the trigger (now a GitHub Action through Access, not a poller and not a webhook); JSONL as the AI's input (replaced by MCP); where the stack runs (OVH VPS with single-node k3s, CloudNativePG on the VPS); one repository for the app, chart and Flux manifests; SOPS and age for secrets; the DNS zone of an existing OVH domain moves to Cloudflare (section 13.3); both VPS sizes stay in the spec, with 8 GB and full CloudNativePG backups recommended and 4 GB plus a nightly `pg_dump` as the fallback (section 13.5); an AI never resolves, triages or reopens — it only proposes a verdict, optionally with a SHA, and a human validates it (section 11.6); this repository is `jrcligny/book-studio` (packages, an annotation module, export add-ons, and a later translation module) and owns the specifications, the event schema and, by decision, the reader code in `packages/reader`; question 21 (manual translation) is a sibling module in this repository, `modules/translation`, specified in [`docs/translation/DESIGN.md`](../translation/DESIGN.md), built after the reader, the annotation MVP and the export add-ons; annotations on translated files use a file path and do not couple the two modules (section 3.6).

Also resolved earlier: the capture UI (reading view of the reader, with the DOM `Range` converted by `rangeToBlockOffsets` and `renderedRangeToSource`, section 5.2); "CI writes" and "protected branch token" (the service writes to its own database, not to the repository); "privacy of threads" (threads are in the database, behind Access); the service in its own repository and the reader as a versioned package (section 3.5); the S3-compatible object storage stays provider-agnostic, with OVH Object Storage recommended (section 15.2); no required check run, no pull request dry-run and no staged decisions (section 10); anchors are content-based hunks, `TextPositionSelector` an optional hint (section 5.1).

## Appendix A. Reading the example

[`example.jsonl`](example.jsonl) is a sample **export** (section 4.8): the lines of the events table for four annotations on `fondamentaux-machine-learning/03-ch02.md`, in `seq` order, with `seq` and `recorded_at` added. It uses the chapter's real quotes and positions at commit `60457ca`. Later SHAs, pull request number 12 and the service's SHAs are fictitious. It replaces the former journal sample (`.annotations/03-ch02.jsonl`): that file no longer exists in any repository.

Quotes (`exact`, `prefix`, `suffix`) are French because they are copied from the book. Annotation comments (`body`, `acceptance_criteria`, `suggested_text`, thread replies) are also in French on purpose: they are editorial content addressed to a French-speaking author and passed to a model that writes French. Field names, enum values and category ids are English.

| seq | Event | What it shows |
|---|---|---|
| 1 | `created` A, `style`, `replace` | Wrong agreement (« aucun des deux » for feminine « variables »), `suggested_text` |
| 2 | `created` B, `clarify`, `rewrite` | Opaque metaphor, `acceptance_criteria`, `style_rule` |
| 3 | `created` C, `section` scope, `example` | A remark that does not fit a passage |
| 4 | `created` D, `passage`, in the same encadré as B | A neighbouring sentence, not in the batch |
| 5-6 | `status_changed` A and B → `in_progress` | Start of a batch (`batch_id`), written by `start_batch` for the AI principal. Every event of an AI carries `on_behalf_of` (here the owner, whose Access identity owns the service token, section 14.3) |
| 7-8 | `commented` by the AI writer | `addressed` verdicts through `record_verdict`, batch `commit_sha` (informational), `on_behalf_of` |
| 9 | `commented` by the judge on B | `partially_addressed`: the criterion is not met. The judge is another principal (role `ai-judge`) and cannot resolve |
| 10 | Human `commented`, `reply_to` | Reply to the judge |
| 11 | `status_changed` B → `open` | Back to the next batch |
| 12 | `reanchored` B by the service, `drifted`, `fuzzy`, 0.78, `needs_triage: false`, `triage_skip: ai_batch` | Written at merge by `advance_default`. The quote changed with the partial rewrite; triage is skipped because this is the annotation the AI batch addressed (section 9.8) |
| 13 | `reanchored` C, `exact`, `surrounding: changed`, `needs_triage: false` | The section body changed, but the heading path and the file did not; a section-scoped remark is not triaged on ordinary body edits |
| 14 | `reanchored` D, `exact`, `surrounding: changed`, `needs_triage: true` | The quote is intact, but the enclosing block was rewritten; a passage-scoped remark is triaged |
| 15 | `triaged` D, `decision: keep` | After the merge has landed and D was put in the triage queue: the human keeps the remark on the new block, with `base_sha` = the default-branch (merge) commit |
| 16 | `commented` by the AI writer on A, `addressed`, with `proposed_resolved_in_sha`, `pr: 12` and `pr_url` | After the merge has landed, a new verdict proposes the merge commit as the resolution SHA and links pull request 12. Status is unchanged. The proposal appears in the "verdicts to validate" view, which may show “PR #12 merged” if the reconcile notification carried that metadata (sections 10.3 and 11.6). The merge itself does not resolve the annotation (D21) |
| 17 | `resolved` A by the **human**, `fixed`, `pr: 12` | The human accepts the proposal in the UI. `resolved_in_sha` is the merge commit (the proposed SHA, which also matches `Annotation-Ids`); `pr` is an optional pointer. There is no `pending` placeholder and no `resolution_recorded` event |
| 18 | `reanchored` B, `manual`, `exact` | Human confirmation of the new selector after the merge, not a `triaged` event, because triage was not requested |
| 19 | `recategorized` D, `style` → `consistency` | A category change outside triage, after D has been kept |

Rows 12–19 are the post-merge sequence on the default branch: the service re-anchors, the human triages D, the AI proposes a resolution SHA for A, the human accepts it, and D is recategorised. `seq` is the order. The categories used (`style`, `clarify`, `example`, `consistency`) belong to the base list, so they are valid for every book.

## 18. Implementation notes (annotation MVP)

These defaults were taken where the specification left a gap, or where the schema and a SQL snippet disagreed. They are what the code does.

1. The `events.type` check includes `recategorized`. The snippet previously listed in §4.2 omitted it; §4.3 and the JSON Schema already defined the type. The snippet in §4.2 now matches the migration.
2. There is no `anchor_state` value `ambiguous`. An ambiguous match is stored as `anchor_state: drifted` and `method: ambiguous`. Competing places are recomputed when the passage is read; they are not a field on the event (the schema rejects unknown properties).
3. Dismissing a verdict is a human `commented` event with `reply_to` set to the verdict's `event_id`. The verdicts view hides an annotation once a human has commented, changed its status, triaged it or resolved it after the latest verdict. No new event type was added.
4. `POST /api/v1/reconcile` runs `advance_default` in the request, under `pg_try_advisory_xact_lock`. There is no separate worker in this MVP and no GitHub polling. `ANNOT_INLINE_JOBS=0` is reserved and does not start a worker yet.
5. `AUTH_MODE=dev` is accepted only when `NODE_ENV` is not `production`. The dev role comes from `X-Annot-Dev-Role` (default `reviewer` on the UI, `ai-writer` on `/mcp`). Human state-changing requests require `X-Annot-Request: 1`. The `Origin` host must match the `Host` header or the request URL host, so `localhost` and `127.0.0.1` both work.
6. Before the first reconcile, capture uses the local default-branch tip. `processed_sha` stays null until Reconcile now or the Action. The first reconcile records that tip and does not re-anchor.
7. The reader package name is `@jrcligny/reader`. It is not published in this MVP.
8. `anchor_method`, `anchor_score` and `surrounding` are columns on the projection so the UI can filter them. They are rebuilt from events.
9. A stored prefix and suffix must match in full. They are already shortened at capture when the quote sits at the edge of the file.
10. Search in the annotation app is a server-side substring match on the remark, the suggestion and the category. It is not Pagefind.
11. The books checkout is `BOOKS_PATH`. `BOOKS_REMOTE`, `BOOKS_DEPLOY_KEY` and `BOOKS_KNOWN_HOSTS` are optional; with no remote, reconcile reads the local branch tip.
12. `annot import` is not implemented. An import, when it is, validates the schema and does not re-check that the sample SHAs exist in the mirror (Appendix A uses fictitious SHAs).
13. The scope guard of §11.7 (80 non-whitespace code points, protected categories) is not implemented yet. Category removal is reported on `repo_state.category_alert` after reconcile.
14. Chrome does not use green. Category colours from the book are unchanged. The fixture's example colour is amber (`#b45309`). The annotation stylesheet recolours the reader's key and tip callouts away from green; `packages/reader` itself is unchanged.
15. Workflow files live in `deploy/workflows/` until the owner copies them. Nothing is written under `.github/workflows`.
