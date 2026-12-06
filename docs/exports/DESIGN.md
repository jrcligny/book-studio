# Export add-ons: design

Status: **proposal**, for discussion. Nothing here is implemented in `book-studio`. This document places book **PDF** and **cheat sheet** generation in the studio as independent add-ons, and records how two unmerged chains in `jrcligny/ai-generated-books` would move here. It agrees with the [README](../../README.md), the [reader SPEC](../reader/SPEC.md) and the module rules of the [annotation SPEC](../annotations/SPEC.md) §3.5–3.6 and the [translation DESIGN](../translation/DESIGN.md).

Facts about the existing chains come from `origin/ML/pdf-du-livre` and `origin/ML/chapter-cheatsheets` (commit `ca94f3a`), read on 2026-12-06. Those branches were not merged; this document does not change them.

## 1. Goal

Produce downloadable artifacts of a book (a print PDF, A4 revision sheets, and later perhaps others) **from the shared reader**, not from a second Markdown pipeline. The add-ons live in `jrcligny/book-studio`. Book content stays in `jrcligny/ai-generated-books`.

## 2. Layer and interface

Add-ons sit in `addons/` (see the repository layout in the README). Each add-on is independent: it does not import `modules/annotation` or `modules/translation`, and another add-on does not import it.

Common interface, in outline:

```ts
type ExportInput = {
  book: Book               // from packages/reader loaders (book.yml, books.yml)
  config: unknown          // the add-on's entry under book.yml `exports:`
  render: typeof render    // packages/reader: HTML, source map, glossary, anchors, Mermaid
  files: (path: string) => string   // Markdown (and cheat-sheet sources) at a git SHA or working tree
}

type Artifact = { path: string; bytes: Uint8Array; mediaType: string }

type ExportAddon = {
  id: "pdf" | "cheatsheet" | string
  build(input: ExportInput): Promise<Artifact[]>
}
```

Input is the **reader's render output and the book configuration**. Output is artifacts (PDF files, a collected PDF, perhaps a preview PNG). An add-on may add print CSS, a second Puppeteer pass, pagination or a page-limit check; it must not parse Markdown with pandoc, markdown-it, or any other private pipeline.

Registration is in the book configuration, next to the book (reader SPEC §4.2):

```yaml
# <book>/book.yml (or, for site-wide defaults, books.yml)
exports:
  pdf:
    enabled: true
    format: oreilly-7x9          # 7 × 9.19 in, 9.5 pt text, 8 pt code; see section 3
  cheatsheet:
    enabled: true
    sources: cheatsheets/        # hand-written Markdown, in the books repository
```

A book with no `exports:` key publishes no artifacts.

## 3. The existing PDF chain, and what it must adopt

On `ML/pdf-du-livre`, `tools/pdf/` already produces a whole-book PDF for *De l'assistant à l'agent*: `build.py` (assemble, two-pass table of contents), `style.css` (O'Reilly-inspired **7 × 9.19 in**, body 9.5 pt, code 8 pt, listings aimed at 81 characters), `calib.js` (Mermaid scaled to the text width and at most 3.6 in tall; captions kept with their figure), `print.js` (Puppeteer, page numbers, bookmarks, tagged PDF). The pipeline is **pandoc (Markdown → HTML) → headless Chromium → PDF**. The chapter order is taken from `README.md` links of the form `- [Title](NN-file.md)`, with a hard-coded file count and title. `fondamentaux-machine-learning/PLAN.md` (lines 25–32 on `feat/reader`) states that the machine-learning book is written for this print format, so that a future PDF build does not have to invent a new layout.

**The print format is kept:** 7 × 9.19 in, 9.5 / 8 pt, 81-character listings, the two-pass table of contents, bookmarks, and the caption-and-Mermaid page-breaking rules.

**What must change when the add-on moves here:**

- Replace pandoc with `packages/reader` (`render()`, the site model, `book.yml` / `books.yml` for the piece order, titles and language). Glossary links, heading anchors, cross-references, callouts and Mermaid then match the site, instead of a second typography.
- Read configuration from `exports.pdf` and `book.yml`, not from a README regex or a hard-coded file count.
- Point Mermaid calibration at the reader's already-rendered diagrams (or at the same Mermaid version the reader uses), rather than injecting a private `mermaid.min.js` into a pandoc HTML page.
- Take the title and subtitle from the book catalog, including an English title once `i18n.en` exists (section 6).
- Live in `addons/pdf/`; the CSS and the Puppeteer printer move with it. The books repository keeps no copy of the toolchain.

Migrating this branch is real work (a new HTML contract, a new source of structure, a Mermaid hand-off). It is not a one-day lift, which is why the recommended slot is after the annotation MVP (section 7).

## 4. Cheat sheets: content versus tooling

On `ML/chapter-cheatsheets` (`ca94f3a`), each chapter of *De l'assistant à l'agent* has a **hand-written** Markdown source (`cheatsheets/src/chNN.md`) with YAML front matter (`numero`, `titre`, `partie`, `source`). These are not generated from the chapter. `build.py` turns them into one A4 page each (three columns, 7 pt, coloured boxes for “À retenir”, “Pièges”, “Critères”), checks that the PDF is a single A4 page with no type smaller than 7 pt, and builds a collected `fiches-de-revision.pdf`. The chain is **markdown-it-py → HTML + `template/style.css` → headless Edge or Chrome**. Generated PDFs are committed on that branch.

**Content stays in the books repository**, next to the book, for example `<book>/cheatsheets/ch01.md`. A cheat sheet is editorial work, reviewed in a pull request like a chapter. **The builder and the A4 template move to `addons/cheatsheet/`.** Generated PDFs are **artifacts**, not source: CI produces them; they are not committed.

The builder must call the shared reader on each cheat-sheet Markdown file (so code, tables and any Mermaid match the site), then apply the A4 template and the one-page check. The typographic rules of the current script (non-breaking spaces, a fixed 7 pt) stay in the add-on.

## 5. CI, distribution and the reader

A workflow in **`ai-generated-books`** (not designed in detail here) runs the enabled add-ons on the default branch, or on a release tag, using the published `packages/reader` and the add-on packages from `book-studio`. Artifacts go to a **GitHub Release** and, optionally, to a stable path on GitHub Pages (for example `<base>/<book-id>/downloads/`).

The reader shows **Download PDF** and **Cheat sheet** links when `exports:` is enabled and the artifact exists (reader SPEC §2.2). Missing artifacts are omitted, not shown as broken links. The links are part of the site chrome (English), not of the book text.

## 6. Translation, later and decoupled

An English PDF or an English cheat-sheet collection is a later idea. The add-on receives a locale and reads `i18n/en/` (and English cheat-sheet sources, if any) through the same reader. It does not import `modules/translation`. If the files are not in git yet, it produces nothing for that locale. Cheat-sheet *content* in English is a translation task, not an export task.

## 7. Priority

Repository-wide order: **reader, then annotation MVP, then export add-ons, then translation** (README). Export add-ons come after the annotation MVP because the current focus is the reader and annotation, and because migrating the PDF chain off pandoc is not cheap.

**Open question.** Should the PDF and cheat-sheet add-ons be built *before* the annotation MVP, given that unmerged branches already exist? The recommendation is no: the migration still has to land on the shared reader, and annotation is the product being built next. If you want a printable PDF sooner, the add-ons can be slotted between the reader and the annotation MVP, at the cost of delaying that MVP.

## 8. Future add-ons (ideas only)

Not designed, not scheduled:

- EPUB
- A print-friendly HTML (CSS paged media, no Puppeteer)
- A per-chapter PDF (the same print CSS, one piece at a time)
- Slides

Each would be a new directory under `addons/` with the same interface. None of them is a reason to start a second Markdown renderer.
