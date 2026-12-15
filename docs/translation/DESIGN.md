# Manual translation of the books: design proposal

Behavioral requirements for the decisions already recorded are in [openspec/specs/translation](../../openspec/specs/translation/spec.md). This document remains the design, including the checks, the data model, and the one open rendering question in §17.

Status: **proposal**, for discussion. The decisions listed in section 0.1 are recorded; one rendering sub-question remains in section 17; everything else in that list is now decided. Nothing is built. Implementation of this design is a **later phase**: the repository-wide order is reader, annotation MVP, export add-ons, then translation (see the [README](../../README.md)). It extends the two existing specifications of `jrcligny/book-studio`:

- the annotation service: [`docs/annotations/SPEC.md`](../annotations/SPEC.md), referred to below as **the annotation SPEC** (events in Postgres, content-based anchoring, triage, polling of the default branch, MCP, k3s on an OVH VPS behind Cloudflare);
- the reader: [`docs/reader/SPEC.md`](../reader/SPEC.md), referred to as **the reader SPEC** (unified/remark/rehype renderer, `data-sid` source map, Astro site, shadcn/ui).

It answers question 21 of the annotation SPEC ("Manual translation of each book"). Language rule of the project is unchanged: this document is in English, the books are in French, and the translations are editorial content.

Marking: **Recommendation** is what I would build; **Alternative** is what I considered and rejected, with the reason; **Challenge** is a point where I disagree with, or want to test, the brief. **Decision** is a choice the owner has already made. Section 17 lists the questions that remain open.

Facts about the current corpus (measured on `feat/reader` at `fa980fa`, prose outside fenced code, README/PLAN/STYLE excluded) are marked *measured*. Claims about rejected external tools come from their public documentation, read on 2026-12-06 (sources in section 15).

## 0. Summary

### 0.1 Decisions already recorded

- **Language.** English only, `en-US` spelling, directory and URL prefix `en`. The data model stays language-aware (`lang` on events, state rows and annotation filters) so a later language would not force a schema change, but no other language is in scope and no multi-language UI is designed.
- **Translator.** Jean-Rémy alone. No separate reviewer, no multi-user assignment, no distinct-reviewer rule. Self-review is allowed.
- **AI.** Review only: after the human has written a segment, Grok (via MCP) proposes findings (omissions, terminology, consistency). Humans decide. The checker is on by default. No AI drafting, and no machine-translation service (DeepL, Google Translate, or similar).
- **Tooling.** Everything is built in book-studio. No external CAT or localization platform, and no PO or XLIFF export or import as a requirement (section 10).
- **Pilot.** The first chapter translated by hand, before any code, is Chapter 3 of *De l'assistant à l'agent* (`construire-agent-conversationnel/04-ch03.md`, piece id `chapter-3`). See section 2.3.
- **English book slugs.** Book slugs are translated in English URLs. Piece ids (`chapter-3`, `preface`, `glossary`, …) stay identical. See section 11.1.
- **Code and prompts.** Code examples and quoted prompts are translated into English. French string literals, comments, prompts and identifiers become translatable; a fenced block is one segment. See section 3.3.
- **Where it lives.** The translation feature is implemented in `jrcligny/book-studio`, as the `src/modules/translation` module (section 0.3).
- **Two modules.** Translation and annotation are separate modules. They share only the reader, the anchoring library and a thin platform layer. Neither imports the other (section 0.3).
- **Priority.** Translation is built after the reader, the annotation MVP, and the export add-ons. The Chapter 3 pilot remains the first translation *step*, but it is not the next work on the repository (section 16).
- **Credit.** Each English book has a colophon: “Translated by Jean-Rémy Cligny. AI-assisted review.” No origin proportions are shown (section 11.6).
- **Publishing in T3.** A dedicated GitHub identity (a bot account or a fine-grained token) that only opens pull requests on branches touching `i18n/**`. Decision D7 of the annotation SPEC is amended for the translation module accordingly. Phase T2 still uses a patch bundle and does not need that credential (section 5.5).
- **Re-review after `still_valid`.** When a *substantive* source change is confirmed still valid, `workflow` drops back to `translated` and the segment needs a fresh self-review. A typographic or otherwise non-substantive confirmation leaves `workflow` unchanged (section 6.2).
- **Partial publication.** A chapter may appear in English before every segment is done. The default rendering (pending confirmation, section 17) is: untranslated or stale segments are shown in French, with a visible “not yet translated” marker and `lang="fr"`; the chapter shows translation progress (section 11.2).
- **English style.** The English edition follows the O'Reilly guide, including title case for heading levels A and B (section 3.9).

### 0.2 Recommendations that still stand

1. **Unit.** The **Markdown leaf block** (paragraph, heading, list item, table cell, caption, callout paragraph, Mermaid label), not the sentence. Blocks are identified like annotations are: by content (hash plus a fuzzy match to the previous revision), not by position.
2. **Storage: git is the source of truth for translated text; Postgres is the workspace.** Published translations are Markdown files in the books repository, `<book>/i18n/en/<file>.md`, with the **same block skeleton as the source** and a small lock file of source hashes. The service holds drafts, workflow state, review, translation memory and history, and publishes by pull request. Phase T1 needs no service at all. Paths keep a `lang` segment (`en`) because the model is language-aware.
3. **Stale detection** is the annotation triage again: a source block changed, so its translation is *stale*; a human keeps it, updates it or retranslates it. Never inferred, never blocking a merge. A substantive change confirmed still valid still needs a fresh self-review (section 6.2).
4. **Terminology.** `glossary.yml` gets a per-language block (`i18n.en`), checked deterministically against every segment. The translation memory is a Postgres trigram index over reviewed segments, nothing more.
5. **Annotations on translations come for free**, because the target text is in git: an annotation on `<book>/i18n/en/03-ch02.md` is an ordinary annotation, plus a `lang` dimension and a translation category list.
6. **Site.** French URLs stay `/<book-id>/<piece>/`. English URLs are `/en/<english-slug>/<piece>/` (translated book slug, identical piece ids), with a French ↔ English switcher. A chapter may be published in English while some segments are still French (section 11.2). Site chrome stays English.
7. **Challenge on the premise.** About **114,000 words** of prose (*measured*) is roughly 40 to 60 working days for one translator at 2,000 to 3,000 words a day, plus about a week for translating and re-running the code (section 1.5). Two of the three books are still being written. The Chapter 3 pilot and a translate-after-review rule (section 2.3) remain the first translation steps, once this phase starts.

### 0.3 Module boundary

**Decision:** annotation and translation are two different modules in the `book-studio` monorepo. The layout and the dependency rules are the same as in the [README](../../README.md) and in annotation SPEC §3.5–3.6.

| Piece | Owner |
|---|---|
| Renderer, source maps, site shell | `src/modules/reading` |
| Content-based anchors (exact + prefix + suffix, fuzzy hunk apply, triage primitives) | `src/shared/anchoring` |
| Access JWT, git mirror, ULID, event-envelope helpers | `src/shared/git` |
| Annotation tables, events, UI routes, MCP tools | `src/modules/annotation` (Postgres schema `annotation`) |
| Translation tables, events, UI routes, MCP tools | `src/modules/translation` (Postgres schema `translation`) |
| Book PDF, cheat sheets | `addons/*` (see [exports DESIGN](../exports/DESIGN.md)) |

**Neither module imports the other.** Shared behaviour goes down into `src/shared/*`. A translation worker does not call annotation code to re-anchor, and an annotation worker does not call translation code to mark a segment stale. They may both run in the same cluster and the same Postgres instance; they still use separate schemas, job tables and MCP tool sets.

Annotations on translated text are described in section 12.4: the annotation module sees a file path, not a translation object.

## 1. Goal and scope

### 1.1 Goals

1. A human can produce, review and publish an English edition of each book, from an iPad, with the same reading experience as the French edition.
2. The translation never drifts silently: when the French changes, the affected English blocks are found and a human decides.
3. Terminology is consistent inside a book and across the three books.
4. The translated text is portable: a plain Markdown tree in git, readable without the service.
5. The data model stays language-aware (`lang`), but English (`en-US`) is the only language in scope.

### 1.2 Non-goals

- A general-purpose localization platform (no software strings, no plurals, no screenshots).
- Machine translation, AI drafting, and any machine-translation service (DeepL, Google Translate, or similar). The books are already AI-generated; the point of a manual translation is a human-owned second text. The only AI is the review-only checker of section 1.4, through MCP.
- Translating the *site chrome*: it is already English, and no other language is in scope, so there is no message catalog.
- Collaboration, assignment, or a distinct-reviewer workflow. Jean-Rémy translates alone. Cloudflare Access plus the principal allowlist (annotation SPEC §14.3) stay the identity model.

### 1.3 Target languages

**Decision:** English only, with `en-US` spelling, in line with the O'Reilly guide that `STYLE.md` follows. The directory and the URL prefix are `en`. BCP 47 tags are used where a language is named (`en-US` for spelling, `en` for paths, `lang: "en"` in events). The `lang` field stays in the data model so the schema is not English-hardcoded, but no other language is designed: no message catalogs, no switcher beyond French ↔ English, no per-locale UI.

### 1.4 Where the AI fits

**Decision:** the AI is a **checker only**, on by default. After the human saves a segment, Grok (via MCP) compares source and target and **proposes** findings: omission, addition, mistranslation, untranslated French, term drift, inconsistency with earlier choices. Each finding is a `commented` event with a `verdict`, as in annotation SPEC §11.6. A human accepts or dismisses each. The AI never writes `translated`, never fills the target field, and never triages.

**Out of scope:** AI drafting of a translation, and any machine-translation service (DeepL, Google Translate, or similar). A drafted suggestion would anchor the translator on fluent but unowned wording, and the owner has ruled it out. Segment `origin` is therefore `human`, `tm`, `rule` or `git_import` — never `mt_accepted` or `mt_edited`.

The service does not call a model itself (no API key, no spend). Saved segments that have not yet been checked are listed through MCP; the owner starts Grok, which records findings. That is "on by default": checking is part of the normal workflow, not an opt-in extra.

**Challenge (kept): the French is itself AI-generated.** A human translating AI prose gets no authorial intent to preserve. The cheaper alternative for the owner's real goal (a good English edition) may be to *regenerate* English from the book plan and style guide, then run the existing annotation review on it. I do not recommend dropping the manual path, since the owner asked for it, and a translation keeps the two editions structurally aligned, but the owner should know that this alternative needs none of this design. A pilot (section 16, phase 0) gives the real numbers for both.

### 1.5 Size of the job

*Measured* prose, outside code, README, PLAN and STYLE:

| Book | Status in `books.yml` | Prose words | Leaf blocks (approx.) | Glossary entries | Mermaid diagrams | Fenced blocks |
|---|---|---|---|---|---|---|
| `construire-agent-conversationnel` | complete | 66,800 | 1,800 | 170 | 10 | 15 |
| `construire-coding-agent` | in progress | 31,000 | 840 | 23 | 2 | 43 |
| `fondamentaux-machine-learning` | in progress | 16,700 | 600 | 60 | 0 | 48 |
| Total | | 114,500 | about 3,300 | 253 | 12 | 106 |

Block counts are approximate (lists counted as one block, table cells counted by row): a real segmenter will give 3,000 to 6,000 segments depending on list and table granularity. At a professional rule of thumb of 2,000 to 3,000 words per day, one person — and the translator is Jean-Rémy alone — needs roughly **40 to 60 working days** of prose for everything, and about 25 to 35 for the complete book alone. A second-person review would roughly double that; self-review plus the AI checker still add time, but not a full second pass by someone else.

Translating the code adds a noticeable but smaller amount on top of that. *Measured* fenced blocks, excluding Mermaid (already counted as diagrams in section 3.5):

| Book | Fences (non-Mermaid) | Lines of code or output | Runnable Python + output pairs | French in the code |
|---|---|---|---|---|
| `construire-agent-conversationnel` | 5 (1 system prompt, 2 JSON tool examples, 2 PowerShell) | 197 including Mermaid; about 70 without | none in the book | the prompt, JSON names and descriptions (`verifier_disponibilite_livre`, `titre`), one PowerShell comment |
| `construire-coding-agent` | 41 (20 Python, 20 output, 1 Dockerfile) | 1,280 | 20, all with `print` and a following output fence | comments, user-facing strings and some identifiers (`lire_fichier`) |
| `fondamentaux-machine-learning` | 48 (24 Python, 24 output) | 479 | 24, all NumPy / scikit-learn listings with a following output fence | almost none: identifiers and library names are already English |

That is about forty-four executable listings to re-run after translation, and a few hundred lines of identifiers and strings to keep consistent across chapters. I would add about **a week** (roughly five working days) for the code itself: a day for the complete book (JSON, prompts, Mermaid labels), three to four for *Construire un coding agent* (the bulk of the identifiers and the 20 runs), and a day for the machine-learning listings (mostly a mechanical re-run). The prose estimate becomes roughly **45 to 65 working days** in total. The companion workshop repository of the complete book (`jrcligny/workshops-build-conversational-agent`) is extra and is not in that figure (section 3.3).

## 2. Sequencing: what to translate, and when

### 2.1 Translate after review (Challenge)

Two of three books are still changing, and the annotation tool exists to change them. Translating a block that a reviewer has just flagged as unclear wastes the translation. **Recommendation:** a chapter is *ready for translation* only when it has no open annotation of severity `major` or above and no pending triage (both are queries on the annotation projection, annotation SPEC §4.4). The translation view shows the number of open annotations on each source block; the translator may still proceed, but sees the warning. The same rule feeds the roadmap: begin with `construire-agent-conversationnel` (complete, largest, most stable).

### 2.2 Translation as a review pass on the source

Translating is the closest reading a chapter ever gets. The editor offers a *translator's query* on any source block that creates an ordinary annotation on the **French** source with a base category `translator_query` (added to `categories.base.yml`, expected action: clarify or fix the source). When the French is fixed, the translation of that block goes stale and enters the triage queue (section 6): the loop is closed with machinery that already exists.

### 2.3 A pilot before anything is built

**Decision:** the pilot is Chapter 3 of `construire-agent-conversationnel` (`04-ch03.md`, piece id `chapter-3`, title *Du modèle à l'assistant : rôles, consignes et harness*), translated by hand into `<book>/i18n/en/`, with no tooling except the rules of this document.

The earlier draft of this document had suggested a short chapter of *Fondamentaux du Machine Learning* if a smaller pilot was wanted; the owner chose the complete book instead. Chapter 3 is the chapter I would pick inside that book: about 3,500 words of prose, close to the 4,000–5,000-word size this section originally aimed at; it is early in Part I, so the glossary gets real use, without being one of the 5,000-word chapters later on; and it contains a complete French system prompt (*Exemple 3-1*) and a Mermaid diagram with French labels, which exercises the decision to translate prompts and diagrams, without depending on the runnable-Python tooling that the other two books need.

Measure the throughput, the pain points, and the quality. That remains the recommended first *translation* step, before translation tooling is written: it is the only way to replace the throughput estimate above with a real figure, and it informs the remaining questions in section 17 that are about effort, not design. It is **not** the next work on the repository. It comes after the reader, the annotation MVP, and the export add-ons (section 16).

## 3. The unit of translation

### 3.1 Recommendation: the Markdown leaf block

A *segment* is one **leaf block** of the source: a heading, a paragraph, a list item's paragraph, a blockquote paragraph (the callout label line and the callout body are separate blocks), a table cell, a figure or table caption line, and the translatable strings of a Mermaid diagram (section 3.5). Segments are what `data-sid` already marks in the rendered HTML (reader SPEC §5.2), so the editor, the reading view and the annotation layer all see the same units.

**Alternative: sentences.** Sentence-level segments give better translation-memory hits and a finer stale signal, which is why classic CAT tools default to them. Rejected as the *unit of storage* for three reasons: French and English regroup sentences freely, so 1:1 sentence alignment breaks constantly in prose of this kind; sentence segmentation of French technical prose (abbreviations, `chap.`, decimals with a comma, code spans) is a source of silent errors; and a 1:1 block skeleton is what lets the target be a plain Markdown file (section 5). Sentences remain useful *inside* a block: the editor may highlight the sentence of the source that matches the cursor, and the memory may search by sentence (section 9).

**Alternative: whole files or sections.** Too coarse: a one-word fix in the French would stale a whole chapter.

### 3.2 What counts as translatable

| Block kind | Treatment |
|---|---|
| Heading, paragraph, list item, blockquote paragraph | Translatable segment. |
| Table cell | One segment per cell with the column header as context. Cells with no letters (numbers, `—`, symbols) are `copy`. |
| Caption (`*Exemple 2-1. …*`, `*Tableau 7-1. …*`) | Segment of kind `caption`. The label word and number are checked, not free: `Exemple`/`Example`, `Tableau`/`Table`, `Figure`/`Figure` with the same number. |
| Callout label (`> **Note**`, `**Point clé**`, `**Attention**`) | Segment of kind `callout-label`, **pre-filled by rule** from a per-locale table in `reader.yml` (`Point clé` to `Key point`, `Attention` to `Warning`, `Sur le terrain` to `In the field`, and so on). Origin `rule`; a human only confirms. |
| Fenced code (`python`, `bash`, `json`, `text`, `powershell`, `dockerfile`, …) | **Translated** as one segment of kind `code`. See 3.3. |
| Fenced block with no language (program output) | Segment of kind `code-output`, kept in lockstep with the code block it follows (3.3). |
| Mermaid | Labels only (3.5). |
| Math written as Unicode text (`ŷ = b + w x`) | `copy`: no letters beyond symbols is detected by rule; a block mixing words and formulas stays translatable and the formula is protected by the parity check (section 8). |
| Raw HTML | None in the corpus (*measured*); the segmenter rejects it until needed. |
| Generated glossary page | Not segmented. It is generated from `glossary.yml` per language (section 9.1). |

### 3.3 Code blocks, prompts and identifiers

**Decision:** the English edition translates code examples and quoted prompts. French string literals, comments, docstrings, prompts and identifiers become translatable. Library names, language keywords, operators, punctuation and already-English identifiers stay as they are (`numpy`, `print`, `prediction`, `y`). This reverses the earlier rule that code was never modified.

*Measured* (and detailed in section 1.5): 106 fenced blocks across the three books. *Fondamentaux du Machine Learning* already uses English identifiers and has almost no French in the code; *Construire un coding agent* has French comments, strings and identifiers such as `lire_fichier`; *De l'assistant à l'agent* has a French system prompt, JSON tool schemas with French names (`verifier_disponibilite_livre`, `titre`) and a French PowerShell comment, plus ten Mermaid diagrams (section 3.5).

#### One segment per fence

**Recommendation:** each fenced block is **one segment** of kind `code` (or `code-output` for a language-less fence that records program output), edited as a whole in a code editor (CodeMirror 6 with the fence's language mode, the same widget family as section 12.1). Do not split the fence into per-line or per-comment segments.

Why, rather than extracting comments and strings as separate segments:

- A listing is a unit that must parse and, when it is executable, run. Identifiers, strings, comments and the following output fence have to stay consistent with each other; a line-level split would let them drift.
- The reader already treats a fence as one annotatable leaf block (`pre`, with a single `data-sid` and a `data-src` range covering the fence in the Markdown; reader SPEC §5.2). Translation segments, annotations and the source map then share the same unit.
- JSON tool schemas and the conversation traces that follow them share names; a whole-block edit makes that obvious.
- Line-level segments would also stale on every whitespace-only rewrap.

A "copy structure" action pastes the source fence so the translator starts from working code and edits the French parts in place.

What is translated inside the fence:

- comments and docstrings;
- string and prompt literals (including the ` ```text ` system prompt of Chapter 3, and user-facing strings in Python);
- identifiers that are French (`lire_fichier` → `read_file`, `verifier_disponibilite_livre` → `check_book_availability`, `titre` → `title`).

A per-book **code-term map** in `<book>/i18n/i18n.yml` records the approved English form of each translated identifier, and is checked like the glossary (section 9). Inline code spans in the prose that contain such an identifier (for example `lire_fichier`) use the same map: they are the exception to identical-span parity (sections 3.4 and 8).

#### Verification

Deterministic checks, run on save and in CI (`reader check --i18n`, section 5.6):

| Kind | Check |
|---|---|
| Every fence | The fence language is unchanged; the block still opens and closes; no raw Markdown leaked into the fence. |
| `python` | The text parses (`ast.parse`). |
| `json` | The text parses (`json.loads`). |
| `dockerfile` | A light syntax check when a checker is available in CI; otherwise the Python/JSON rules do not apply. |
| `mermaid` | Labels only (section 3.5); keywords and arrow syntax unchanged. |
| `text` (prompts) | No syntax; terminology, typography and `french-left` apply. |
| `powershell` / `bash` | No required syntax check in v1 (the only PowerShell in the corpus is a short setup recipe). |

**Runnable listings.** *Measured:* *Fondamentaux du Machine Learning* has 24 Python listings, each followed by a plain output fence, all using NumPy and scikit-learn and calling `print`. *Construire un coding agent* has 20 such pairs (standard library, plus Tree-sitter in some chapters). The conversational-agent book has **no** runnable Python in the Markdown.

For those 44 pairs, CI runs the English listing (and, as a sanity check, the French source listing) in a controlled environment and compares normalised stdout to the following `code-output` segment. A listing that needs an optional dependency (Tree-sitter, a network, a writable layout the sandbox cannot provide) is marked `run: skip` with a reason in `i18n.yml`, keyed by `source_hash`; syntax checking still applies. The PowerShell clone-and-sync recipe is not executed (it mutates a machine and needs the network).

When the translator changes a string or an identifier, they re-run the listing (the editor offers a "run" action for Python) and update the output fence in the same edit. Saving the `code` segment as `translated` is blocked while the following `code-output` is stale or disagrees with a fresh run.

#### Stale triage and anchors

Code fences follow the same content-based identity and stale triage as any other segment (sections 4 and 6). A change to the French fence, including a comment or a string, hashes the whole block and marks the English fence `stale`. The `code-output` that follows is stale when its leading `code` segment is re-translated or when the French output itself changes. Cosmetic whitespace in the French code is bulk-confirmable, like prose.

On the English page, `data-sid` and `data-src` refer to `i18n/en/<file>.md`, exactly as for prose. The lock file ties that English `pre` to the French fence by `segment_id`. An annotation on English code is an ordinary annotation on the English file (section 12.4); one on the French code stays on the French file. Because the unit is the whole fence, a highlight inside the listing still maps through the existing source map (reader SPEC §5.2) to character offsets in that fence.

#### Companion repositories

The complete book points at `jrcligny/workshops-build-conversational-agent` for its workshops (clone instructions in the appendix). The decision to translate code and prompts applies there too: an English reader who copies a tool name from the chapter and then runs the French workshop would see a mismatch. The workshop tree is a separate repository and is **not** in the 45-to-65-day book estimate; it is translated in step with the chapters that refer to it, under the same identifier map. No other companion repository is linked from the current chapters.

### 3.4 Inline Markdown inside a block

Inside a segment the translator edits **raw Markdown text**, not a tag soup:

- **Recommendation:** the target block is raw Markdown, with the source block displayed rendered *and* in raw form. The tool checks **inline parity**: same number and order of code spans, links (identical destination, after cross-reference mapping), emphasis markers balanced, same footnote labels, no raw HTML introduced. A code span is identical to the source, except when its text is a key of the code-term map (section 3.3): then the approved English identifier is required. A "copy structure" button inserts the source's next code span, link or emphasis opener at the cursor.
- **Alternative: XLIFF-style inline codes** (`<g id="1">…</g>`, numbered placeholders). Tags are safer for a CAT engine and miserable to type on an iPad. Rejected for the editor. No CAT exchange format is in scope (section 10).

### 3.5 Mermaid

The corpus has 12 Mermaid blocks (*measured*). Their text is in node labels and edge labels, in French in at least 8 of them.

**Recommendation:** extract labels with a small Mermaid-aware pass (quoted node labels `A["…"]`, `A[…]`, edge labels `-->|…|`, subgraph titles, `title`, participant aliases in sequence diagrams); each label is a segment of kind `mermaid-label`; the target block is the source block with only those labels substituted. Everything else (keywords, ids, arrows) is guaranteed unchanged by the same byte-for-byte check as code. **Alternative:** translate the diagram as one opaque block, by hand. Works for 12 diagrams, and it is the fallback when the extractor cannot parse a diagram.

### 3.6 Tables

One segment per translatable cell, with the column header and the row's first cell as context. The reordered-rows problem that Weblate documents for Markdown tables (identical strings lose context when rows move) does not arise, because identity comes from content and neighbours (section 4), not from a line number.

### 3.7 Cross-references, anchors and links

The reader recognises French cross-references (`Chapitre 4`, `chap. 4`, `Figure 2-1`, `Tableau 7-1`, `partie II`, `annexe A`; reader SPEC §6.6) and French callout labels. A translated text must resolve to the same targets. **Recommendation:**

1. Per-locale recognition tables in `reader.yml` (`locales.en.crossrefs`: `Chapter 4`, `Chapters 7 and 8`, `Figure 2-1`, `Table 7-1`, `Example 3-1`, `Part II`, `Appendix A`; `locales.en.callouts`).
2. **Anchors are language-neutral.** The `id` of a heading in the English page is computed from the **source heading** (the French slug), not from the English heading, so `#la-forme-close` is the same fragment in both editions and links between pages never depend on the translation. The English slug may be added as a second id later. Link destinations in the target must equal those of the source (the parity check).
3. Links to other Markdown files (`NN-x.md#anchor`) keep their destination; the renderer rewrites them to the page URL of the **same language** when the target page exists, otherwise to the French page.
4. A piece's `id` is the URL segment and is language-neutral (`chapter-2`); only the book slug may differ (section 11.1).

### 3.8 The bilingual-term pattern (a content problem)

The French books introduce a term with its English equivalent: `Une *régression linéaire* (*linear regression*) décide que…`. The reader detects this pattern and gives the first occurrence a `def-<id>` anchor. In English the parenthetical is redundant. **Recommendation:** the translator writes `A *linear regression* decides that…`; the segment may legitimately **drop** the parenthetical (an allowed exception of the parity check, listed in `i18n.yml`: `bilingual_terms: drop | keep-source-term`). The `def-<id>` anchor attaches, in the English render, to the first occurrence of the approved English term in the segment **aligned with** the French definition (alignment is known, section 4). This needs a small renderer change (section 11.5) and is the one place where the reader must learn about alignment.

### 3.9 Other conventions that need rules, not luck

Decimal comma to decimal point in prose and tables (`2,8` to `2.8`) but not in code output, which already uses points; thousands separators; `« »` to quotation marks; non-breaking spaces before `:`, `;`, `?`, `!` removed; sentence-case French headings to **title case** for levels A and B as the O'Reilly guide requires (`STYLE.md` says the French books deliberately use sentence case; the English edition follows the guide — **decision**). `vous` and `on` become `you`. These go to the per-book translation style guide `<book>/i18n/en/STYLE.md`, and the mechanical ones become checks (section 8).

## 4. Segment identity: reusing content-based anchoring

A translation must stay attached to its source block the way an annotation stays attached to its passage (annotation SPEC §5.1, §9): by content, not position.

### 4.1 Block fingerprint

For each segment, the segmenter computes, on the normalised source (`normalizeSource`: NFC, `\n`):

- `source_hash`: SHA-256 (first 16 bytes) of the block's raw Markdown;
- `kind`, `ord` (index among blocks of the file), `heading_path`;
- `prefix`, `suffix`: the neighbouring blocks' hashes (two on each side) and, as in annotations, text context (3 lines, 32 to 200 characters) for the fuzzy step.

A segment also has a `segment_id` (ULID) minted once when it first appears, and it never changes. Translations and annotations on the translation refer to it.

### 4.2 Aligning revisions (the same algorithm as annotation re-anchoring)

On every new default-branch commit that touches a source file, the worker diffs the **sequence of block hashes** of the old and new revision (patience or Myers diff, the way `git diff` aligns lines), then:

1. Blocks equal in both: same `segment_id`, `source_unchanged`.
2. Inside a replaced hunk, pair old and new blocks of the same `kind` in order when text similarity is at least the re-anchoring threshold of annotation SPEC §9.2 (token trigram Jaccard); a pair is `source_changed` and keeps the `segment_id`.
3. An old block with an identical hash elsewhere in the chapter or book (a moved paragraph, a split or merged chapter, annotation SPEC §9.6) is `source_moved`: translation follows, no stale.
4. Unpaired old blocks are `source_removed`; unpaired new blocks get a new `segment_id` (`segment_registered`).
5. Renames use `git diff -M50%` and the `aliases` of `book.yml`, exactly as for annotations.

This is the same library as the annotation re-anchoring; only the unit differs (a whole block, rather than an arbitrary quote). A score never decides anything for the human (rule 9.7), it only proposes the pairing.

### 4.3 Classifying a change

| Class | Test | Effect |
|---|---|---|
| `none` | Equal after normalisation (whitespace, NFC, Markdown re-wrapping) | No event. |
| `cosmetic` | Differs only in punctuation, spacing or a typo, edit distance small relative to length | Stale, **bulk-confirmable**: the queue shows all cosmetic changes of a chapter at once, with diffs, for one explicit confirmation. |
| `substantive` | Anything else | Stale, individual triage. |

Classification only orders the queue and enables bulk confirmation; **it never confirms by itself**.

## 5. Where translations live

### 5.1 The question

The annotation SPEC chose Postgres as the source of truth, and the service never writes to the repository (D3, D7). Translations differ from annotations in kind: an annotation is workflow metadata, short-lived, about the book; a translation is **a published edition of the book**, long-lived, to be diffed, reviewed in a pull request, licensed and published by the static site.

### 5.2 Options

| Option | For | Against |
|---|---|---|
| **A. Postgres only**, site built from the API | One store, like annotations. | GitHub Pages must build from a private service behind Cloudflare Access, so CI needs a service token, the published edition is not reproducible from a git SHA, and the only copy of an entire edition sits in a single-node database that the annotation SPEC accepts losing a few minutes of (§13.5, §15). Rejected. |
| **B. Files only**, edited in Codespaces | Git-native, no service, trivial publishing. | Stale detection is file-level (git diff of the source versus the translation commit): one typo in the French stales a chapter; no memory, no review queue, no MCP, no per-segment progress. Fine as phase 1, not as the end state. |
| **C. Both: DB is the workspace, Markdown generated and committed through a PR** | Git is the edition; the DB provides workflow, memory, review, history, MCP and a good UI. | Two representations of a segment, so a sync rule is needed (5.4); the service needs a way to write (5.5), which breaks D7. |
| **D. Third repository for translations** | Blast radius of a write key limited to translations. | Pins and cross-repository builds for the site; annotations on target text would have to anchor in another repository. Rejected for now, kept as the fallback if a write credential on the books repository is refused. |

### 5.3 Recommendation: C, with git as the source of truth for text

**Files are the product; the database is the cockpit.**

```text
<book>/
  book.yml  glossary.yml  annotation-categories.yml  reader.yml          (existing)
  NN-chapter.md ...                                                      (French source, unchanged)
  i18n/
    i18n.yml                        per-book rules: code/strings, bilingual terms, copy rules
    en/
      STYLE.md                      translation style guide
      book.yml                      titles, slug, status per piece (overlay on ../book.yml)
      NN-chapter.md                 translated text: same block skeleton as the source
      NN-chapter.lock.json          source hashes the translation was made against
      glossary.md                   generated from glossary.yml (i18n.en)
```

**The block-skeleton invariant.** `i18n/en/NN-chapter.md` is generated by substituting each translated segment into the structure of the French source: same block kinds in the same order, same code blocks, same tables. A translator may leave a segment `skipped` (kind `merged-into-previous`, `not-applicable`, with a reason) but cannot add or reorder blocks. This invariant makes alignment **deterministic**, so a file edited by hand can be **imported back reliably**. The invariant also lets the target be validated in CI with no database.

**The lock file** is the git-visible stale signal and the contract between the service and the CLI. Per chapter:

```json
{
  "lock_version": 1,
  "lang": "en",
  "source": "03-ch02.md",
  "source_sha": "c4f0…",
  "segments": [
    { "id": "01J…", "kind": "paragraph", "source_hash": "9a3f…", "state": "reviewed", "origin": "human" },
    { "id": "01J…", "kind": "caption",   "source_hash": "41bd…", "state": "translated", "origin": "rule" }
  ]
}
```

`state` in the lock is `translated` or `reviewed` only (drafts are not in git). The id, state and origin are repeated here so that the file tree alone reconstructs the segment registry (the DB is rebuildable from git plus the event export, never the reverse alone).

**No markers inside the Markdown.** There are no `<!-- seg:… -->` comments: they would pollute the text, the source map, and every annotation anchor. Alignment is the skeleton plus the lock.

### 5.4 Synchronisation rules

1. **In flight = database.** Drafts and unpublished `translated` versions live in Postgres.
2. **Published = git.** When the service sees, by polling, a default-branch commit that changes `i18n/<lang>/…`, it ingests the file as `translated` events with `origin: git_import` (through the skeleton alignment), for every segment whose text differs from the projection.
3. **Conflicts are triaged, never merged silently.** If a segment has an unpublished newer version in the database *and* git changed it, the segment gets a `conflict` flag and the human chooses (keep mine, keep git, edit). Same shape as annotation triage.
4. The real `published_in_sha` is recorded when the default branch contains the file (the same rule as `resolved_in_sha`, annotation SPEC §8.2: always a real default-branch commit, never `pending`).

### 5.5 How the service publishes (and what it changes in D7)

D7 says the service only reads the repository, with a read-only deploy key. Publishing needs a write. Three ways, in order of increasing change:

1. **Patch bundle (phase 2, no new credential).** The app builds a `git`-applicable patch of `i18n/<lang>/…` for the chapters ready to publish and offers it as a download or a button that opens it in Codespaces; the human commits it. Zero change to D7.
2. **Pull request by a dedicated GitHub identity (phase T3, decided).** A bot account or a fine-grained token that can only open pull requests on branches touching `i18n/**` (`contents: write` and `pull_requests: write` limited to that path prefix). `main` is protected by a required review so the credential can **never** change published content directly. The AI batch-runner identity of the annotation module (annotation SPEC §14) is separate and keeps its distinct label. This **amends D7 for the translation module only**: the annotation module stays read-only on the books repository; the translation module, from T3, may open those `i18n/**` pull requests. Phase T2 still uses the patch bundle and does not receive this credential.
3. **Not chosen:** a GitHub Action in the books repository that pulls the export from the service through Cloudflare Access and opens the PR with `GITHUB_TOKEN`.

The published edition is the **merged file in git**, so the site build stays reproducible from one SHA.

### 5.6 CI checks in the books repository (non-blocking for the source)

`reader check --i18n` (a new subcommand) validates, for each `i18n/<lang>/*.md`, the skeleton parity with the French file at the same commit, the lock file, the hard checks of section 8, and the code syntax and runnable-listing checks of section 3.3. Skeleton, code-structure or code-output errors **fail** the pull request that introduces them (they break the site or ship a listing that does not run). Staleness only **reports** (a job summary: "37 stale segments in 4 chapters"); it never blocks a French merge, in line with D10.

## 6. Source changes and the stale queue

### 6.1 Three state dimensions

The annotation SPEC separates `status`, `anchor_state` and `triage` (§7.1). The translation of one segment into one language gets the same treatment, which also answers the requested list (untranslated, draft, translated, reviewed, stale):

| Dimension | Values | Meaning |
|---|---|---|
| `workflow` | `untranslated`, `draft`, `translated`, `reviewed`, `skipped` | Where the human work is. `draft` is an unsaved-as-version buffer. `translated` means the translator declared it done (hard checks pass). `reviewed` means the owner has approved it (self-review is allowed; there is no second reviewer). |
| `freshness` | `current`, `stale`, `orphaned` | Against the current source block. `stale`: the source block changed since this translation (or since it was last confirmed). `orphaned`: the source block no longer exists. |
| `publication` | `unpublished`, `published` (with `published_in_sha`) | Whether the text is on the default branch. |

**Stale is a flag, not a workflow state**, deliberately: a typographic confirmation can return a `reviewed` segment to `reviewed` and `current` in one click. The user-facing label is derived: `stale` wins over `translated` and `reviewed` until triage. Self-review does not change this: `reviewed` is still a distinct, explicit step. A *substantive* confirmation does not keep the reviewed stamp (section 6.2).

Two further, derived flags: `term_stale` (the glossary entry for a term in this segment changed after the translation, section 9) and `conflict` (section 5.4).

### 6.2 The triage decisions

When a segment goes stale a human chooses (the annotation triage, adapted; there is no "resolve"):

| Decision | Effect |
|---|---|
| **Still valid** | The translation stays, and records the new `source_hash` it is valid for. If the source change was **substantive**, `workflow` drops back to `translated` and the segment needs a fresh self-review. If the change was typographic or otherwise non-substantive, `workflow` is unchanged (`reviewed` stays `reviewed`). |
| **Update** | The human edits the translation; a new version is created; `workflow` goes back to `translated` and needs a fresh self-review. |
| **Retranslate** | The old text is discarded as a starting point; the editor opens empty (with the old version available in history). |

For an `orphaned` segment: **Archive** (keeps the text in history for memory) or **Re-attach** to another source segment (the app proposes candidates by similarity, the same way annotation SPEC §9.6 re-creates annotations with `supersedes`).

The **triage queue** is a view of the translation UI: per chapter, ordered by `cosmetic` first (bulk-confirmable) then `substantive`; each item shows a word diff of the source (old versus new), the current translation, the glossary hits, and the open annotations on the block. An AI may *propose* a decision through MCP (`propose_stale_verdict`), a `commented` event with a `verdict`, as annotation SPEC §11.6 does; only a human triages (D9).

### 6.3 How it plugs into the service

The translation work is a job type of the **translation** worker, in schema `translation`, not a job of the annotation module. After a new default-branch commit is visible (the platform git-mirror poll, the same five-minute interval as annotation SPEC §10.4), that worker runs `segment_reconcile` for the changed source files (section 4.2) and the `ingest_translation_files` step (section 5.4) for changed `i18n/` files. Both are idempotent and keyed by `(repo, sha, path)`. The annotation worker may re-anchor annotations on the same commit independently. Neither worker calls the other. No webhook, no new inbound path.

## 7. Roles and permissions

Principals map to actors through the existing allowlist (annotation SPEC §14.3). Jean-Rémy is the only human translator and reviewer, so there is no assignment, no separate reviewer role, and no `require_distinct_reviewer` flag. Additional roles, in the authorization matrix (§14.5):

| Role | May |
|---|---|
| `translator` | The owner's role: edit drafts, mark `translated` and `reviewed`, self-review (including "request changes" on an earlier version), triage stale, create annotations. |
| `ai-reader` | Read segments, context, glossary, memory (MCP). |
| `ai-judge` | Add comments and verdicts (MCP). Findings only; never a translation text. |

The AI never writes `translated`, `reviewed`, a triage decision, or anything that publishes (D9).

## 8. Checks

Deterministic checks run on a draft as the human types and again when a version is saved. Each has an id, a severity and a message.

| Id | Severity | Check |
|---|---|---|
| `kind-parity` | error | The target block has the same Markdown kind as the source (heading level, list marker kind, table cell). |
| `code-spans` | error | Inline code spans are in the same order; each is identical to the source, or is the approved English form of a key in the code-term map (section 3.3). |
| `links` | error | Same number of links; each destination equal to the source's, after cross-reference mapping. |
| `emphasis` | error | Balanced `*`, `**`, `_`; same footnote labels; no raw HTML introduced. |
| `numbers` | error | Digit sequences preserved, modulo the decimal comma to point rule; equations (Unicode math) unchanged. |
| `crossrefs` | error | The same set of cross-references (`Chapitre 4` and `Chapter 4` refer to the same chapter), and the caption label and number unchanged. |
| `code-structure` | error | A fenced `code` segment keeps the source fence language, keywords and operators; library names are unchanged; French identifiers match the code-term map; the block parses (section 3.3). Replaces the former `code-unchanged` byte-for-byte rule. |
| `code-output` | error | A `code-output` fence equals the normalised stdout of the preceding runnable listing, when a run is required (section 3.3). |
| `french-left` | warning | The target still looks French (stop-word detection) or equals the source although the source has letters (`strict-same`). |
| `typography` | warning | `« »`, non-breaking spaces before `:;?!`, straight versus curly quotes, ellipsis, title-case rule for levels A and B. |
| `terminology` | warning, error for `avoid` | See section 9. |
| `length` | info | The target is an outlier of the length ratio (a skipped sentence is often a short target). |
| `spelling` | info | Optional Hunspell `en-US`; no grammar server (a LanguageTool instance costs memory the VPS does not have). |

**Errors block `translated`, not saving a draft.** Warnings never block but are visible in the review and in a per-chapter report. The CI check of section 5.6 requires the errors in this table, including `code-structure` and `code-output` on chapters that have fences.

## 9. Terminology and memory

### 9.1 Glossary: extend `glossary.yml`

The existing entries already carry an `en` field for the French-English glossary table (`en: "*machine learning*"`), 253 entries across the three books. **Recommendation:** one glossary per book, with a per-language block, so that the French and English forms of a term sit in the same entry and the same reviewed commit. Schema version 2:

```yaml
schema: 2
entries:
  - id: apprentissage-automatique
    term: apprentissage automatique
    definition: Ajustement des paramètres d'un modèle à partir d'exemples
    introduced: "1"
    forms: [apprentissages automatiques]
    i18n:
      en:
        term: machine learning              # the approved translation
        forms: [machine-learning]           # accepted variants (matched in the target)
        avoid: [automatic learning]         # forbidden renderings
        definition: Fitting a model's parameters from examples
        status: approved                    # proposed | approved | deprecated
        note: Never "automatic learning"; "ML" only after first use.
```

- `en` (the legacy field, a Markdown string used as the table column) becomes **derived**: `i18n.en.term` when present. The migration is mechanical and the loader keeps reading `en` for schema 1.
- `i18n.<lang>.definition` supplies the English tooltip text; **its translation is part of the work**: 253 short definitions, a good first task for the pilot.
- The English glossary page (`i18n/en/glossary.md`) is generated from the same file by `gen-glossary --lang en`: its columns become *English term, French term, Definition, Chapter*.
- **Alternative: a separate `glossary.en.yml`.** Simpler diffs, but the two files drift and a term can be added in one language only. Rejected.

### 9.2 Terminology checks

Deterministic, no model:

1. For each source segment, the reader's own glossary matcher (reader SPEC §6.2, including `forms`, `aliases`, longest match, accent rules) finds the French terms present.
2. The target must contain the approved English term or one of its `forms` (case-insensitive, with simple plural handling). If not: `terminology` warning "*machine learning* expected for *apprentissage automatique*".
3. An English `avoid` form in the target is an error.
4. Drift report (per book, on demand): the same French term rendered several ways across the translated text, computed from alignment; the human decides which becomes the approved term.
5. When an entry's `i18n.en` changes after a segment was translated, the segment gets `term_stale` and a one-click review ("apply the new term" or "still fine").

**Limitations:** no morphological analysis of English beyond plurals and `forms`; a term inside a code span is ignored; a term the glossary lacks cannot be checked. Cross-book consistency (`construire-agent-conversationnel` and `construire-coding-agent` share vocabulary) is by shared terms across glossaries: the checker also looks up *other books'* entries when a term is absent from the current book's glossary, and suggests importing.

### 9.3 Translation memory: kept deliberately small

**Recommendation:** no TM subsystem. The memory is a query over reviewed (and, on request, translated) segments in Postgres: an exact-hash lookup, then `pg_trgm` similarity on the normalised French text, reranked by token Levenshtein, across all three books, with the matches shown in the editor with a diff against the current source. Reviewed-only by default, so a bad draft does not propagate.

**Challenge:** a TM pays off when text repeats. These books are literary prose and rarely repeat at the paragraph level. The real value is **re-translation after a source edit**, which is the stale queue (the previous translation is the best "fuzzy match" there is), plus the boilerplate: callout labels, captions, headings such as *Objectifs* and *Points clés*, short table cells. Expect low hit rates on prose and do not build a sentence-level TM or an alignment tool.

## 10. Alternatives considered and rejected

**Decision:** the translation workflow is built entirely in book-studio. No external CAT or localization platform is integrated. There is no requirement to export or import PO, XLIFF or TMX; a later export of those formats remains a possible idea if an external translator ever appears, and is not designed here. The published edition is the Markdown tree in git (`i18n/en/*.md`); `reader check --i18n` validates it and the service ingests it (section 5.4). Machine-translation services (DeepL, Google Translate, and similar) are excluded; the only AI is the review-only checker of section 1.4, through MCP.

The tools below were considered and rejected. Jean-Rémy translates alone, so the collaboration features that make Weblate or Crowdin attractive do not apply. A one-day Weblate spike is not recommended: even a comfortable solo editor would be a second system next to the reader, the stale triage and the annotation anchors, and the owner has ruled out external tools.

- **Weblate.** Mature Markdown support and a web editor, but it is the source of truth for translations (edited Markdown is not imported back), its unit identity is its own, and it wants about 3 GB of RAM on a VPS already budgeted for the annotation stack. Collaboration is its main strength, unused here.
- **po4a.** A files-only PO workflow that marks changed paragraphs fuzzy; no editor (so no iPad story) and weak on GFM tables (915 table rows in the corpus, *measured*).
- **Crowdin.** A polished SaaS Markdown editor; not self-hostable, and memory and history would live outside the project.
- **Tolgee, Pontoon.** Aimed at application strings, not long Markdown documents.
- **OmegaT.** A capable desktop CAT tool, unusable from an iPad.
- **Machine-translation APIs** (DeepL, Google Translate, and similar). Excluded: they would be a drafter by another name.

## 11. The reader and the site

### 11.1 Routing and URLs

**Decision:** book slugs are translated in English URLs. Piece ids stay identical.

- French URLs are unchanged: `/<base>/<book-id>/<piece>/`, where `<book-id>` is the stable `id` of `books.yml` (today `construire-agent-conversationnel`, `construire-coding-agent`, `fondamentaux-machine-learning`).
- English URLs are `/<base>/en/<english-slug>/<piece>/`. Under the default base that is `/ai-generated-books/en/from-assistant-to-agent/chapter-3/`. Astro's built-in i18n routing supports this: `locales`, `defaultLocale: "fr"`, `prefixDefaultLocale: false`, per-language `fallback` and `fallbackType: "rewrite"` (Astro documentation).
- **Piece ids are language-neutral** (`chapter-2`, `part-1`, `preface`, `glossary`, `conclusion`, `appendix-a`), the URL segment already specified in reader SPEC §3. Renaming a chapter file does not change the URL; renaming a piece id does, in both languages at once.

The English slug and title live on the book catalog, so the site can build the map without walking chapter files. In `books.yml`:

```yaml
books:
  - id: construire-agent-conversationnel   # stable key; French URL segment; data-model `book`
    title: "De l'assistant à l'agent : anatomie d'un agent conversationnel"
    lang: fr
    dir: construire-agent-conversationnel
    i18n:
      en:
        slug: from-assistant-to-agent
        title: "From assistant to agent: anatomy of a conversational agent"
  - id: construire-coding-agent
    title: Construire un coding agent
    lang: fr
    dir: construire-coding-agent
    i18n:
      en:
        slug: building-a-coding-agent
        title: Building a coding agent
  - id: fondamentaux-machine-learning
    title: Fondamentaux du Machine Learning
    lang: fr
    dir: fondamentaux-machine-learning
    i18n:
      en:
        slug: fundamentals-of-machine-learning
        title: Fundamentals of machine learning
```

`<book>/i18n/en/book.yml` may repeat or override the English title of a piece; it does not change the book slug (one slug per book, in `books.yml` only). The `id` is never used as the English slug.

Those three slugs are the ones I would ship. They follow the English title (or, for *Construire un coding agent*, the same "building a …" shape as the French directory). They can be changed later by adding the old slug to `i18n.en.aliases` and keeping a redirect.

**Redirects and mapping.** The language switcher, `hreflang`, the sitemap and fallback pages use a single map `book-id ↔ english-slug`, plus the shared piece id:

| French | English |
|---|---|
| `/construire-agent-conversationnel/chapter-3/` | `/en/from-assistant-to-agent/chapter-3/` |
| `/construire-coding-agent/chapter-2/` | `/en/building-a-coding-agent/chapter-2/` |
| `/fondamentaux-machine-learning/glossary/` | `/en/fundamentals-of-machine-learning/glossary/` |

GitHub Pages has no server-side redirect. The build also emits a static redirect page (meta refresh and a canonical link, excluded from the sitemap and from `hreflang`) at `/en/<book-id>/<piece>/`, so a guessed English URL that still uses the French id lands on the translated slug. Aliases of a retired English slug get the same treatment. The French URL never changes.

- Titles in the navigation, breadcrumb, pager, search results and tooltips use the language's titles and carry `lang="en"` (they carry the book language today, reader SPEC §2.3).

### 11.2 Partial publication of a chapter

**Decision:** a chapter may be published in English before every segment is `translated` or `reviewed`. There is no 100-percent gate and no automatic withdrawal of a chapter that has stale segments.

**Default rendering (recommended; pending confirmation, section 17).** The English URL `/en/<english-slug>/<piece>/` is published when the chapter is listed. Inside the article:

- segments that are `translated` or `reviewed` and `current` render in English, with `lang="en"` on the block if it is useful to mark the mix;
- **untranslated or stale** segments render in **French**, with a visible “not yet translated” marker and `lang="fr"` on that block (stale English is not shown in place of the source);
- the chapter chrome shows **translation progress** (for example, “12 of 40 segments translated”);
- `<article>` may stay `lang="en"` as the page language, with the French blocks overriding via `lang="fr"`.

A chapter with no translated segment yet is still reachable at the English URL, as a page of French blocks with markers, plus a link to the French canonical URL. Planned pieces stay grey in the navigation, as they already do.

This presentation is the default the rest of the design assumes. Confirming or replacing it is the remaining sub-question in section 17.

### 11.3 `hreflang`, canonical, switcher

Emit `<link rel="alternate" hreflang="fr">`, `hreflang="en"` and `hreflang="x-default"` (pointing at French) for a pair of chapter URLs once the English URL is published, including a partially translated chapter (section 11.2), using the slug map of section 11.1 (never the French id on the English side, never a redirect URL). Each page is canonical to itself; `<html lang>` is the chrome language and `<article lang>` is `en` on an English URL, with `lang="fr"` on blocks that still show the French source. The header gets a language switcher that follows the same map: the same piece id in the other language when that piece has an English URL, otherwise the other language's book page. Sitemap entries per language, English entries under the translated slug.

### 11.4 Search

Pagefind currently runs with `--force-language fr` because the chrome is English and the content French (reader SPEC §7). With English articles, build one index per language subtree (each with its own `--force-language`) or rely on the `lang` of the article; the search dialog searches the current language.

### 11.5 Renderer changes

All additive, none touching the French rendering:

1. A `locale` option on `render()`: recognition tables for cross-references and callouts (3.7), per-locale glossary (the `i18n.<lang>` entries) for tooltips, caption and figure patterns.
2. Heading ids from the **source** (the French slug) when rendering a target file (3.7).
3. Definition anchors (`def-<id>`) attached through alignment (3.8): `render()` receives an optional map `segment → definition entry id` derived from the lock.
4. The reader SPEC rule "Book content … is never translated by the reader" (language rule, top of the reader SPEC) changes to: **the reader never translates; it renders translated Markdown the same way as the French**. The rendering is still `render(md) → { html, sourceMap }`, so source maps, `data-sid` and annotation capture work unchanged on `i18n/en/*.md`.
5. A new endpoint family for the editor: `page.json` gains `lang`, `aligned_source`, and per-block segment ids (`data-seg`).

The chrome (`aria-label`s, buttons) is already English; with English as the only target language, there is no message catalog to design.

### 11.6 Colophon

Each English book carries a short colophon (on the book home, and optionally in the back matter): **“Translated by Jean-Rémy Cligny. AI-assisted review.”** Origin proportions (how many segments were human-written versus later checked) are **not** shown. The data may still be stored for the translator; it is not part of the public credit line.

## 12. The editor

In the annotation app mode of the reader (reader SPEC §12), as a new *translate* view and a *review* view next to the existing reading and triage views.

### 12.1 Translate view

- **Layout.** Landscape iPad: source column (rendered, with glossary highlighting) and target column (editor) **side by side, scroll-locked block by block**. Portrait: stacked, one block at a time (source above, editor below), with *next / previous / next untranslated* buttons within thumb reach. Desktop: the same two columns plus a right sidebar.
- **Editor widget.** CodeMirror 6 in the target cell (a plain `textarea` fallback): reliable on mobile Safari, supports a Markdown mode, inline lint markers, and keyboard shortcuts for an attached keyboard. For a `code` or `code-output` segment the same widget uses the fence's language mode (Python, JSON, and so on) and a "run" action for Python listings (section 3.3). **Alternative:** Monaco; rejected, it does not support touch devices. A rich-text (WYSIWYG) editor is rejected because the target is Markdown and the parity checks need the raw text.
- **Live preview.** The block is rendered with the same `render()` in the browser (it is pure and runs in Node and in the browser, reader SPEC §2) next to the source rendering.
- **Side panels** (collapsible, one at a time on iPad): glossary hits of the block with the approved English and a tap to insert; memory matches with a diff; checks of section 8; open annotations on the French block; AI checker findings (section 1.4), shown after a segment is saved, never as a draft of the target text.
- **Autosave** the draft after a short pause into the draft table. An offline IndexedDB buffer, flushed on reconnection, is useful later (the service is behind Cloudflare and a tablet loses connectivity) but is not in the current phases.
- **Actions**: save draft, mark translated (blocked by errors), skip with a reason, translator's query (2.2), mark for term review.
- **Keyboard and touch** parity is a requirement, not a polish item: every action has a visible button of at least 44 points and a shortcut.

### 12.2 Progress

Per chapter and per book: counts and a bar for each `workflow` value, number of stale, open annotations, open conflicts, estimated remaining words, the checks with errors, the last publication SHA. A book dashboard lists chapters with their *ready for translation* flag (2.1). Progress is derived from the projection, never stored by hand.

### 12.3 Review view

- **Segment review** (self-review): source, translation, diff against the previous version, checks, history of `translated` versions, buttons approve or request changes (with a comment and an MQM-style category). The owner can walk a whole chapter in order and approve a range of segments with no findings. There is no assignment and no rule that the reviewer differ from the translator.
- **Reading review** (proofreading) is the reader in app mode on `i18n/en/*.md` at a `ref`: the owner reads the English page as a reader will and annotates it as in the French. This only works on text that is **in git**, i.e. published or in an open PR branch; unpublished drafts are reviewed segment by segment.

### 12.4 Annotating translations (no module coupling)

An annotation on translated text is an ordinary annotation (annotation SPEC §5 and §3.6). The annotation module **does not import** the translation module. It already anchors on a file in the git tree at a SHA; a translated chapter is just another file.

- The target `source` is the path of that file, for example `<book>/i18n/en/03-ch02.md`.
- An optional `lang` field (`fr` by default, `en` here) is a denormalised filter, derived from the path (`i18n/<lang>/`) when the path matches, otherwise `fr`. The annotation module does not read translation state, lock files or `tr_*` tables to set it.
- Re-anchoring and triage use `src/shared/anchoring` on that file's text, as for any other Markdown file. When the English file changes, those annotations go through the usual triage; the translation module's stale queue on the same commit is a separate event stream.
- Translation-oriented categories, if wanted, live as book configuration in the books repository (`<book>/i18n/en/annotation-categories.yml`), which the annotation loader already knows how to merge (annotation SPEC §6.1). A suggested set is MQM-inspired: `mistranslation`, `omission`, `addition`, `untranslated`, `terminology`, `register`, `typography`, `locale`, `fluency`, plus `translator_query` on the French side (2.2).
- Side-by-side display of the French source next to an English annotation belongs in the **translation** UI, which may read the annotation module's API (the annotation module is allowed to be called over HTTP, like any client). The annotation UI itself does not open translation tables. A convention — the French file is the same path with `i18n/en/` removed — is enough if a later annotation view wants a hint, and is still not an import.

This only works because published translations are files in git (section 5). An edition that lived only in Postgres would have forced a second kind of anchor, and a coupling.

## 13. Data model

Same conventions as the annotation SPEC (§4): an append-only events table with a JSON Schema payload, projections updated in the same transaction by one write function, idempotency keys, optimistic `expected_seq`. The tables live in a Postgres schema named **`translation`**, not beside the annotation tables and not in the same schema. Shared helpers (ULID, envelope, write path) come from `src/shared/git`. The annotation module's tables are not referenced.

### 13.1 Tables

| Table | Content | Mutability |
|---|---|---|
| `tr_events` | Every translation-side and source-side event | **Append-only** (triggers and privileges as for `events`) |
| `tr_segments` | Projection: one row per `segment_id`: book, source path, kind, ord, heading path, current `source_hash`, normalised source text, prefix, suffix, `base_sha`, `removed_sha` | Write path only |
| `tr_state` | Projection: one row per `(segment_id, lang)`: `workflow`, `freshness`, `publication`, flags, current text, `translated_source_hash`, versions count, last actor | Write path only |
| `tr_drafts` | Current unsaved draft per `(segment_id, lang, actor)` | **Mutable**, the only one |
| `tr_checks` | Latest check results per `(segment_id, lang)` | Recomputed |
| `glossary_cache` | Glossary entries (with `i18n`) read from the repository at `processed_sha` | Rebuildable cache |

Drafts are **not** events: an autosave every few seconds would flood an append-only table. A draft becomes an event when the human saves a version.

### 13.2 Events

```sql
CREATE TABLE tr_events (
  seq          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id     text   NOT NULL UNIQUE CHECK (event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  segment_id   text   NOT NULL CHECK (segment_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  repo_id      bigint NOT NULL REFERENCES repos(id),
  book         text   NOT NULL,
  lang         text,                                  -- NULL for source-side events
  payload      jsonb  NOT NULL,                       -- validated against translation-event.schema.json
  type         text GENERATED ALWAYS AS (payload->>'type') STORED,
  actor_kind   text GENERATED ALWAYS AS (payload->'actor'->>'kind') STORED,
  actor_id     text GENERATED ALWAYS AS (payload->'actor'->>'id') STORED,
  on_behalf_of text GENERATED ALWAYS AS (payload->'on_behalf_of'->>'id') STORED,
  principal    text,
  dedupe_key   text UNIQUE,
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (type IN ('segment_registered','source_changed','source_moved','source_removed',
                  'translated','reviewed','stale_triaged','skipped','reopened',
                  'commented','published','imported'))
);
```

| Type | Written by | Notable fields |
|---|---|---|
| `segment_registered` | Service | `source_path`, `kind`, `source_hash`, `base_sha`, `heading_path`, `ord` |
| `source_changed` | Service | `old_hash`, `new_hash`, `change_class` (`cosmetic`, `substantive`), `score`, `base_sha` |
| `source_moved` | Service | `source_path`, `ord`, `base_sha` |
| `source_removed` | Service | `base_sha` |
| `translated` | **Human**, or Service for `rule`, `git_import` | `text`, `source_hash` (what it was made against), `origin` (`human`, `tm`, `rule`, `git_import`), `checks` (a snapshot) |
| `reviewed` | **Human** | `decision` (`approve`, `request_changes`), `note`, `category` |
| `stale_triaged` | **Human** | `decision` (`still_valid`, `update`, `retranslate`, `archive`, `reattach`), `source_hash`, `reattach_to` |
| `skipped` | Human | `reason` |
| `reopened` | Human | `reason` |
| `commented` | Human or AI | `body`, `reply_to`, `verdict` (AI proposals, including `proposed_stale_decision`) |
| `published` | Service | `published_in_sha`, `path` (the default-branch commit that contains the text) |
| `imported` | Service | `source_sha`, `path`, `count` (a file ingestion batch, for audit) |

The schema enforces who may write what, as the annotation schema does: `reviewed`, `stale_triaged`, `skipped`, `reopened` and human `translated` need `actor.kind = human`. AI actors write only `commented` (findings), with `model` and `on_behalf_of`.

### 13.3 Projection rules (outline)

- `workflow`: `untranslated` until a `translated` event; `translated` after it; `reviewed` after an `approve` with the same `source_hash`; back to `translated` after a new `translated` or a `request_changes`; `skipped` after `skipped`, `reopened` clears it.
- `freshness`: `stale` after `source_changed` (unless the translation's `source_hash` already equals the new one); back to `current` by `stale_triaged` with `still_valid` (and the new hash) or by a `translated` whose `source_hash` equals the current source hash; `orphaned` after `source_removed`.
- `workflow` after `still_valid`: unchanged when the source change was not substantive; set back to `translated` (and therefore in need of a fresh self-review) when the change was substantive (section 6.2).
- `publication`: `published` when a `published` event records a real default-branch SHA whose file text equals the current text; any new `translated` makes it `unpublished` again until the next publication.
- The projection is a cache: `tr rebuild-projection` replays the events into a scratch table and a test compares it with the live tables.

### 13.4 Translation memory query (outline)

```sql
-- fuzzy matches for one source segment, reviewed translations only
SELECT s.segment_id, s.source_text, t.current_text, similarity(s.source_text, $1) AS score
FROM tr_segments s JOIN tr_state t USING (segment_id)
WHERE t.lang = $2 AND t.workflow = 'reviewed' AND s.source_text % $1
ORDER BY score DESC LIMIT 5;      -- pg_trgm GIN index on source_text; rerank in the app
```

### 13.5 Export

`annot export` gains `--kind translations`: one JSONL line per event of `tr_events`. The nightly CronJob snapshot (annotation SPEC §15) includes `tr_events`; with git as the source of truth for published text, the loss window on a crash affects **drafts and unpublished versions only**, and the editor shows "unpublished work" per chapter so the owner knows what is at risk.

## 14. AI contract and MCP tools

Same rules as annotation SPEC §11: the AI proposes, a human decides; every AI event carries `model` and `on_behalf_of`; text fields are editorial content. The MCP server (annotation SPEC §11.8) gets a translation tool set for the **checker only**. Grok is the model: server-side tools **provide context and record findings**; they do not call a model themselves, and they never submit a translation.

| Tool | R/W | Event | Minimum role |
|---|---|---|---|
| `list_segments` | Reads | none | `ai-reader` |
| `get_segment` | Reads | none | `ai-reader` |
| `get_translation_context` | Reads | none | `ai-reader` |
| `lookup_term` | Reads | none | `ai-reader` |
| `check_terminology` | Reads | none | `ai-reader` |
| `list_stale` | Reads | none | `ai-reader` |
| `search_memory` | Reads | none | `ai-reader` |
| `add_translation_comment` | Writes | `commented` (with `verdict`) | `ai-judge` |
| `propose_stale_verdict` | Writes | `commented` with `proposed_stale_decision` | `ai-judge` |

- `list_segments` can filter for segments that are `translated` or `reviewed` and have no checker findings yet, so the default workflow is: save, then let Grok check what is waiting.
- `get_translation_context(segment_id, lang)` returns what a checker needs in one call: the source block, the two neighbours on each side with their current translations, heading path, kind, glossary hits with approved terms, avoid-list, the book's `STYLE.md` rules for English, the best memory matches, the existing translation, and open annotations on the source. The prompt for a check is built from this and nothing else, so the result is reproducible (`prompt_hash`).
- `check_terminology(segment_id, lang, text)` is deterministic server-side logic of section 9.2, usable on a text that is not saved yet, so Grok can ground a finding.
- Not exposed, deliberately: `translated`, `reviewed`, `stale_triaged`, `skipped`, `reopened`, publication, and any tool that would write a translation. Same rule as D9 and section 1.4.
- There is no server-side "ask Grok" button and no API key for a model or a machine-translation service. The owner starts Grok in chat; Grok reads and records findings through MCP.
- **Evaluation data.** Accepted and dismissed `verdict` comments, plus which deterministic checks had already fired, form a small dataset of what the checker catches. Nothing is trained on it; it informs whether the default check is worth the interruption.

## 15. Sources

Documentation consulted on 2026-12-06, mainly to ground the rejected alternatives of section 10, and the site routing of section 11:

- Weblate, *Markdown files*, *Localization file formats*, and *Installation, Hardware requirements*: <https://docs.weblate.org/en/latest/formats/markdown.html>, <https://docs.weblate.org/en/latest/formats.html>, <https://docs.weblate.org/en/latest/admin/install.html>.
- po4a, `po4a(1)` and the `Text` and `CommonMark` module pages: <https://www.po4a.org/man/man1/po4a.1.php>, <https://www.po4a.org/man/man3/Locale::Po4a::CommonMark.3pm.php>.
- Crowdin, *Markdown file localization*: <https://store.crowdin.com/md>. Tolgee's 2026 comparison and a 2022 discussion on documentation: <https://tolgee.io/tolgee-vs-crowdin>, <https://github.com/tolgee/tolgee-platform/discussions/1051>.
- OmegaT and the Okapi Markdown filter: <https://omegat.sourceforge.io/manual-standard/en/chapter.project.folder.html>, <https://okapiframework.org/wiki/index.php?title=Okapi_Filters_Plugin_for_OmegaT>.
- Astro, *Internationalization (i18n) routing*: <https://docs.astro.build/en/guides/internationalization/>.

The 2,000 to 3,000 words per day figure is a commonly quoted rule of thumb for professional translators, not a measurement of this project. The pilot (section 16) replaces it.

## 16. Phased roadmap

This module is a **later phase** of `book-studio`. Repository-wide order, from the [README](../../README.md): (1) reader, (2) annotation MVP, (3) export add-ons, (4) then this translation work. The phases below are numbered inside that last item. They do not come before the annotation MVP. There is no phase for a second language, an external tool, or an AI drafter.

Sizes are relative effort (S: days, M: one to two weeks, L: several weeks), for planning only.

| Phase | Deliverable | Needs the translation module? | Size | Exit criterion |
|---|---|---|---|---|
| **T0. Pilot** | Chapter 3 of `construire-agent-conversationnel` (`04-ch03.md`) translated by hand into `i18n/en/` (plain Markdown, no tool), including the system prompt and the Mermaid diagram; the style guide `i18n/en/STYLE.md`; the glossary `i18n.en` blocks for that book; measured throughput and pain list. | No | S | A real throughput figure, and enough experience to answer the remaining questions in section 17 that are about effort. |
| **T1. Files and the CLI** | Segmenter and `assembleTarget` (a fence is one `code` / `code-output` segment); lock file; `reader check --i18n` (parity, hard checks, stale report, Python/JSON parse, runnable listings of section 3.3); `bs-i18n status`, `init`; English slugs and titles in `books.yml` (section 11.1), redirect pages from `/en/<book-id>/`, `hreflang` and the switcher map; English entries in `reader.yml`; glossary schema 2, the code-term map, and `gen-glossary --lang en`; the English site build. | **No** | M to L | An English chapter translated in Codespaces with any editor is validated in CI and published at `/en/<english-slug>/…` on GitHub Pages. |
| **T2. Translation workspace** | `src/modules/translation`: schema `translation`, segment registry and `segment_reconcile` job, file ingestion, drafts, the translate view (side by side, iPad), glossary and memory panels, progress dashboards, the stale queue with bulk confirmation, patch-bundle publishing. | Yes | L | The owner translates a chapter entirely in the translation app; a French edit produces a correct stale queue; a published chapter round-trips through git. |
| **T3. Review, AI, publishing** | Self-review view; annotations on `i18n/en/*.md` created through the annotation API (section 12.4, no import of the annotation module's internals); MCP checker tool set (section 14); PR publishing with the dedicated `i18n/**` GitHub identity (section 5.5; D7 amended for this module). | Yes | M | A translated chapter is self-reviewed, can be annotated as a file, the AI checker has proposed findings that the owner has triaged, and the chapter is published by PR. |

A later, optional addition — not a phase of this plan — is an offline editing buffer for the iPad. A PO or XLIFF export, if it ever becomes useful, can wait for the same reason. An English book PDF is an **export add-on** pointed at `i18n/en/`, not work for this module ([exports DESIGN](../exports/DESIGN.md) §6).

Dependencies: T1 uses `src/modules/reading`; T2 uses `src/shared/anchoring` and `src/shared/git` (not the annotation module's queue); T3 talks to annotation, if at all, through its public API.

## 17. Open questions for the owner

Recorded in section 0.1 and removed from this list: English only, `en-US`; Jean-Rémy translates alone; the AI is a review-only checker, on by default, via MCP; everything is built in book-studio, as a module distinct from annotation, with no external translation tool and no PO or XLIFF requirement; the pilot is Chapter 3 of `construire-agent-conversationnel` (section 2.3) and is a later step; English book slugs are translated (section 11.1); code examples and quoted prompts are translated (section 3.3); the implementation lives in `jrcligny/book-studio` (`src/modules/translation`); credit is a per-book colophon (“Translated by Jean-Rémy Cligny. AI-assisted review.”, no proportions); phase T3 uses a dedicated GitHub identity that only opens pull requests on branches touching `i18n/**` (D7 amended for this module; T2 keeps the patch bundle); a substantive change confirmed `still_valid` drops back to `translated` and needs a fresh self-review; partial publication of a chapter is allowed; the English edition follows the O'Reilly guide, with title case for heading levels A and B.

1. **Confirm the rendering of a partially translated chapter?** The default, already written into section 11.2, is: untranslated or stale segments render in French, with a visible “not yet translated” marker and `lang="fr"`, and the chapter shows translation progress. Is that the presentation you want, or should a partial chapter be shown some other way (for example, hiding untranslated blocks, or leaving stale English in place)?

## Appendix A. Worked example: one block through the pipeline

Chapter 2 of *Fondamentaux du Machine Learning*, `fondamentaux-machine-learning/03-ch02.md`:

1. **Segmenting.** The paragraph `Une *régression linéaire* (*linear regression*) décide que la prédiction sera une droite. …` becomes segment `01J…A`, kind `paragraph`, `heading_path: ["Chapitre 2. La régression linéaire : une somme pondérée", "Cinq points"]`, `source_hash 9a3f…`.
2. **Context.** The editor shows the glossary hit `régression linéaire` (approved: *linear regression*), the neighbours, and the memory (no match above the threshold). The glossary entry `régression linéaire` is matched by the reader's own matcher.
3. **Translating.** The human writes `A *linear regression* decides that the prediction will be a straight line. …`. Checks: `code-spans` pass, `links` pass, `terminology` pass (*linear regression* present), the bilingual parenthetical is dropped under `bilingual_terms: drop`. The human marks it `translated` (event `translated`, `origin: human`, `source_hash 9a3f…`).
4. **Publishing.** The segment goes into `fondamentaux-machine-learning/i18n/en/03-ch02.md` at the same block position, the lock records `{id: 01J…A, source_hash: 9a3f…, state: translated}`; the chapter is withdrawn from publication until every segment is done.
5. **Source change.** Two weeks later an AI batch rewrites the French paragraph. The worker (polling) diffs the block hashes, pairs the old and new block by similarity, emits `source_changed` with `change_class: substantive`; `freshness = stale`; the queue shows the French diff, the English text, and an open annotation if one targeted it.
6. **Triage.** The owner chooses *Update*, edits the English, marks it `translated`, then self-reviews it. The next publication opens a pull request with the changed block in `03-ch02.md` and the new hash in the lock; after the merge the service records `published_in_sha`.
7. **Annotation on the English.** Later, `A straight line` is flagged as odd: an annotation is created on `i18n/en/03-ch02.md`, anchored by the exact text and its context at the merge SHA, category `fluency`, `lang: en`. If the text changes again, the usual triage applies.
