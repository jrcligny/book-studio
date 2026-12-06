# Manual translation of the books: design proposal

Status: **proposal**, for discussion. Nothing in this document is built or decided. It extends the two existing specifications of `jrcligny/book-studio`:

- the annotation service: [`docs/annotations/SPEC.md`](../annotations/SPEC.md), referred to below as **the annotation SPEC** (events in Postgres, content-based anchoring, triage, polling of the default branch, MCP, k3s on an OVH VPS behind Cloudflare);
- the reader: [`docs/reader/SPEC.md`](../reader/SPEC.md), referred to as **the reader SPEC** (unified/remark/rehype renderer, `data-sid` source map, Astro site, shadcn/ui).

It answers question 21 of the annotation SPEC ("Manual translation of each book"). Language rule of the project is unchanged: this document is in English, the books are in French, and the translations are editorial content.

Marking: **Recommendation** is what I would build; **Alternative** is what I considered and rejected, with the reason; **Challenge** is a point where I disagree with, or want to test, the brief. Section 17 lists the questions only the owner can answer.

Facts about the current corpus (measured on `feat/reader` at `fa980fa`, prose outside fenced code, README/PLAN/STYLE excluded) are marked *measured*; everything else about external tools comes from their public documentation, read on 2026-12-06 (sources in section 15).

## 0. Summary

1. **Scope.** A human translates French to English first; other languages are designed for but not built. The AI is a **second reader** (omission and terminology checks after the human has written a segment) and an **opt-in drafter**, never the default. Every segment records whether it was typed, copied from memory, or accepted from a suggestion.
2. **Unit.** The **Markdown leaf block** (paragraph, heading, list item, table cell, caption, callout paragraph, Mermaid label), not the sentence. Blocks are identified like annotations are: by content (hash plus a fuzzy match to the previous revision), not by position.
3. **Storage: git is the source of truth for translated text; Postgres is the workspace.** Published translations are Markdown files in the books repository, `<book>/i18n/<lang>/<file>.md`, with the **same block skeleton as the source** and a small lock file of source hashes. The service holds drafts, workflow state, review, translation memory and history, and publishes by pull request. Phase 1 needs no service at all.
4. **Stale detection** is the annotation triage again: a source block changed, so its translation is *stale*; a human keeps it, updates it or retranslates it. Never inferred, never blocking a merge.
5. **Terminology.** `glossary.yml` gets a per-language block (`i18n.en`), checked deterministically against every segment. The translation memory is a Postgres trigram index over reviewed segments, nothing more.
6. **Annotations on translations come for free**, because the target text is in git: an annotation on `<book>/i18n/en/03-ch02.md` is an ordinary annotation, plus a `lang` dimension and a translation category list.
7. **Build or integrate.** Build the core inside book-studio; export PO and XLIFF as an exit door. **Challenge:** run a one-day Weblate spike first, with explicit pass criteria (section 12), because Weblate does most of the editing UX and I may be underestimating the cost of building it.
8. **Site.** `/en/<book>/<piece>/` next to the unchanged French URLs, per-language navigation, page-level fallback (a chapter is published in English only when complete), `hreflang` only for pairs that exist.
9. **Challenge on the premise.** About **114,000 words** of prose (*measured*) is roughly 40 to 60 working days for one translator at 2,000 to 3,000 words a day, and two of the three books are still being written. Start with a one-chapter pilot and a translate-after-review rule (section 2.3).

## 1. Goal and scope

### 1.1 Goals

1. A human can produce, review and publish an English edition of each book, from an iPad, with the same reading experience as the French edition.
2. The translation never drifts silently: when the French changes, the affected English blocks are found and a human decides.
3. Terminology is consistent inside a book and across the three books.
4. The translated text is portable: a plain Markdown tree in git, readable without the service.
5. The mechanism is not English-specific, but English is the only language designed in detail.

### 1.2 Non-goals

- A general-purpose localization platform (no software strings, no plurals, no screenshots).
- Machine translation as the product. The books are already AI-generated; the point of a manual translation is a human-owned second text.
- Translating the *site chrome*: it is already English; a third language would need a small message catalog (section 11.6).
- Collaboration features beyond one or two named translators and reviewers. Cloudflare Access plus the principal allowlist (annotation SPEC §14.3) stay the identity model.

### 1.3 Target languages

**Recommendation:** English first (`en`), because chrome, specifications and the annotation categories are already English and the O'Reilly style guide that `STYLE.md` follows is an English guide. Use BCP 47 codes in file names and URLs. Decide US versus UK spelling before the first segment (question 3): I would use `en-US` for spelling and the directory name `en`.

### 1.4 Where the AI fits

The brief says *manual*. I take that literally and propose three levels, in increasing order of AI involvement. The default is level 0 with level 1 switched on.

| Level | What the AI does | Provenance recorded | Default |
|---|---|---|---|
| 0. Purely manual | Nothing. | `origin: human` | yes |
| 1. Second reader | After the human saves a segment, an AI compares source and target and **proposes** findings: omission, addition, mistranslation, untranslated French, term drift. A human accepts or dismisses each. | `ai_check` verdicts on the segment (comments with `verdict`, as in annotation SPEC §11.6) | on, per book |
| 2. Drafter | On request for one segment or one chapter, the AI produces a suggestion shown *beside* the editor. The human types, edits or accepts it. | `origin: mt_accepted` or `mt_edited`, with the suggestion event id and an edit distance | off, opt-in per chapter |

**Challenge 1: drafting changes what the translator writes.** Seeing a fluent suggestion first anchors the translator on it, so a "manual" translation becomes light post-editing without anyone noticing. Mitigation built into the design: suggestions are hidden until requested; a *blind mode* reveals the AI text only after the human has saved theirs, as a diff; and `origin` makes the proportion measurable, so the published site can state honestly how each book was produced.

**Challenge 2: the French is itself AI-generated.** A human translating AI prose gets no authorial intent to preserve. The cheaper alternative for the owner's real goal (a good English edition) may be to *regenerate* English from the book plan and style guide, then run the existing annotation review on it. I do not recommend dropping the manual path, since the owner asked for it, and a translation keeps the two editions structurally aligned, but the owner should know that this alternative needs none of this design. A pilot (section 16, phase 0) gives the real numbers for both.

**Challenge 3: the AI as checker beats the AI as drafter.** For a human translator, the failures that matter are omissions, a sentence skipped on a tablet, and term drift. A checker catches those without anchoring. This is why level 1 is the recommended default.

### 1.5 Size of the job

*Measured* prose, outside code, README, PLAN and STYLE:

| Book | Status in `books.yml` | Prose words | Leaf blocks (approx.) | Glossary entries | Mermaid diagrams | Fenced blocks |
|---|---|---|---|---|---|---|
| `construire-agent-conversationnel` | complete | 66,800 | 1,800 | 170 | 10 | 15 |
| `construire-coding-agent` | in progress | 31,000 | 840 | 23 | 2 | 43 |
| `fondamentaux-machine-learning` | in progress | 16,700 | 600 | 60 | 0 | 48 |
| Total | | 114,500 | about 3,300 | 253 | 12 | 106 |

Block counts are approximate (lists counted as one block, table cells counted by row): a real segmenter will give 3,000 to 6,000 segments depending on list and table granularity. At a professional rule of thumb of 2,000 to 3,000 words per day, one person needs roughly **40 to 60 working days** for everything, and about 25 to 35 for the complete book alone. Review roughly doubles the human time of any segment that is checked line by line. That is the budget the tooling has to protect.

## 2. Sequencing: what to translate, and when

### 2.1 Translate after review (Challenge)

Two of three books are still changing, and the annotation tool exists to change them. Translating a block that a reviewer has just flagged as unclear wastes the translation. **Recommendation:** a chapter is *ready for translation* only when it has no open annotation of severity `major` or above and no pending triage (both are queries on the annotation projection, annotation SPEC §4.4). The translation view shows the number of open annotations on each source block; the translator may still proceed, but sees the warning. The same rule feeds the roadmap: begin with `construire-agent-conversationnel` (complete, largest, most stable).

### 2.2 Translation as a review pass on the source

Translating is the closest reading a chapter ever gets. The editor offers a *translator's query* on any source block that creates an ordinary annotation on the **French** source with a base category `translator_query` (added to `categories.base.yml`, expected action: clarify or fix the source). When the French is fixed, the translation of that block goes stale and enters the triage queue (section 6): the loop is closed with machinery that already exists.

### 2.3 A pilot before anything is built

Translate one real chapter (about 4,000 to 5,000 words) as plain Markdown in `<book>/i18n/en/`, with no tooling except the rules of this document, and measure the throughput, the pain points, and the quality. That decides the questions in section 17 that are about effort, not design.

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
| Fenced code (`python`, `bash`, `json`, `dockerfile`, …) | **Not translated.** See 3.3. |
| Fenced block with no language (program output) | `copy`, unless it contains prose (3.3). |
| Mermaid | Labels only (3.5). |
| Math written as Unicode text (`ŷ = b + w x`) | `copy`: no letters beyond symbols is detected by rule; a block mixing words and formulas stays translatable and the formula is protected by the parity check (section 8). |
| Raw HTML | None in the corpus (*measured*); the segmenter rejects it until needed. |
| Generated glossary page | Not segmented. It is generated from `glossary.yml` per language (section 9.1). |

### 3.3 Code blocks: comments and strings

*Measured*: 106 fenced blocks; 11 comments in code blocks, 9 of them French; six Python blocks contain French strings or prompts, and so does one plain-text output block; the code identifiers are already English (`prediction`, `y`).

**Recommendation:** code is **never** modified by the tool, but the **translatable parts of a code block are extracted as segments** of kind `code-comment` and `code-string`, with these rules, configurable per book in `<book>/i18n/i18n.yml`:

- `# comment` and docstrings in `python`, `bash`, `yaml`: translatable (the reader teaches from them).
- String literals: **not** translated by default, because changing a string changes what the program prints, and the book shows its real output in the next block. A string that is a user-facing prompt or example text (a French question put to an assistant, say) is the exception, and the book decides case by case: the block is flagged `translate: strings` in `i18n.yml`, keyed by the block's source hash, not edited in the Markdown.
- The output block that follows must stay consistent with the code. A lint warns when a code block with translated strings is followed by an output block that is still `copy`.
- Code that is not translated is guaranteed unchanged: the checker compares the target block byte for byte, after substituting only the declared comment and string segments.

**Challenge:** if the French strings produce French output, translating them is a *code change*, and the books ship a companion repository (`plan-repo-compagnon`). Does the English edition need its own English code, or does it keep running the French examples? That is a product question (question 6), not a tooling one.

### 3.4 Inline Markdown inside a block

Inside a segment the translator edits **raw Markdown text**, not a tag soup:

- **Recommendation:** the target block is raw Markdown, with the source block displayed rendered *and* in raw form. The tool checks **inline parity**: same number and order of code spans (identical content), links (identical destination, after cross-reference mapping), emphasis markers balanced, same footnote labels, no raw HTML introduced. A "copy structure" button inserts the source's next code span, link or emphasis opener at the cursor.
- **Alternative: XLIFF-style inline codes** (`<g id="1">…</g>`, numbered placeholders). Tags are safer for a CAT engine and miserable to type on an iPad. Used only in the exchange formats (section 10).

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

Decimal comma to decimal point in prose and tables (`2,8` to `2.8`) but not in code output, which already uses points; thousands separators; `« »` to quotation marks; non-breaking spaces before `:`, `;`, `?`, `!` removed; sentence-case French headings to **title case** for levels A and B as the O'Reilly guide requires (`STYLE.md` says the French books deliberately use sentence case; the English edition goes back to the guide); `vous` and `on` to `you`. These go to the per-book translation style guide `<book>/i18n/en/STYLE.md`, and the mechanical ones become checks (section 8).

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

**The block-skeleton invariant.** `i18n/en/NN-chapter.md` is generated by substituting each translated segment into the structure of the French source: same block kinds in the same order, same code blocks, same tables. A translator may leave a segment `skipped` (kind `merged-into-previous`, `not-applicable`, with a reason) but cannot add or reorder blocks. This invariant makes alignment **deterministic**, so a file edited by hand can be **imported back reliably**, which Weblate says it cannot do for Markdown ("changes in the translation files will not be imported to Weblate because it can not be done reliably"). The invariant also lets the target be validated in CI with no database.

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
2. **Pull request by a narrowly scoped identity (phase 3).** A fine-grained token or GitHub App limited to this repository (`contents: write`, `pull_requests: write`), branch pattern `i18n/<lang>/<book>`, `main` protected by a required review so the credential can **never** change published content. The AI's own PR identity (annotation SPEC §14) is separate and keeps its distinct label. This replaces "no GitHub App" in D7 with "one narrowly scoped, write-to-branches-only App", a deliberate change to list as a decision for the owner (question 8).
3. **Alternative: a GitHub Action in the books repository** pulls the export from the service through Cloudflare Access with a service token and opens the PR with `GITHUB_TOKEN`. The service stays read-only on GitHub; the price is an inbound request from GitHub's runners through Access.

Either way the published edition is the **merged file in git**, so the site build stays reproducible from one SHA.

### 5.6 CI checks in the books repository (non-blocking for the source)

`reader check --i18n` (a new subcommand) validates, for each `i18n/<lang>/*.md`, the skeleton parity with the French file at the same commit, the lock file, and the hard checks of section 8. Skeleton or code parity errors **fail** the pull request that introduces them (they break the site). Staleness only **reports** (a job summary: "37 stale segments in 4 chapters"); it never blocks a French merge, in line with D10.

## 6. Source changes and the stale queue

### 6.1 Three state dimensions

The annotation SPEC separates `status`, `anchor_state` and `triage` (§7.1). The translation of one segment into one language gets the same treatment, which also answers the requested list (untranslated, draft, translated, reviewed, stale):

| Dimension | Values | Meaning |
|---|---|---|
| `workflow` | `untranslated`, `draft`, `translated`, `reviewed`, `skipped` | Where the human work is. `draft` is an unsaved-as-version buffer. `translated` means the translator declared it done (hard checks pass). `reviewed` means a reviewer approved it. |
| `freshness` | `current`, `stale`, `orphaned` | Against the current source block. `stale`: the source block changed since this translation (or since it was last confirmed). `orphaned`: the source block no longer exists. |
| `publication` | `unpublished`, `published` (with `published_in_sha`) | Whether the text is on the default branch. |

**Stale is a flag, not a workflow state**, deliberately: a segment that is `reviewed` and `stale` has to remember it was reviewed, so that an approved translation whose source got a comma fixed is one click from valid again. The user-facing label is derived: `stale` wins over `translated` and `reviewed`.

Two further, derived flags: `term_stale` (the glossary entry for a term in this segment changed after the translation, section 9) and `conflict` (section 5.4).

### 6.2 The triage decisions

When a segment goes stale a human chooses (the annotation triage, adapted; there is no "resolve"):

| Decision | Effect |
|---|---|
| **Still valid** | The translation stays, and records the new `source_hash` it is valid for. `workflow` is unchanged (`reviewed` stays `reviewed`) because the human who confirmed is the owner of the decision; reviewer policy can require re-review for `substantive` changes (question 9). |
| **Update** | The human edits the translation; a new version is created; `workflow` goes back to `translated` and needs review. |
| **Retranslate** | The old text is discarded as a starting point; the editor opens empty (with the old version available in history). |

For an `orphaned` segment: **Archive** (keeps the text in history for memory) or **Re-attach** to another source segment (the app proposes candidates by similarity, the same way annotation SPEC §9.6 re-creates annotations with `supersedes`).

The **triage queue** is a view of the translation UI: per chapter, ordered by `cosmetic` first (bulk-confirmable) then `substantive`; each item shows a word diff of the source (old versus new), the current translation, the glossary hits, and the open annotations on the block. An AI may *propose* a decision through MCP (`propose_stale_verdict`), a `commented` event with a `verdict`, as annotation SPEC §11.6 does; only a human triages (D9).

### 6.3 How it plugs into the service

The translation work is one more job type in the annotation service's queue. After the annotation re-anchoring of a new default-branch commit (annotation SPEC §10.4), the worker runs `segment_reconcile` for the changed source files (section 4.2) and the `ingest_translation_files` step (section 5.4) for changed `i18n/` files. Both are idempotent and keyed by `(repo, sha, path)` like the rest. Polling every five minutes is the only trigger; no webhook, no new inbound path.

## 7. Roles and permissions

Principals map to actors through the existing allowlist (annotation SPEC §14.3). Additional roles, in the authorization matrix (§14.5):

| Role | May |
|---|---|
| `translator` | Edit drafts, mark `translated`, triage stale, request AI suggestions and checks, create annotations. |
| `reviewer` | Everything a translator may, plus `reviewed` and "request changes". `require_distinct_reviewer` (default **false**, since the owner is likely the only human at first) refuses a reviewer equal to the translator of that segment version. |
| `ai-reader` | Read segments, context, glossary, memory (MCP). |
| `ai-judge` | Add comments and verdicts, submit a suggestion (MCP). |

The AI never writes `translated`, `reviewed`, a triage decision, or anything that publishes (D9).

## 8. Checks

Deterministic checks run on a draft as the human types and again when a version is saved. Each has an id, a severity and a message.

| Id | Severity | Check |
|---|---|---|
| `kind-parity` | error | The target block has the same Markdown kind as the source (heading level, list marker kind, table cell). |
| `code-spans` | error | Inline code spans are identical and in the same order (except spans listed as translatable in `i18n.yml`). |
| `links` | error | Same number of links; each destination equal to the source's, after cross-reference mapping. |
| `emphasis` | error | Balanced `*`, `**`, `_`; same footnote labels; no raw HTML introduced. |
| `numbers` | error | Digit sequences preserved, modulo the decimal comma to point rule; equations (Unicode math) unchanged. |
| `crossrefs` | error | The same set of cross-references (`Chapitre 4` and `Chapter 4` refer to the same chapter), and the caption label and number unchanged. |
| `code-unchanged` | error | Fenced code and Mermaid keywords are byte-for-byte the source, apart from declared comment, string and label segments. |
| `french-left` | warning | The target still looks French (stop-word detection) or equals the source although the source has letters (`strict-same`). |
| `typography` | warning | `« »`, non-breaking spaces before `:;?!`, straight versus curly quotes, ellipsis, title-case rule for levels A and B. |
| `terminology` | warning, error for `avoid` | See section 9. |
| `length` | info | The target is an outlier of the length ratio (a skipped sentence is often a short target). |
| `spelling` | info | Optional Hunspell `en-US`; no grammar server (a LanguageTool instance costs memory the VPS does not have). |

**Errors block `translated`, not saving a draft.** Warnings never block but are visible in the review and in a per-chapter report. Only the first seven are required for the CI check of section 5.6.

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

**Challenge:** a TM pays off when text repeats. These books are literary prose and rarely repeat at the paragraph level. The real value is **re-translation after a source edit**, which is the stale queue (the previous translation is the best "fuzzy match" there is), plus the boilerplate: callout labels, captions, headings such as *Objectifs* and *Points clés*, short table cells. Expect low hit rates on prose and do not build a sentence-level TM, an alignment tool or an import of legacy TMX until measured. TMX export and import exist for the exchange (section 10), not as a core feature.

## 10. Interoperability

### 10.1 Formats

| Format | Use | Notes |
|---|---|---|
| **PO** (gettext) | Preferred exchange format. | `msgctxt` is the `segment_id`, `msgid` the French, `msgstr` the English; `#, fuzzy` is `stale`; `#.` carries heading path, kind and glossary hits; `#:` carries `file:ord`. Opens in Poedit, Lokalize, OmegaT (which reads PO as a reference TM), Weblate, `msgmerge`. |
| **XLIFF 2.x** | Second exchange format, for CAT tools that require it. | One `<unit id>` per segment, `<segment state>` mapped from `workflow` (`initial`, `translated`, `reviewed`, `final`), inline codes as `<pc>` and `<ph>`, notes for context and glossary. OmegaT's XLIFF 2 support is described by the Okapi plugin as basic and beta (no `canResegment="no"`, annotations stripped), so PO is the safer default. |
| **TMX 1.4** | Export of the memory; import of an external TM. | Reviewed segments only. |
| **TBX** | Export of the glossary. | Weblate and most CAT tools read it. |
| **Markdown tree** | The canonical edition. | `i18n/<lang>/*.md`; `reader check --i18n` imports it back (5.4). |

Import always carries the `source_hash`: an imported segment whose source hash does not match the current source arrives **stale**, never `current`. A round trip must be lossless for text and state; a test exports a chapter, reimports it and compares the projection.

### 10.2 Build versus integrate

Facts from each tool's public documentation (section 15), then my reading. I did not install any of them; the first row is the one to spike.

| Tool | Markdown | What it gives | Where it does not fit here |
|---|---|---|---|
| **Weblate** (GPL-3.0, self-hosted, a hosted offer exists) | Native `markdown` file format since Weblate 5.0: translatable content extracted per block, parameters to extract code blocks and front matter, flags `md-text` and `strict-same`, a "deduplicate identical strings" option for tables. | Translation memory, glossary, checks, review states, comments, machine-translation hooks, Git push and pull, REST API, a mature web editor. | (1) The Markdown translation is **monolingual with Weblate as the source of truth**; edits to the translated file are not imported back. (2) Identity of a unit is Weblate's own, so annotation anchors on target text, the stale triage tied to our default-branch polling and the shared `data-sid` source map would live in two systems. (3) Footprint: the documented minimum for a single host is 3 GB of RAM and two cores (Django, Celery workers, a cache, Postgres); on the 8 GB VPS recommended by the annotation SPEC, which already budgets 2 to 3.5 GB, it is tight, and a second Postgres is one more thing to back up. (4) Separate authentication in front of Cloudflare Access. (5) The editor is not the reader: no rendered preview with our glossary tooltips, and an iPad experience I have not tested. |
| **po4a** (+ any PO editor) | The `text` module with the `markdown` option, and a CommonMark module; its documentation says the CommonMark module lacks tables and footnotes and is early stage. | Files-only workflow: PO files in git, `msgmerge` marks changed paragraphs `fuzzy`, translated files regenerated. A **threshold** (default 80 percent translated) decides whether a translated document is produced. | No editor (so no iPad story), weaker on GFM tables (915 table rows in the corpus, *measured*), no review state, no queue. The closest cousin of option B, and a validation of the PO-as-exchange choice. |
| **Crowdin** (SaaS) | Native `.md` with segmentation rules, code-block exclusion and front-matter controls; WYSIWYG preview in the editor. | Polished editor, TM, glossary, workflows, MT. | Closed and not self-hostable (the Tolgee comparison states Crowdin has no self-hosted option); books are public, so the text is not secret, but memory, glossary and history live outside the project and **annotation anchors cannot reach them**. Free-tier terms for open source projects to be checked. |
| **Tolgee** (Apache 2.0 core, self-hosted) | Not for documents: the maintainers said in 2022 that documentation is out of scope, and its own 2026 comparison lists document formats as roadmap. | Good in-context UI for application strings. | Wrong problem. |
| **Pontoon** (Mozilla, self-hosted) | A 2019 thread says it does not support Markdown; I could not confirm the current state. | Strong for many short strings. | Same: wrong shape of content. |
| **OmegaT** (desktop, GPL) | Via the Okapi filters plugin (Markdown filter) or XLIFF; paragraph or sentence segmentation; TMX memory. | The best free CAT engine, usable offline, handles TM and glossary well. | A desktop Java application: **not an iPad tool**. Good as the *escape hatch* for an external translator, through PO or XLIFF. |
| **GitLocalize** | Mentioned in a 2019 thread about a translated technical book. | Git-based, side by side. | I could not verify its current status; not evaluated. |

**Recommendation: build the core in book-studio, and make the exchange formats real so that integration stays possible.** The reasons are specific to this project, not a general preference for building:

- the unit, the anchor, the stale triage, the glossary matcher and the renderer **already exist or are already specified** here; the incremental work is a segmenter, an editor island, the checks, the publisher and the sync;
- annotations on the translated text, the AI contract and the MCP surface come from one data model rather than a bridge between two;
- the iPad-first, rendered, side-by-side editor is the product requirement that none of the self-hosted candidates serves out of the box.

**Challenge to my own recommendation.** Weblate would give the editor, memory, checks and review in a day or two of configuration, and its Markdown support is real. The build cost is mostly the editor UI and the sync with git, which is the part I am most likely to underestimate, and building a CAT tool is a classic way to spend months. The honest position is: *phase 1 is files and a CLI, which every option shares; before committing to phase 2, spend one day on a Weblate spike with chapter 2 of `fondamentaux-machine-learning`*. **Pass criteria**: (a) the translated Markdown round-trips with identical structure for the chapter, with tables and callouts; (b) editing and glossary use is comfortable on an iPad in Safari; (c) a source edit produces a usable "needs editing" queue; (d) it runs next to the annotation stack within the VPS memory budget; (e) the glossary can be driven from `glossary.yml`. If the spike passes (a) to (d) and the owner does not need annotations on target text anchored in our model, **adopt Weblate for the editing and keep book-studio for reading, review and annotation** (git as the exchange, PO per chapter). If it fails on (b) or (d), build. A bridge (PO sync both ways) is explicitly not recommended: two stores for one segment is the failure mode to avoid.

## 11. The reader and the site

### 11.1 Routing and URLs

- French stays where it is: `/<base>/<book>/<piece>/`. English is `/<base>/en/<book-slug-en>/<piece>/`. Under the default base that is `/ai-generated-books/en/…`. Astro's built-in i18n routing supports this: `locales`, `defaultLocale: "fr"`, `prefixDefaultLocale: false`, per-language `fallback` and `fallbackType: "rewrite"` (Astro documentation).
- **Piece ids are language-neutral** (`chapter-2`, `part-1`, `glossary`), the URL segment already specified in reader SPEC §3. The **book slug** may be translated per language in `<book>/i18n/en/book.yml` (`slug: fundamentals-of-machine-learning`); the default is translated (question 5). The French slug stays valid forever.
- Titles in the navigation, breadcrumb, pager, search results and tooltips use the language's titles and carry `lang="en"` (they carry the book language today, reader SPEC §2.3).

### 11.2 Fallback: page-level, not block-level

**Recommendation:** an English chapter is **published only when every segment is `translated` or `reviewed`** (or `skipped`). Mixed-language pages are confusing to read; po4a documents the same trade-off and defaults to an 80 percent threshold, and I would use 100 percent for a book. For a chapter not yet complete:

- the URL `/en/<book>/<piece>/` is generated and shows the **French** text inside `<article lang="fr">` with a banner "This chapter is not translated yet" and a link to the French canonical URL; `noindex`, canonical to the French page, and **not** listed in `hreflang`;
- the navigation tree greys planned and untranslated pieces (it already does for `planned`), and shows per-chapter progress when the visitor is the owner (app mode only);
- a chapter that is published and has stale segments stays published (a slightly outdated English text beats French for an English reader) and shows a discreet notice "The source text changed after this translation" with the stale count. A threshold above which the chapter is withdrawn is a book setting (question 10).

### 11.3 `hreflang`, canonical, switcher

Emit `<link rel="alternate" hreflang="fr">`, `hreflang="en"` and `hreflang="x-default"` (pointing at French) **only for chapters that exist in both languages**; each page is canonical to itself; `<html lang>` is the chrome language and `<article lang>` the content language. The header gets a language switcher that goes to the same piece in the other language when it is published, otherwise to the other language's book page. Sitemap entries per language.

### 11.4 Search

Pagefind currently runs with `--force-language fr` because the chrome is English and the content French (reader SPEC §7). With English articles, build one index per language subtree (each with its own `--force-language`) or rely on the `lang` of the article; the search dialog searches the current language.

### 11.5 Renderer changes

All additive, none touching the French rendering:

1. A `locale` option on `render()`: recognition tables for cross-references and callouts (3.7), per-locale glossary (the `i18n.<lang>` entries) for tooltips, caption and figure patterns.
2. Heading ids from the **source** (the French slug) when rendering a target file (3.7).
3. Definition anchors (`def-<id>`) attached through alignment (3.8): `render()` receives an optional map `segment → definition entry id` derived from the lock.
4. The reader SPEC rule "Book content … is never translated by the reader" (language rule, top of the reader SPEC) changes to: **the reader never translates; it renders translated Markdown the same way as the French**. The rendering is still `render(md) → { html, sourceMap }`, so source maps, `data-sid` and annotation capture work unchanged on `i18n/en/*.md`.
5. A new endpoint family for the editor: `page.json` gains `lang`, `aligned_source`, and per-block segment ids (`data-seg`).

### 11.6 Other languages and the chrome

The chrome is English (`aria-label`s, buttons). For a third language, the chrome would need a message catalog; for English readers it is already right. Not designed in detail.

## 12. The editor

In the annotation app mode of the reader (reader SPEC §12), as a new *translate* view and a *review* view next to the existing reading and triage views.

### 12.1 Translate view

- **Layout.** Landscape iPad: source column (rendered, with glossary highlighting) and target column (editor) **side by side, scroll-locked block by block**. Portrait: stacked, one block at a time (source above, editor below), with *next / previous / next untranslated* buttons within thumb reach. Desktop: the same two columns plus a right sidebar.
- **Editor widget.** CodeMirror 6 in the target cell (a plain `textarea` fallback): reliable on mobile Safari, supports a Markdown mode, inline lint markers, and keyboard shortcuts for an attached keyboard. **Alternative:** Monaco; rejected, it does not support touch devices. A rich-text (WYSIWYG) editor is rejected because the target is Markdown and the parity checks need the raw text.
- **Live preview.** The block is rendered with the same `render()` in the browser (it is pure and runs in Node and in the browser, reader SPEC §2) next to the source rendering.
- **Side panels** (collapsible, one at a time on iPad): glossary hits of the block with the approved English and a tap to insert; memory matches with a diff; checks of section 8; open annotations on the French block; the AI panel, **collapsed and off unless enabled** (1.4).
- **Autosave** the draft after a short pause into the draft table; the offline case is a local IndexedDB buffer flushed on reconnection (phase 4; the service is behind Cloudflare and a tablet loses connectivity).
- **Actions**: save draft, mark translated (blocked by errors), skip with a reason, translator's query (2.2), mark for term review.
- **Keyboard and touch** parity is a requirement, not a polish item: every action has a visible button of at least 44 points and a shortcut.

### 12.2 Progress

Per chapter and per book: counts and a bar for each `workflow` value, number of stale, open annotations, open conflicts, estimated remaining words, the checks with errors, the last publication SHA. A book dashboard lists chapters with their *ready for translation* flag (2.1). Progress is derived from the projection, never stored by hand.

### 12.3 Review view

- **Segment review**: source, translation, diff against the previous version, checks, history of `translated` versions, buttons approve or request changes (with a comment and an MQM-style category). A reviewer can review a whole chapter in order and approve a range of segments with no findings.
- **Reading review** (proofreading) is the reader in app mode on `i18n/en/*.md` at a `ref`: the reviewer reads the English page as a reader will and annotates it as in the French. This only works on text that is **in git**, i.e. published or in an open PR branch; unpublished drafts are reviewed segment by segment.

### 12.4 Annotating translations

An annotation on translated text is an ordinary annotation (annotation SPEC §5): its `source` is `<book>/i18n/en/03-ch02.md`, anchored by the same hunk (exact, prefix, suffix) at a default-branch `base_sha`, re-anchored by the same algorithm, triaged by the same rules when the translated text changes. What is added:

- a `lang` field on annotations (`fr` by default, `en` here; also derivable from the path); it filters the UI, the MCP tools and the exports;
- the translation categories, in a per-language file, `<book>/i18n/en/annotation-categories.yml`, merged into the resolved category list (annotation SPEC §6.1): an MQM-inspired set with `mistranslation`, `omission`, `addition`, `untranslated`, `terminology`, `register` (tone and style), `typography`, `locale` (number, date and unit conventions), `fluency`, and a `translator_query` category on the French side (2.2);
- the aligned source block is **computed** from the lock and shown beside the annotated English text; the annotation does not store it.

**Why this works only because translations are files:** the annotation model anchors on text read from git at a SHA (annotation SPEC §5.5). Keeping the edition in Postgres would have needed a second kind of anchor.

## 13. Data model

Same conventions as the annotation SPEC (§4): an append-only events table with a JSON Schema payload, projections updated in the same transaction by one write function, idempotency keys, optimistic `expected_seq`. A separate table, because the CHECK on event types and the payload schema differ, with the shared library (ULID, envelope, write path).

### 13.1 Tables

| Table | Content | Mutability |
|---|---|---|
| `tr_events` | Every translation-side and source-side event | **Append-only** (triggers and privileges as for `events`) |
| `tr_segments` | Projection: one row per `segment_id`: book, source path, kind, ord, heading path, current `source_hash`, normalised source text, prefix, suffix, `base_sha`, `removed_sha` | Write path only |
| `tr_state` | Projection: one row per `(segment_id, lang)`: `workflow`, `freshness`, `publication`, flags, current text, `translated_source_hash`, versions count, last actor | Write path only |
| `tr_drafts` | Current unsaved draft per `(segment_id, lang, actor)` | **Mutable**, the only one |
| `tr_checks` | Latest check results per `(segment_id, lang)` | Recomputed |
| `tr_suggestions` | Not a table: suggestions are `suggested` events (audit, and the acceptance statistics) | |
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
                  'translated','suggested','reviewed','stale_triaged','skipped','reopened',
                  'commented','published','imported'))
);
```

| Type | Written by | Notable fields |
|---|---|---|
| `segment_registered` | Service | `source_path`, `kind`, `source_hash`, `base_sha`, `heading_path`, `ord` |
| `source_changed` | Service | `old_hash`, `new_hash`, `change_class` (`cosmetic`, `substantive`), `score`, `base_sha` |
| `source_moved` | Service | `source_path`, `ord`, `base_sha` |
| `source_removed` | Service | `base_sha` |
| `translated` | **Human**, or Service for `rule`, `git_import` | `text`, `source_hash` (what it was made against), `origin` (`human`, `tm`, `rule`, `mt_accepted`, `mt_edited`, `git_import`), `suggestion_event_id`, `edit_distance`, `checks` (a snapshot) |
| `suggested` | **AI** | `text`, `model`, `prompt_hash`, `context` (glossary, memory ids), `reason` |
| `reviewed` | **Human** | `decision` (`approve`, `request_changes`), `note`, `category` |
| `stale_triaged` | **Human** | `decision` (`still_valid`, `update`, `retranslate`, `archive`, `reattach`), `source_hash`, `reattach_to` |
| `skipped` | Human | `reason` |
| `reopened` | Human | `reason` |
| `commented` | Human or AI | `body`, `reply_to`, `verdict` (AI proposals, including `proposed_stale_decision`) |
| `published` | Service | `published_in_sha`, `path` (the default-branch commit that contains the text) |
| `imported` | Service | `source_sha`, `path`, `count` (a file ingestion batch, for audit) |

The schema enforces who may write what, as the annotation schema does: `reviewed`, `stale_triaged`, `skipped`, `reopened` and human `translated` need `actor.kind = human`; `suggested` needs `ai` with `model` and `on_behalf_of`.

### 13.3 Projection rules (outline)

- `workflow`: `untranslated` until a `translated` event; `translated` after it; `reviewed` after an `approve` with the same `source_hash`; back to `translated` after a new `translated` or a `request_changes`; `skipped` after `skipped`, `reopened` clears it.
- `freshness`: `stale` after `source_changed` (unless the translation's `source_hash` already equals the new one); back to `current` by `stale_triaged` with `still_valid` (and the new hash) or by a `translated` whose `source_hash` equals the current source hash; `orphaned` after `source_removed`.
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

`annot export` gains `--kind translations`: one JSONL line per event of `tr_events`, and the PO, XLIFF and TMX exporters of section 10. The nightly CronJob snapshot (annotation SPEC §15) includes `tr_events`; with git as the source of truth for published text, the loss window on a crash affects **drafts and unpublished versions only**, and the editor shows "unpublished work" per chapter so the owner knows what is at risk.

## 14. AI contract and MCP tools

Same rules as annotation SPEC §11: the AI proposes, a human decides; every AI event carries `model` and `on_behalf_of`; text fields are editorial content. The MCP server (annotation SPEC §11.8) gets a translation tool set. Grok is the model: server-side tools **provide context and record results**; they do not call a model themselves.

| Tool | R/W | Event | Minimum role |
|---|---|---|---|
| `list_segments` | Reads | none | `ai-reader` |
| `get_segment` | Reads | none | `ai-reader` |
| `get_translation_context` | Reads | none | `ai-reader` |
| `lookup_term` | Reads | none | `ai-reader` |
| `check_terminology` | Reads | none | `ai-reader` |
| `list_stale` | Reads | none | `ai-reader` |
| `search_memory` | Reads | none | `ai-reader` |
| `submit_suggestion` | Writes | `suggested` | `ai-judge` |
| `add_translation_comment` | Writes | `commented` (with `verdict`) | `ai-judge` |
| `propose_stale_verdict` | Writes | `commented` with `proposed_stale_decision` | `ai-judge` |
| `export_po` | Reads | none | `ai-reader` |

- `get_translation_context(segment_id, lang)` returns what a competent translator needs in one call: the source block, the two neighbours on each side with their current translations, heading path, kind, glossary hits with approved terms, avoid-list, the book's `STYLE.md` rules for the language, the best memory matches, the existing translation, and open annotations on the source. The prompt for a draft or a check is built from this and nothing else, so the result is reproducible (`prompt_hash`).
- `check_terminology(segment_id, lang, text)` is deterministic server-side logic of section 9.2, usable on a text that is not saved yet, so Grok can verify its own suggestion.
- `submit_suggestion` stores a suggestion that is then **shown to the human on request**, never filled into the target field.
- Not exposed, deliberately: `translated`, `reviewed`, `stale_triaged`, `skipped`, `reopened`, publication. Same rule as D9.
- **A server-side "ask Grok" button** (UI-triggered, the server calls the model) needs an API key stored as a SOPS secret and a cost cap; the alternative is that the human asks Grok in chat and Grok writes the suggestion through MCP. I recommend the second first: no key, no spend, and it respects 1.4 because the AI is only used when the owner starts it (question 11).
- **Evaluation data.** `suggested` plus `translated` with `origin`, `suggestion_event_id` and `edit_distance` is a free dataset: how often suggestions are accepted, how heavily they are edited, which checks catch what. Nothing is trained on it; it informs whether level 2 is worth keeping.

## 15. Sources

Read on 2026-12-06:

- Weblate, *Markdown files* and *Localization file formats*: <https://docs.weblate.org/en/latest/formats/markdown.html>, <https://docs.weblate.org/en/latest/formats.html>; *Installation, Hardware requirements*: <https://docs.weblate.org/en/latest/admin/install.html>. Licence: GPL-3.0 (GitHub repository metadata).
- po4a, `po4a(1)` and the `Text` and `CommonMark` module pages: <https://www.po4a.org/man/man1/po4a.1.php>, <https://man.archlinux.org/man/extra/po4a/Locale::Po4a::Text.3pm.en>, <https://www.po4a.org/man/man3/Locale::Po4a::CommonMark.3pm.php>.
- Crowdin, *Markdown file localization*: <https://store.crowdin.com/md>; Tolgee, *Tolgee vs Crowdin* (July 2026): <https://tolgee.io/tolgee-vs-crowdin>; Tolgee discussion on documentation (2022): <https://github.com/tolgee/tolgee-platform/discussions/1051>.
- OmegaT manual (project folder, segmentation) and the Okapi Filters Plugin for OmegaT (Markdown filter, XLIFF 2 support status): <https://omegat.sourceforge.io/manual-standard/en/chapter.project.folder.html>, <https://okapiframework.org/wiki/index.php?title=Okapi_Filters_Plugin_for_OmegaT>.
- Rust internals thread on translation tools for *The Rust Programming Language* (2019, Pontoon and GitLocalize; second-hand, old): <https://internals.rust-lang.org/t/using-translation-tools-for-trpl/10390>.
- Astro, *Internationalization (i18n) routing*: <https://docs.astro.build/en/guides/internationalization/>; hreflang practice: <https://www.themes.dev/blog/astro-language-switcher/>.

The 2,000 to 3,000 words per day figure is a commonly quoted rule of thumb for professional translators, not a measurement of this project. The pilot (section 16) replaces it.

## 16. Phased roadmap

Sizes are relative effort (S: days, M: one to two weeks, L: several weeks), for planning only.

| Phase | Deliverable | Needs the service? | Size | Exit criterion |
|---|---|---|---|---|
| **0. Pilot and spikes** | One chapter translated by hand into `<book>/i18n/en/` (plain Markdown, no tool); the style guide `i18n/en/STYLE.md`; the glossary `i18n.en` blocks for that book; a one-day Weblate spike (section 10.2); measured throughput and pain list. | No | S | Decisions on questions 1, 2, 3, 6, 12 and the build-or-integrate gate. |
| **1. Files and the CLI** | Segmenter and `assembleTarget` in the reader library; lock file; `reader check --i18n` (parity, hard checks, stale report); `bs-i18n status`, `init`, `export-po`, `import-po`; per-locale `reader.yml` (cross-references, callouts); glossary schema 2 and `gen-glossary --lang`; the English site build (`/en/…`, switcher, fallback, `hreflang`, per-language search). | **No** | M to L | An English chapter translated in Codespaces with any editor is validated in CI and published on GitHub Pages. This phase is useful even if nothing else is built. |
| **2. Workspace service** | `tr_*` tables, segment registry and `segment_reconcile` job, file ingestion, drafts, the translate view (side by side, iPad), glossary and memory panels, progress dashboards, the stale queue with bulk confirmation, patch-bundle publishing. | Yes | L | The owner translates a chapter entirely in the app; a French edit produces a correct stale queue; a published chapter round-trips through git. |
| **3. Review, annotation, AI, publishing** | Reviewer role and view; annotations on `i18n/<lang>/*.md` with `lang` and the MQM-style categories; MCP tool set; level 1 AI checking; PR publishing with a narrowly scoped identity (decision on D7). | Yes | M | A translated chapter is reviewed and annotated like a French one, and published by PR. |
| **4. Scale and exchange** | XLIFF and TMX/TBX polishing, offline editing buffer, second language, optional level 2 drafter, Weblate bridge if the spike said to integrate. | Yes | M | A second language, or an external translator, uses the exchange formats without hand work. |

Dependencies on the existing specs: phase 1 is a reader-library change (reader SPEC §14, the published package); phase 2 uses the service's job queue, projection and write path unchanged (annotation SPEC §4.5, §10); phase 3 adds `lang` and categories to annotation SPEC §5 and §6, and the translation tool set to §11.8.

## 17. Open questions for the owner

1. **Languages.** English only for now? Any other language you already know you want (Spanish, German), which would justify the PO and Weblate path earlier?
2. **Which book first, and which chapter for the pilot?** I propose the complete book (`construire-agent-conversationnel`) for the first full edition, and a chapter of *Fondamentaux du Machine Learning* for the pilot if you want a short one.
3. **English variant.** US or UK spelling (`en-US` recommended, in line with the O'Reilly guide)?
4. **Who translates?** Only you, or also other people (which would change roles, `require_distinct_reviewer`, and justify Weblate)?
5. **Book slugs in the English URLs.** Translate them (`/en/fundamentals-of-machine-learning/`) or keep the French slug?
6. **Code and strings.** Do the English editions keep running the French examples (French strings and prompts in the output), or does each book need an English version of its code (and its companion repository)? Do model prompts quoted in the text get translated?
7. **How is the translation credited?** A colophon per book with the translation method (`origin` proportions, who reviewed)? The design records the data; the display is a content decision.
8. **Publishing and D7.** Phase 2 uses a patch bundle (no change to D7). Are you willing to allow, in phase 3, a narrowly scoped GitHub identity that opens pull requests on `i18n/**` branches (D7 changes), or do you prefer the Action that pulls from the service through Access, or to keep patching by hand?
9. **Re-review after a stale change.** When a *substantive* source change is confirmed `still_valid`, must a reviewer approve again?
10. **Publishing rules.** 100 percent of a chapter before it appears in English (recommended)? A threshold above which a chapter with stale segments is withdrawn?
11. **AI level.** Level 1 (checker) on by default? Level 2 (drafter) allowed at all? If so, only through Grok chat and MCP, or with a server-side button and an API key?
12. **Appetite for the pilot first.** Are you willing to do phase 0 (a chapter by hand, plus a day of Weblate) before any code is written, given that it is the only way to replace my throughput estimate with yours and to settle build versus integrate?
13. **Scope of `STYLE.md` for English.** Should the English edition follow the O'Reilly guide as the French `STYLE.md` says it adapts it (title case for headings of levels A and B, as the guide requires)? I assume yes.
14. **Where this lives.** Specification in `docs/translation/` of `book-studio` (this file), implementation in the same repository as the annotation service, with the reader library changes in the books repository for now, as annotation SPEC §3.5 describes. Confirm.

## Appendix A. Worked example: one block through the pipeline

Chapter 2 of *Fondamentaux du Machine Learning*, `fondamentaux-machine-learning/03-ch02.md`:

1. **Segmenting.** The paragraph `Une *régression linéaire* (*linear regression*) décide que la prédiction sera une droite. …` becomes segment `01J…A`, kind `paragraph`, `heading_path: ["Chapitre 2. La régression linéaire : une somme pondérée", "Cinq points"]`, `source_hash 9a3f…`.
2. **Context.** The editor shows the glossary hit `régression linéaire` (approved: *linear regression*), the neighbours, and the memory (no match above the threshold). The glossary entry `régression linéaire` is matched by the reader's own matcher.
3. **Translating.** The human writes `A *linear regression* decides that the prediction will be a straight line. …`. Checks: `code-spans` pass, `links` pass, `terminology` pass (*linear regression* present), the bilingual parenthetical is dropped under `bilingual_terms: drop`. The human marks it `translated` (event `translated`, `origin: human`, `source_hash 9a3f…`).
4. **Publishing.** The segment goes into `fondamentaux-machine-learning/i18n/en/03-ch02.md` at the same block position, the lock records `{id: 01J…A, source_hash: 9a3f…, state: translated}`; the chapter is withdrawn from publication until every segment is done.
5. **Source change.** Two weeks later an AI batch rewrites the French paragraph. The worker (polling) diffs the block hashes, pairs the old and new block by similarity, emits `source_changed` with `change_class: substantive`; `freshness = stale`; the queue shows the French diff, the English text, and an open annotation if one targeted it.
6. **Triage.** The human chooses *Update*, edits the English, marks it `translated`; a reviewer approves. The next publication opens a pull request with the changed block in `03-ch02.md` and the new hash in the lock; after the merge the service records `published_in_sha`.
7. **Annotation on the English.** A reviewer later flags `A straight line` as odd: an annotation is created on `i18n/en/03-ch02.md`, anchored by the exact text and its context at the merge SHA, category `fluency`, `lang: en`. If the text changes again, the usual triage applies.
