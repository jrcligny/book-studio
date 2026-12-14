# Reader: specification

The specification lives with the rest of book-studio, at [`docs/reader/SPEC.md`](../../docs/reader/SPEC.md). Behavioral requirements are in [`openspec/specs/reader`](../../openspec/specs/reader/spec.md) and stay in sync with this package. This directory is the implementation (`packages/reader`), moved from `jrcligny/ai-generated-books` `tools/reader` on `feat/reader`.

When the code and the spec disagree, update the document in `docs/reader/` (or follow it). The journal check (`checkAnnotationCategories`, `--base`) described as obsolete in reader SPEC §13 has been removed in this tree. `loadBookCategories` is exported from the package entry.
