# Reader: specification

Behavioral requirements that stay in sync with `packages/reader` are in [openspec/specs/reader](../../openspec/specs/reader/spec.md). This document remains the architecture and the package contract. Export-addon behavior is in [openspec/specs/exports](../../openspec/specs/exports/spec.md).

Status: this document is the specification of the reader and lives in `jrcligny/book-studio`. The code now lives in this repository as `packages/reader` (`@jrcligny/reader`), ported from [`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books) `tools/reader` on `feat/reader` ([PR #22](https://github.com/jrcligny/ai-generated-books/pull/22)). The journal checks (`checkAnnotationCategories`, `--base`, `READER_BASE_REF`) were removed on the move and are not part of the public entry. `loadBookCategories` is exported. Section 12's app mode is the annotation service in `modules/annotation`, which renders with this package. Section 15 (export add-ons) is still planned. The books repository is not edited by this move: rejected categories `workshop`, `listing` and `math` remain there until the owner removes them.

**Decision (2026-12-07):** the code moves to `packages/reader` in this repository, so the specification and the implementation stay together (annotation SPEC §3.5, decision D19). Until the move is done, a change of the code or of this spec must be made with the other in mind, in two pull requests. When the code moves, the rejected per-book categories `workshop`, `listing` and `math` are removed from that tree (annotation SPEC §6.1); this pass does not modify `ai-generated-books`.

The reader is the shared core of the `book-studio` monorepo (README, annotation SPEC §3.5). The annotation module, the later translation module and the export add-ons all consume it as a versioned package (section 14). They do not add Markdown parsers of their own. The annotation service is specified in [`../annotations/SPEC.md`](../annotations/SPEC.md), referred to below as **the annotation SPEC**. This document does not restate it. Annotations are **not stored in the books repository**: the reader holds no annotation data.

Language rule: everything outside the books is in English (site chrome, labels, `aria-label`s, messages, comments, documentation, YAML keys and descriptions). Book content (chapters, glossaries, titles, callout labels) stays in the book language (French) and is never translated by the reader.

## 1. Goals

1. One renderer, `render(md) → { html, sourceMap }`, shared by the static site, the annotation app (section 12) and the export add-ons (section 15).
2. Every displayed character of an annotatable block maps back to a character of the `.md` source, so annotations anchor to the Markdown (annotation SPEC §5.2).
3. A static site on GitHub Pages: per-book contents, sidebar, previous / next, breadcrumb, glossary tooltips, cross-reference links, full-text search, light and dark themes, and (planned) download links for export artifacts.
4. Nothing is written to the chapters. Generated files are limited to the glossary page (from `glossary.yml`) and the initial configuration files (`init-*`). PDF and cheat-sheet artifacts are produced by add-ons in CI, not by this renderer writing into the book tree.

## 2. Architecture

| Layer | Location | Technology | Role |
|---|---|---|---|
| Renderer | `src/render.ts`, `src/sourcemap.ts`, `src/text.ts` | unified (remark-parse, remark-gfm, remark-rehype, custom hast transforms, rehype-stringify), github-slugger | Pure function, no disk access, runs in Node and the browser |
| Loaders | `src/books.ts`, `src/glossary.ts`, `src/categories.ts` | yaml | Read the configuration files of section 4 |
| Site model | `src/site/model.ts` | — | `buildSiteModel({ root, base, repo, branch })`: renders every written piece once, computes URLs, previous / next, navigation tree, tooltip data, categories, statistics and broken cross-references. Framework-free, cached per options |
| Site | `web/` (Astro `srcDir`), `astro.config.mjs` | Astro 7 (static output), React 19 islands, Tailwind CSS 4, shadcn/ui (Radix), Pagefind, Mermaid | Pages, endpoints, chrome |
| Annotation helpers | `client/anchor.js`, `/assets/sourcemap.js` | Plain ES modules | DOM range ↔ block offsets ↔ source range |
| Annotation app (planned) | `modules/annotation` in `book-studio` (not built) | Astro SSR (Node adapter), same components, React islands | Reading view of the annotation module, section 12 |
| CLI | `src/cli/*.ts` | Node ≥ 22.18 (type stripping) | `check`, `report`, `gen-glossary`, `init-books`, `init-glossary` |
| Export add-ons (planned) | `addons/pdf`, `addons/cheatsheet` in `book-studio` | Shared `render()`, add-on CSS / Puppeteer | Artifact producers; they do not parse Markdown themselves (section 15) |

### 2.1 Why Astro with React islands

- The chapter HTML is static and must stay byte-identical to the output of `render()`: the source map counts the `textContent` of its blocks. Astro injects it with `set:html` and never hydrates it. A React single-page app would render the article through React, which risks touching the annotatable markup and needs client-side routing on GitHub Pages.
- Only the chrome needs interactivity, and shadcn/ui components are React: Astro hydrates them as islands (`client:load`, `client:idle`).
- Astro produces a plain static `dist/` with a configurable `base`, which GitHub Pages serves as is. shadcn/ui supports Astro officially (`components.json`, `@/` alias).

### 2.2 Components

shadcn/ui components live in `web/components/ui/` and are added with the shadcn CLI (`npx shadcn add <name>`, configuration in `components.json`, style `radix-nova`, base color neutral). The reader chrome in `web/components/reader/` composes them:

| Component | shadcn/ui parts | Hydration | Behaviour |
|---|---|---|---|
| `SiteHeader` | Sheet, Button, ScrollArea | `client:load` | Sticky header: menu button (below `lg`) opening a left Sheet with `NavTree`, site title, `SearchDialog`, `ThemeToggle` |
| `SideNav` | ScrollArea | `client:load` | Desktop sidebar (`lg` and up), sticky, scrolls the current item into view |
| `NavTree` | Collapsible | (inside the above) | Books › parts › pieces. The current book and part start open; the current page has `aria-current="page"` and an accent background; planned pieces are greyed, not links, labelled "planned". Titles carry `lang` of the book |
| `ThemeToggle` | DropdownMenu, Button | `client:load` | Light / Dark / System, see section 8 |
| `SearchDialog` | Command (cmdk) in CommandDialog, Button | `client:load` | `Ctrl K` / `⌘ K` or the header button; loads `<base>pagefind/pagefind.js` on first open; results show title, book and excerpt; "not available" message when the index is missing |
| `SiteBreadcrumb` | Breadcrumb | static | Books › book › part › piece |
| `Pager` | Button (`asChild`, outline) | static | Previous / next with the target piece title, at the top and bottom of each page; Contents link at the ends of a book |
| `GlossaryPopover` | Popover with a virtual anchor | `client:idle` | Tooltip for `a.gloss` links, see section 6.4 |
| Downloads (planned) | Button or link in the book and chapter chrome | static | “Download PDF”, “Cheat sheet” (and later other artifacts) when `book.yml` declares `exports:` (section 15). The files are CI artifacts of `ai-generated-books`, not generated by the Pages build. |

Layout: `web/layouts/Reader.astro`. Pages: `web/pages/index.astro` (home, from the root `README.md`), `web/pages/[book]/index.astro` (book home, from the book `README.md`, "Start reading" button), `web/pages/[book]/[chapter]/index.astro` (a piece).

### 2.3 Page structure

```html
<html lang="en">                       <!-- chrome language -->
  <head> … inline theme script (section 8) … </head>
  <body data-base data-book data-chapter>
    <header>…</header>  <aside>…</aside>
    <main id="content">
      <nav aria-label="Breadcrumb">…</nav>  <nav class="pager">…</nav>
      <article id="text" lang="fr" data-annotatable data-source="<book>/<file>.md"
               data-book data-chapter data-pagefind-body class="reader-prose prose …">
        … output of render(), unchanged …
      </article>
      <nav class="pager">…</nav>  <footer>View source on GitHub · Source map</footer>
    </main>
  </body>
</html>
```

Book content inside the chrome (titles in the navigation, breadcrumb, pager, search results, tooltips) carries `lang` of the book.

### 2.4 Endpoints

| URL (under the base path) | Content |
|---|---|
| `<book>/<piece>/page.json` | `{ book, chapter, source, title, headings, sourceMap }` |
| `<book>/glossary.json` | Tooltip data: `{ [entryId]: { term, en, definition, introduced, url, def: { url, title } \| null, see } }` (HTML strings) |
| `<book>/categories.json` | Resolved annotation categories of the book (section 4.6). In app mode, also served dynamically at a `ref` (section 12.3) |
| `assets/sourcemap.js` | `src/sourcemap.ts` with types stripped (`node:module` `stripTypeScriptTypes`) |
| `assets/anchor.js` | `client/anchor.js` |
| `pagefind/` | Search index (`pagefind --site dist --force-language fr`, only `[data-pagefind-body]`) |

## 3. URLs

- Base path: `READER_BASE` (default `/ai-generated-books/`), site origin `READER_SITE` (default `https://jrcligny.github.io`). Trailing slashes always, one `index.html` per directory.
- Home `/`, book `/<book>/`, piece `/<book>/<id>/` where `<id>` is the piece id of `book.yml`. Default ids, by role: `preface`, `part-1` (part opening), `chapter-4`, `conclusion`, `appendix-a`, `glossary`, else the slug of the title.
- An id is the URL: renaming it changes the URL; renaming a file does not (add the former name to `aliases`).
- Links between Markdown files (`NN-x.md#anchor`, including former names in `aliases`) are rewritten to the absolute page URL. Links to other repository files (`STYLE.md`, `PLAN.md`) go to `https://github.com/<repo>/blob/<branch>/<path>`. External links are kept.
- Heading anchors are those of github.com (github-slugger, duplicates suffixed `-1`, `-2`). Caption anchors: `#figure-2-1`, `#table-7-1`, `#example-3-1` (section 6.5).

## 4. Configuration files

All files are YAML. Keys and comments are in English; titles, terms and labels of the books stay in French. Unknown keys are ignored.

### 4.1 `books.yml` (repository root)

```yaml
books:
  - id: fondamentaux-machine-learning   # URL segment, stable
    title: Fondamentaux du Machine Learning
    lang: fr                            # BCP 47; default fr
    status: in-progress                 # complete | in-progress
    dir: fondamentaux-machine-learning  # folder, relative to the root
    style: STYLE.md                     # optional, style guide of the book
```

When absent: every folder with a `README.md` and `NN-*.md` files is a book (`init-books` writes the file).

### 4.2 `<book>/book.yml`

```yaml
caption_style: dot          # dot ("Figure 2-1. Title") | dash ("Figure 2-1 — Title")
parts:
  - id: front-matter        # front-matter | part-N | back-matter | planned
    title: null             # section title from the README (book language); null for front matter
    chapters:
      - id: chapter-2       # URL slug (section 3)
        file: 03-ch02.md    # relative to the book folder (future name when planned)
        number: 2           # chapter: integer; part: integer; appendix: letter
        title: "Chapitre 2. La régression linéaire : une somme pondérée"
        status: written     # written | planned
        aliases: []         # former file names
```

When absent: the structure is read from the book `README.md` (contents lists, and the « À venir » table for planned pieces, placed before the back matter). `npm run check` fails when `book.yml` and the README disagree on the sequence of pieces (file, title, status), when a `written` file is missing, on an invalid status, or on duplicate ids. `id` and `aliases` are free.

**`exports` (planned).** A book that should produce artifacts declares an `exports:` block in this file (format in [`../exports/DESIGN.md`](../exports/DESIGN.md)). Absent means no download links in the chrome and no export artifacts for that book. The reader does not run the add-ons; CI in `ai-generated-books` does.

### 4.3 `<book>/glossary.yml`

Source of truth of the glossary. The glossary page (`file`) is generated from it by `npm run gen-glossary`; `npm run check` fails when they differ.

```yaml
schema: 1
file: 25-glossaire.md         # generated page
preamble: |                   # Markdown before the table (title, introduction, caption)
header: [Terme français, Terme anglais, Définition, Chapitre]
entries:
  - id: définition-doutil     # slug of the term; anchor on the glossary page
    term: définition d'outil  # table columns, raw Markdown, book language
    en: "*tool definition*"
    definition: Nom, description et paramètres d'un outil…
    introduced: chap. 4
    forms: [définitions d'outils]   # variants matched in the text (plain text)
    aliases: []                     # other names, matched case-sensitively
    case_sensitive: false           # true for acronyms and proper nouns
    link: auto                      # auto | first | never
    see: null                       # "→ voir" redirect: id of the target entry
postamble: |                  # Markdown after the table (notes, English-French index)
```

`init-glossary` filled `forms` with the plurals actually used in the book, `case_sensitive` for acronyms, `see` for « → voir » rows, and `link: first` for very common words (modèle, agent, outil, contexte, tour, cycle, exemple, variable, lot, cible, guide, prédiction, coût).

### 4.4 `<book>/reader.yml` (optional)

```yaml
glossary_link_density: chapter   # chapter | section | all | none
crossrefs: true                  # link textual cross-references
callouts:                        # bold callout label (book language) → type; merged with the defaults
  Point clé: key
```

Default callouts: `Point clé` → key, `Attention` / `Warning` → warning, `Note` → note, `Tip` → tip, `Sur le terrain` → field, `Pour aller plus loin` → further, `Zone d'incertitude` / `Attention — Zone d'incertitude` → uncertain, `Encadré` → sidebar.

### 4.5 `annotations/categories.base.yml`

Base annotation categories. Fields, base list and rules: annotation SPEC §6.1. **Where the files live:** the base list and the per-book files stay in the repository, next to the book they configure. They are book configuration, reviewed in pull requests and versioned with the text, not annotation data: the annotation service reads them at a git ref and never writes them (annotation SPEC §6.1). Summary of the fields as read by `src/categories.ts`:

| Field | Required | Rule |
|---|---|---|
| `id` | yes | `^[a-z][a-z0-9_]*$`, English, stable |
| `label` | yes | English label shown in the UI |
| `label_fr` | no | French label |
| `color` | yes | Hex color |
| `default_action` | yes | Action of annotation SPEC §6.2 |
| `description` | no | When to use the category, in English |
| `deprecated` | no | `true`: valid for existing events, refused for new `created` events |

### 4.6 `<book>/annotation-categories.yml` (optional)

```yaml
extends: base            # base | none
add:
  - { id: math, label: Formula or calculation, label_fr: Formule ou calcul, color: "#4f46e5", default_action: verify }
remove: [cut]
override:
  style: { label: O'Reilly style }
```

`resolveCategories(base, book)`:

1. Start from the base list, or an empty list with `extends: none`. Any other `extends` value is an error.
2. `remove`: unknown id → error; `structure`, `fact_check` or `example` → error (protected, `PROTECTED_CATEGORIES`).
3. `override`: any field except `id`; unknown or removed id → error.
4. `add`: needs `id`, `label`, `color`, `default_action`; invalid or existing id → error.
5. The result must contain `structure`, `fact_check` and `example` (with `extends: none`, add them back).

`getCategories(bookId, root)` returns the resolved list; without the book file, the base list. Whether an event uses a category of the book's list, or a retired one, is checked by the annotation service when it writes the event, with an alert in the app after a default-branch advance if a used category was removed (annotation SPEC §6.1, §10.4); the reader checks only the files. Current per-book additions (proposals): `workshop` (construire-agent-conversationnel), `listing` (construire-coding-agent), `math` (fondamentaux-machine-learning).

## 5. Source map

### 5.1 Source normalisation

`normalizeSource(md)`: CRLF and CR → LF, then Unicode NFC. All positions refer to the normalised source. The rendering never changes the source text.

### 5.2 Blocks

- Annotatable blocks are the leaf blocks: `p`, `h1`–`h6`, `td`, `th`, `pre`, and `span.li-text` wrapping the inline content of a list item (nested lists stay outside it). Blocks never nest.
- Each block carries `data-sid="b<N>"` (unique in the page) and `data-src="<start>-<end>"` (UTF-16 range of the block in the source).
- Elements added by the renderer (heading anchor links, Mermaid SVG container) carry `data-generated` and contain no text inside a block. Glossary links and cross-references wrap source text without changing it. CSS adds no generated content inside blocks.

### 5.3 Format

```jsonc
{
  "version": 1,
  "source": "<book>/<file>.md",
  "unit": "utf16",
  "length": 18234,                       // length of the normalised source
  "blocks": [
    { "sid": "b12", "tag": "p", "start": 2100, "end": 2480, "length": 371,
      "runs": [[0, 2100, 55], [55, 2156, 20]] }   // [offset in block textContent, source start, length]
  ]
}
```

Invariant (tested on every page, before and after the Astro build): for every run `[o, s, l]` of a block, `block.textContent.slice(o, o + l) === source.slice(s, s + l)`, and `block.textContent.length === length`. Text without a run (decoded entities, escapes, collapsed whitespace) maps to no source position.

### 5.4 Conversions

- `renderedRangeToSource(map, source, startSid, startOffset, endSid, endOffset)` → `{ start, end, startCp, endCp, exact }`: UTF-16 and code point positions (annotation SPEC §5.2 counts code points) and the quote read from the source. A selection across emphasis includes the Markdown markers.
- `sourceRangeToRendered(map, start, end)` → `[{ sid, start, end }]`, to highlight an annotation.
- `client/anchor.js`: `rangeToBlockOffsets(range)`, `blockOffsetsToRange(root, sid, start, end)`, `pointToBlockOffset(node, offset)`.

## 6. Rendering rules

### 6.1 Markdown

CommonMark + GFM (tables, strikethrough, autolinks, task lists). No raw HTML is rendered from the chapters.

### 6.2 Glossary links

- Matching is done per text node, outside headings, code, existing links, captions, Mermaid sources and the glossary page itself.
- The longest match wins (« grand modèle de langage » over « modèle »), without overlaps or nested links.
- No-break spaces, thin spaces and straight or curly apostrophes are equivalent. Case is ignored unless `case_sensitive`; aliases are always case-sensitive. Accents count. Word boundaries are Unicode letters, digits, `_` and the hyphen: « Meta-Harness » does not contain « harness ».
- Density (`glossary_link_density`): `chapter` (default) links the first occurrence of each entry per page; `section` once per H2 section; `all` every occurrence; `none` disables links. Entry policy: `link: first` links only the first occurrence in the book (in reading order); `link: never` never links.
- `see: <id>`: occurrences link to the target entry.

### 6.3 Definitions

A term defined in the text as `**term** (*english*)` or `*term* (*english*)` gets the anchor `def-<id>` (highlighted when targeted). The tooltip links to this definition ("Defined in") and to the glossary entry.

### 6.4 Tooltips

- One shared Popover (`#gloss-tip`, `role="tooltip"`) anchored virtually on the hovered or focused `a.gloss`; the link itself stays plain HTML in the article.
- Opens on hover and keyboard focus (the link gets `aria-describedby="gloss-tip"`), closes on leave, blur or `Escape`. On touch screens, the first tap opens it, the second follows the link. Without JavaScript, the link leads to the glossary entry.
- Content: term (book language), English term, definition, "Glossary entry", "Defined in: …", "Introduced: …".

### 6.5 Captions

A paragraph made only of an emphasised `Figure|Tableau|Exemple <key>. Title` (or `— Title` with `caption_style: dash`) gets `class="caption caption-<figure|table|example>"` and the id `<figure|table|example>-<key>` in lower case (`table-g-1`).

### 6.6 Textual cross-references

Recognised in the book language and linked when the target piece is written; otherwise left as text:

| Text | Query | Target |
|---|---|---|
| « Chapitre 4 », « chap. 4 », « chapitres 7 et 8 » (lists with `,`, `et`, `à`, `ou`) | `chapter:4` | page of chapter 4 |
| « Figure 2-1 », « Tableau 7-1 », « Exemple 3-1 » | `figure:2-1` … | chapter page + caption anchor; prefix `G` → glossary page, a letter → appendix |
| « partie II » | `part:2` | part opening page |
| « annexe A » | `appendix:a` | appendix page |

A cross-reference inside the current page links to the anchor only. `npm run build` fails if any cross-reference points to a missing anchor.

### 6.7 Callouts

A blockquote whose first paragraph starts with a known bold label (section 4.4, exact or prefix match) gets `class="callout callout-<type>"`.

### 6.8 Mermaid

A ```` ```mermaid ```` block renders as `<div class="mermaid-block"><pre class="mermaid-src" data-sid …>source</pre><div class="mermaid-svg" data-generated></div></div>`. The browser draws the SVG in the generated container (Mermaid, `securityLevel: strict`), hides the source and adds a "Show diagram source" button. The source stays the annotatable block.

## 7. Search

Pagefind indexes only `article[data-pagefind-body]` (book text), with `--force-language fr` because the chrome is English but the content French. Metadata: `title`, `book`. The index is built after Astro (`npm run build`).

## 8. Themes

- Tokens: shadcn/ui CSS variables (oklch) in `web/styles/global.css`, `:root` for light and `.dark` for dark; Tailwind `dark:` variant bound to `.dark`. Reader content styles (`.reader-prose`: links, glossary links, definitions, captions, callouts, Mermaid) have variables for both themes. Key callouts are amber and tip callouts are blue in both themes. Typography: `@tailwindcss/typography` (`prose`, `dark:prose-invert`).
- Choice: `localStorage["reader-theme"]` = `light` | `dark`; absent = System (follows `prefers-color-scheme` live).
- No flash: an inline script in `<head>` reads the choice before first paint and sets `class="dark"` and `color-scheme` on `<html>`.
- `ThemeToggle` updates the class, `color-scheme` and storage, then dispatches `reader:themechange` (`detail: { dark }`). Mermaid redraws its diagrams with the `dark` or `default` theme on that event. Tooltips, dialogs and menus use the theme tokens.

## 9. Checks and CI

| Command | Fails when |
|---|---|
| `npm run check` | README ↔ `book.yml` mismatch (4.2); glossary page ≠ generation from `glossary.yml`; invalid category file or missing protected category (4.6) |
| `npm test` | Unit tests: renderer, glossary, source map fidelity on every page, configuration, categories, site model |
| `npm run build` | A cross-reference points to a missing anchor; Astro or Pagefind error |
| `npm run test:dist` | Post-build: `lang` attributes, inline theme script, every `data-sid` block of every page matches `page.json` against the normalised source, pager and navigation markup, endpoints and search index present |

The reader's checks need no database and read no annotation data. Everything that depends on annotations (schema of events, categories in use, re-anchoring, triage, scope guard of AI batches) is checked by the annotation service when it writes events and after each default-branch advance, and reported in its own app, not as a GitHub check run (annotation SPEC §10), and not by this CI.

Workflow: `ci/reader.yml` (to copy into `.github/workflows/`, see README "Publishing"). It runs on pull requests and pushes to `main`, runs `check`, `test`, `build` and `test:dist`, and deploys `dist/` to GitHub Pages from `main`. (The file in the repository still passes `--base`; section 13, item 1.)

## 10. Accessibility

Skip link to `#content`; landmarks (`header`, `nav` "Books and chapters", breadcrumb, `nav` "Previous and next pages", `main`, `article`); `aria-current="page"` in the navigation; icon buttons have English `aria-label`s ("Open navigation", "Change theme", "Search the books"); Radix handles focus trapping in the Sheet, dialog and menus; heading anchors are labelled "Link to section: …".

## 11. Limits

- A glossary term split by a Markdown marker is not recognised (matching is per text node).
- Plurals are those of `forms`; no stemming.
- Decoded entities and escapes have no source position (coverage > 99 %, not 100 %).
- Mermaid diagram text is annotated on the diagram source, not in the SVG.

## 12. Annotation-app mode (planned, not built)

Annotations are captured, stored and triaged by the **annotation module** (`modules/annotation` in this repository), which runs on the owner's single-node k3s cluster (an OVH VPS, reachable only through a Cloudflare Tunnel and Cloudflare Access) and keeps its data in Postgres (annotation SPEC §3, §13). Its user interface is this reader, built in a second mode. The static site is unchanged.

### 12.1 Two targets, one renderer

| | Static site | Annotation app |
|---|---|---|
| Host | GitHub Pages | App of the annotation module (`modules/annotation`), in `jrcligny/book-studio` (annotation SPEC §3.5, §13) |
| Build | Astro static output (`dist/`) | Astro SSR with the Node adapter |
| Source text | Working tree at build time | Git objects at a `ref`, read from the service's mirror (annotation SPEC §5.5) |
| Audience | Public | Never public: only the people that Cloudflare Access authenticates and the service's allowlist admits (annotation SPEC §14) |
| Annotations | Never loaded, never shown, never stored in `dist/` | Highlights, threads, capture, triage |
| Endpoints | Static files | Same URLs, produced dynamically, with `?ref=` |

Annotation code (islands, API client) exists only in the app build. The static build must not import it, so the public site cannot leak annotation data.

### 12.2 What does not change

- `render()` output, `data-sid` blocks, the source map and the `page.json` shape (section 5), URLs and piece ids (section 3).
- The chrome components of section 2.2, the light, dark and system themes (section 8), English chrome, `lang="fr"` on the article.
- The article HTML is injected with `set:html` and never hydrated by React. Annotation islands attach to it through DOM ranges (`rangeToBlockOffsets`, `blockOffsetsToRange`), never by rendering the article again.
- **Highlights must not change the `textContent` of any annotatable block**, because the source map counts it. Use the CSS Custom Highlight API where available, or wrappers that add no text. The block text itself is never edited.

### 12.3 Routes and endpoints (app mode)

| URL | Content |
|---|---|
| `/<book>/<piece>/?ref=<sha>` | Reading view with highlights and capture. `ref` is a default-branch commit SHA; default: the processed tip (annotation SPEC §5.5) |
| `/<book>/<piece>/page.json?ref=…`, `/<book>/glossary.json?ref=…`, `/<book>/categories.json?ref=…` | The endpoints of section 2.4, computed at `ref` |
| `/triage` | Triage queue of the default branch (annotation SPEC §9.7). A `/triage?pr=N` view is a future option (annotation SPEC §10.8) |
| `/api/v1/*`, `/mcp` | Served by the same process; specified in annotation SPEC §3.4, §11.8 (the MCP server, the AI channel) and §14. There is no `/auth/*` (sign-in is Cloudflare Access, not a page of the app) and no webhook endpoint (the service polls GitHub, annotation SPEC §10.3) |
| `/assets/anchor.js`, `/assets/sourcemap.js` | Unchanged |

**Identity and requests.** The reader never handles credentials. Cloudflare Access authenticates before the request reaches the app, and the app validates the Access JWT (annotation SPEC §14.2); the islands show the identity from `GET /api/v1/whoami` and add the `X-Annot-Request` header to every state-changing request (annotation SPEC §14.1). The `/mcp` endpoint is not part of the reading view and uses no reader code except `render()` for `get_passage` in HTML format.

At a `ref`, the site model is built from the tree at that ref: the service extracts it (`git archive`) into a cache directory and calls the existing loaders unchanged (annotation SPEC §5.5); the model is cached per (tree, reader version).

### 12.4 Components (planned, built on shadcn/ui)

| Component | shadcn/ui parts | Behaviour |
|---|---|---|
| `AnnotationLayer` | none (island, `client:load`) | Selection → `rangeToBlockOffsets` → `renderedRangeToSource` → anchor; highlights via `sourceRangeToRendered` |
| `CaptureForm` | Popover or Sheet, Select, Textarea, ToggleGroup, Button | Category from `categories.json` (deprecated hidden), action, severity, acceptance criterion (annotation SPEC §6) |
| `ThreadPanel` | Sheet, ScrollArea, Badge, Textarea, Button | Thread of the annotation under the cursor, status, comment, resolve |
| `TriageQueue` | Sheet or Dialog, Badge, Button | Keep, Modify, Resolve with the diff view (annotation SPEC §9.7); sends `expected_seq`. Competing candidates are listed when the match is ambiguous |
| `TriageBadge` | Badge, in `SiteHeader` | Count of annotations awaiting triage in the current context |
| `RefBanner` | Alert | Shown when `ref` is not the default-branch tip: "Viewing commit <sha>" |

All components follow the rules of this document: English chrome, book content in the book language, light and dark themes, accessible names in English.

### 12.5 Cross-links

| Topic | Annotation SPEC |
|---|---|
| Code points, quote and position selectors, capture from the rendered view | §5.1, §5.2 |
| Source text at a SHA, `base_sha` | §5.5 |
| Categories, per-book files, retiring | §6.1 |
| Triage rules and queue UX | §9.7 |
| Content-based hunk anchors, optional position hint | §5.1, §9.3 |
| Endpoints and API of the service | §3.4 |
| GitHub access (read-only deploy key), polling of the default branch, downtime catch-up; PR checks as a future option | §10 |
| MCP server for Grok (verdicts and comments; the AI does not resolve) | §11.8, §11.9 |
| Deployment (k3s on an OVH VPS, Flux, Cloudflare Tunnel, devcontainer) | §13 |
| Authentication (Cloudflare Access, JWT validation, allowlist, authorization matrix) | §14 |
| Export and archive | §15 |
| How the service consumes this package | §3.5, and section 14 of this document |

## 13. Divergences and code gaps (docs ahead of code)

Sections 12 and this one were written for the architecture change recorded in the annotation SPEC (documentation only; no code was changed). The code at `73abfd0` still has:

1. **Journal checks, obsolete.** `checkAnnotationCategories` in `src/categories.ts` reads `<book>/.annotations/*.jsonl` and compares with `git show <ref>:<path>`; `src/cli/check.ts` accepts `--base` and `READER_BASE_REF`; `ci/reader.yml` computes the base ref, checks out with full history and passes `--base`. They belong to the superseded design and are to be removed; keep the file validation of section 4.6.
2. **No app target** (section 12): no SSR build, no `ref` handling, no dynamic endpoints, no identity display (`/api/v1/whoami`).
3. **Loaders read a directory.** `listBooks`, `loadBook`, `getCategories` and `buildSiteModel` take a root directory. The service works around it with `git archive`; a file-reader parameter (or `resolveCategories` on parsed YAML) would avoid the extraction.
4. **No annotation components** (section 12.4).
5. **`page.json` is a static file per page**; the app must produce it per `ref`.
6. **Raw HTML.** Check that `render()` cannot emit raw HTML from Markdown, which matters once the app serves it behind a session, and define a Content-Security-Policy for the app.
7. **The package is not published yet** (section 14): `package.json` is private, named `@ai-generated-books/reader`, and lists the site's dependencies. Publishing needs a library-only export, a GitHub Packages release workflow, `loadBookCategories` on the public entry, and the semver policy below. The re-anchoring library, ULID generation and JSON Schema validation belong in this repository (`jrcligny/book-studio`), not in the reader package.

## 14. Published package (planned)

The annotation module, the later translation module and the export add-ons, implemented in this repository (`jrcligny/book-studio`, annotation SPEC §3.5), must consume this reader as a **versioned npm package**, not as a git submodule, and must not parse book Markdown themselves. This section is the contract of that package. It is not published yet (section 13, item 7). **Decision:** the code moves to `packages/reader` in this repository and the package is published from here; until the move is done, it is published from `jrcligny/ai-generated-books`. The contract stays the same either way.

### 14.1 Identity and release

- **Name (to confirm):** `@jrcligny/reader`. The current private `package.json` uses `@ai-generated-books/reader`; GitHub Packages scopes a package to the owner, so the published name should start with `@jrcligny/`. Confirm when the first release is cut.
- **Registry:** GitHub Packages (`https://npm.pkg.github.com`), published from a release workflow in `ai-generated-books` on a tag such as `reader-v1.2.3`, for as long as the code lives there. The workflow is to be added once `tools/reader` is on the default branch (PR #22). After a move to `packages/reader`, the workflow lives in `book-studio` and the tag scheme can stay the same. Consumers authenticate to the registry with `read:packages` and pin the version in their lockfile.
- **What is published:** the **library** only — `src/render.ts`, `src/sourcemap.ts`, `src/text.ts`, the loaders (`src/books.ts`, `src/glossary.ts`, `src/categories.ts`, `src/site/model.ts`), `src/types.ts`, and the client helper `client/anchor.js` (as a subpath export). The Astro site, shadcn/ui chrome, Pagefind and the CLI are not part of the package; they stay in `jrcligny/ai-generated-books` for GitHub Pages (the Pages site depends on the package). Export add-ons depend on the same library and keep their print CSS in `addons/`. The published artifact should be ESM with type declarations, for Node ≥ 22.18, without requiring the site's dependencies (Astro, React, Tailwind) at runtime for server-side `render()`.
- **Not a submodule.** A submodule tracks a moving branch, has no useful semver and complicates CI. A versioned package is the contract each consumer can pin and upgrade deliberately.

### 14.2 Semver

Until 1.0 (the package is `0.1.0` today), a minor may be breaking. 1.0 is cut when this contract is implemented (library-only publish, the exports below, journal checks removed from the public API). After 1.0:

| Bump | When |
|---|---|
| **Major** | Breaking change to `render()` (arguments or `RenderResult` shape), to `SourceMap.version` or to the run invariant of section 5.3, to `normalizeSource`, to an exported loader's signature, or removal of a listed export |
| **Minor** | New optional `RenderOptions`, new exports, new backward-compatible source-map fields (without bumping `SourceMap.version`), a file-reader form of the loaders (section 13, item 3) |
| **Patch** | Bug fixes that preserve observed behaviour |

The service declares a range (`^1.0.0` after 1.0) and pins in the lockfile. A breaking change of the reader is adopted by a deliberate upgrade of the service in this repository.

### 14.3 `render()` API

```ts
function render(markdown: string, opts?: RenderOptions): RenderResult
```

`RenderOptions` (all optional): `path`, `glossary`, `glossaryHref`, `glossaryState`, `density`, `resolveLink`, `crossref`, `callouts`, `isGlossaryPage`.

`RenderResult`: `{ html, sourceMap, source, title, headings, anchors, glossaryLinks, definitions, crossrefs }`. `source` is the normalised Markdown (section 5.1) that positions refer to. `html` contains annotatable leaf blocks with `data-sid` (section 5.2). The function is pure: no disk access, runnable in Node and in the browser.

Also exported: `buildMatchers`, `DEFAULT_CALLOUTS`.

### 14.4 Source map format

Normative description: section 5.3. Summary of the contract the service relies on:

- `SourceMap.version` is `1`; `unit` is `"utf16"` (the annotation SPEC counts code points: use `renderedRangeToSource`, which also returns `startCp` / `endCp`).
- Each block has `sid`, `tag`, `start`, `end`, `length`, `runs` where a run is `[blockOffset, srcStart, len]`.
- Invariant: for every run `[o, s, l]`, `block.textContent.slice(o, o + l) === source.slice(s, s + l)`, and `block.textContent.length === length`.
- Conversions, exported: `renderedRangeToSource`, `sourceRangeToRendered`, `blockOffsetToSource`, `utf16ToCodePoint`, `codePointToUtf16`, `alignText`.
- Client helpers, exported as `@jrcligny/reader/anchor` (name to match the package): `rangeToBlockOffsets`, `blockOffsetsToRange`, `pointToBlockOffset`.
- A stored annotation is a **content hunk** (annotation SPEC §5.1). A highlight must locate the hunk in `source` and only then call `sourceRangeToRendered`. The optional `TextPositionSelector` is a hint, never enough on its own.

### 14.5 Exported loaders

These are part of the contract, so the service can build a site model and a category list at a git SHA:

| Export | Role |
|---|---|
| `normalizeSource` | LF then NFC (section 5.1) |
| `listBooks`, `loadBook`, `loadReaderConfig` | `books.yml`, `book.yml`, `reader.yml` |
| `loadGlossary`, `parseGlossaryMarkdown`, `enrichEntries` | Glossary |
| `getCategories`, `resolveCategories`, `loadBaseCategories`, `loadBookCategories`, `PROTECTED_CATEGORIES` | Category lists (section 4.5, 4.6). `loadBookCategories` is exported from `src/categories.ts` today but **not** from `src/index.ts`; adding it to the public entry is a prerequisite of 1.0 |
| `buildSiteModel` | URLs, navigation, tooltips, rendered pieces |
| Types from `src/types.ts` | `Book`, `Chapter`, `Category`, `GlossaryEntry`, … |

Today every loader takes a root directory. The service can call them on a `git archive` extract. A file-reader parameter (or `resolveCategories` on parsed YAML) is a planned additive change (section 13, item 3) and will be a minor bump.

**Not in the contract** (do not export from the published entry, or drop them): `checkAnnotationCategories`, `runChecks`, `compareBookWithReadme`, and the CLI. They belong to the books repository's CI, for as long as the reader code lives there. Annotation UI islands (section 12.4) are not part of the library package; they may be built in the service on top of this API.

### 14.6 Event schema

The event JSON Schema is not part of this package. It lives in [`docs/annotations/`](../annotations/) of this repository (annotation SPEC §3.5).

## 15. Export add-ons

This section is **planned**. The design, including the add-on interface, the migration of the existing PDF chain, and the split between cheat-sheet content and tooling, is in [`../exports/DESIGN.md`](../exports/DESIGN.md). This section records only what the *reader* must do.

Export add-ons (`addons/pdf`, `addons/cheatsheet`, and later others) live in `book-studio`. They take the shared render output — the same HTML, source map, glossary links, heading anchors and Mermaid diagrams as the site — plus the book configuration, and they produce artifacts (a whole-book PDF in the O'Reilly 7 × 9.19 in format, A4 one-page cheat sheets, and so on). They must not introduce a second Markdown pipeline. The existing `tools/pdf` chain in `ai-generated-books` (`ML/pdf-du-livre`) uses pandoc; migrating it means keeping its print CSS and two-pass table of contents, and replacing pandoc with this package's `render()`.

**`exports` in `book.yml`.** A book that wants artifacts declares them there (format in the exports DESIGN). The reader does not run the add-ons at Pages-build time. CI in `ai-generated-books` does, and publishes the files (a GitHub Release, or download links from Pages, or both).

**Chrome.** When `exports` is present, the book home and the chapter chrome expose the matching links, for example “Download PDF” and “Cheat sheet”. The `href` points at the published artifact for the current book (and, later, for the current language — an English PDF is a later, decoupled step, once translated files exist). A book with no `exports` key has no such links.

**Priority.** Repo-wide work is reader, then annotation MVP, then these add-ons, then translation (README, exports DESIGN §7). That order is decided: export add-ons do not start before the annotation MVP.

Future add-ons (EPUB, print-friendly HTML, per-chapter PDF, slides) are ideas only; they are not specified here.

## 16. Decisions recorded on 2026-12-07

1. **The reader code moves into `jrcligny/book-studio`, as `packages/reader`.** This specification already lives here; the annotation module, the translation module and the export add-ons all depend on the package. Books, category files, hand-written cheat-sheet sources and the GitHub Pages site stay in `ai-generated-books`. The package name (`@jrcligny/reader`) and the contract in section 14 move with the code. Until the move is done, the implementation remains `tools/reader` on `feat/reader`.

2. **Export add-ons come after the annotation MVP** (exports DESIGN §7). The existing `ML/pdf-du-livre` branch does not change that order.

