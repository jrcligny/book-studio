# Reader: specification

Behavioral requirements that stay in sync with the code are in [openspec/specs/reader](../../openspec/specs/reader/spec.md). This document records the configuration formats, the source map, and the rendering rules. Decisions: D11 (one renderer), D19 (code in this repository), D22 (one application), D23 (no Pages site, no glossary, no book CLIs) in [docs/adr](../adr/README.md). The annotation service is specified in [`../annotations/SPEC.md`](../annotations/SPEC.md), referred to below as **the annotation SPEC**.

Language rule: everything outside the books is in English (labels, messages, comments, documentation, YAML keys and descriptions). Book content (chapters, titles, callout labels) stays in the book language (French) and is never translated by the reader.

## 1. Goals

1. One renderer, `render(md) → { html, sourceMap }`, for the annotation reading view and, later, the export add-ons (section 7).
2. Every displayed character of an annotatable block maps back to a character of the `.md` source, so annotations anchor to the Markdown (annotation SPEC `5.2).
3. Book structure and annotation categories are read from the books repository; nothing is written to it.

## 2. Parts

| Part | Role |
|---|---|
| Renderer (`render`, `sourcemap`, `text`) | Pure functions, no disk access, run in Node and in the browser |
| Loaders (`books`, `categories`) | Read the configuration files of section 3 from a books checkout |

Where the code lives is recorded in D22 and in `AGENTS.md`.

## 3. Configuration files

All files are YAML. Keys and comments are in English; titles and labels of the books stay in French. Unknown keys are ignored.

### 3.1 `books.yml` (repository root)

```yaml
books:
  - id: fondamentaux-machine-learning   # URL segment, stable
    title: Fondamentaux du Machine Learning
    lang: fr                            # BCP 47; default fr
    status: in-progress                 # complete | in-progress
    dir: fondamentaux-machine-learning  # folder, relative to the root
    style: STYLE.md                     # optional, style guide of the book
```

When absent: every folder with a `README.md` and `NN-*.md` files is a book.

### 3.2 `<book>/book.yml`

```yaml
caption_style: dot          # dot ("Figure 2-1. Title") | dash ("Figure 2-1 — Title")
parts:
  - id: front-matter        # front-matter | part-N | back-matter | planned
    title: null             # section title from the README (book language); null for front matter
    chapters:
      - id: chapter-2       # URL slug in the annotation app
        file: 03-ch02.md    # relative to the book folder (future name when planned)
        number: 2           # chapter: integer; part: integer; appendix: letter
        title: "Chapitre 2. La régression linéaire : une somme pondérée"
        status: written     # written | planned
        aliases: []         # former file names
```

When absent: the structure is read from the book `README.md` (contents lists, and the « À venir » table for planned pieces, placed before the back matter). The reader tests run against the books repository (`READER_ROOT`) and fail when `book.yml` and the README disagree on the sequence of pieces (file, title, status). `id` and `aliases` are free.

**`exports` (planned).** A book that should produce artifacts declares an `exports:` block in this file (format in [`../exports/DESIGN.md`](../exports/DESIGN.md)). Absent means no download links in the chrome and no export artifacts for that book. The reader does not run the add-ons; CI in `ai-generated-books` does.

### 3.3 `<book>/reader.yml` (optional)

```yaml
crossrefs: true                  # link textual cross-references
callouts:                        # bold callout label (book language) → type; merged with the defaults
  Point clé: key
```

Default callouts: `Point clé` → key, `Attention` / `Warning` → warning, `Note` → note, `Tip` → tip, `Sur le terrain` → field, `Pour aller plus loin` → further, `Zone d'incertitude` / `Attention — Zone d'incertitude` → uncertain, `Encadré` → sidebar.

### 3.4 `annotations/categories.base.yml`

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

### 3.5 `<book>/annotation-categories.yml` (optional)

```yaml
extends: base            # base | none
add:
  - { id: formula, label: Formula, label_fr: Formule, color: "#4f46e5", default_action: verify }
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

`getCategories(bookId, root)` returns the resolved list; without the book file, the base list. Whether an event uses a category of the book's list, or a retired one, is checked by the annotation service when it writes the event, with an alert in the app after a default-branch advance if a used category was removed (annotation SPEC §6.1, §10.4); the reader checks only the files.

## 4. Source map

### 4.1 Source normalisation

`normalizeSource(md)`: CRLF and CR → LF, then Unicode NFC. All positions refer to the normalised source. The rendering never changes the source text.

### 4.2 Blocks

- Annotatable blocks are the leaf blocks: `p`, `h1`–`h6`, `td`, `th`, `pre`, and `span.li-text` wrapping the inline content of a list item (nested lists stay outside it). Blocks never nest.
- Each block carries `data-sid="b<N>"` (unique in the page) and `data-src="<start>-<end>"` (UTF-16 range of the block in the source).
- Elements added by the renderer (heading anchor links, Mermaid SVG container) carry `data-generated` and contain no text inside a block. Cross-references wrap source text without changing it. CSS adds no generated content inside blocks.

### 4.3 Format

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

### 4.4 Conversions

- `renderedRangeToSource(map, source, startSid, startOffset, endSid, endOffset)` → `{ start, end, startCp, endCp, exact }`: UTF-16 and code point positions (annotation SPEC §5.2 counts code points) and the quote read from the source. A selection across emphasis includes the Markdown markers.
- `sourceRangeToRendered(map, start, end)` → `[{ sid, start, end }]`, to highlight an annotation.
- DOM range ↔ block offsets: the annotation app does this in its browser script, with the conversions above.

## 5. Rendering rules

### 5.1 Markdown

CommonMark + GFM (tables, strikethrough, autolinks, task lists). No raw HTML is rendered from the chapters.

### 5.2 Captions

A paragraph made only of an emphasised `Figure|Tableau|Exemple <key>. Title` (or `— Title` with `caption_style: dash`) gets `class="caption caption-<figure|table|example>"` and the id `<figure|table|example>-<key>` in lower case (`table-g-1`).

### 5.3 Textual cross-references

Recognised in the book language and linked when the target piece is written; otherwise left as text:

| Text | Query | Target |
|---|---|---|
| « Chapitre 4 », « chap. 4 », « chapitres 7 et 8 » (lists with `,`, `et`, `à`, `ou`) | `chapter:4` | page of chapter 4 |
| « Figure 2-1 », « Tableau 7-1 », « Exemple 3-1 » | `figure:2-1` … | chapter page + caption anchor; a letter → appendix |
| « partie II » | `part:2` | part opening page |
| « annexe A » | `appendix:a` | appendix page |

A cross-reference inside the current page links to the anchor only. `npm run build` fails if any cross-reference points to a missing anchor.

### 5.4 Callouts

A blockquote whose first paragraph starts with a known bold label (section 3.3, exact or prefix match) gets `class="callout callout-<type>"`.

### 5.5 Mermaid

A ```` ```mermaid ```` block renders as `<div class="mermaid-block"><pre class="mermaid-src" data-sid …>source</pre><div class="mermaid-svg" data-generated></div></div>`. The browser draws the SVG in the generated container (Mermaid, `securityLevel: strict`), hides the source and adds a "Show diagram source" button. The source stays the annotatable block.

## 6. Limits

- Decoded entities and escapes have no source position (coverage > 99 %, not 100 %).
- Mermaid diagram text is annotated on the diagram source, not in the SVG.

## 7. Export add-ons

This section is **planned**. The design, including the add-on interface, the migration of the existing PDF chain, and the split between cheat-sheet content and tooling, is in [`../exports/DESIGN.md`](../exports/DESIGN.md). This section records only what the *reader* must do.

Export add-ons (`addons/pdf`, `addons/cheatsheet`, and later others) live in `book-studio`. They take the shared render output — the same HTML, source map, heading anchors and Mermaid diagrams as the annotation app — plus the book configuration, and they produce artifacts (a whole-book PDF in the O'Reilly 7 × 9.19 in format, A4 one-page cheat sheets, and so on). They must not introduce a second Markdown pipeline. The existing `tools/pdf` chain in `ai-generated-books` (`ML/pdf-du-livre`) uses pandoc; migrating it means keeping its print CSS and two-pass table of contents, and replacing pandoc with this package's `render()`.

**`exports` in `book.yml`.** A book that wants artifacts declares them there (format in the exports DESIGN). The reader does not run the add-ons. CI publishes the files (for example as a GitHub Release).

**Where links appear.** The Pages site that was to show download links is dropped (D23). Where artifacts are linked is open.

**Priority.** Repo-wide work is reader, then annotation MVP, then these add-ons, then translation (README, exports DESIGN §7). That order is decided: export add-ons do not start before the annotation MVP.

Future add-ons (EPUB, print-friendly HTML, per-chapter PDF, slides) are ideas only; they are not specified here.
