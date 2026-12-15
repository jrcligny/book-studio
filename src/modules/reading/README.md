# Reader

The Markdown renderer of book-studio, used by the annotation app.

- `render(markdown, options)`: HTML plus a source map that links every rendered character of an annotatable block to the normalised Markdown source.
- `renderedRangeToSource`, `sourceRangeToRendered`: conversions between rendered offsets and source ranges (UTF-16 and code points).
- `listBooks`, `loadBook`, `chaptersOf`: book structure from `books.yml` and `<book>/book.yml`, or from the book README.
- `getCategories`, `resolveCategories`: annotation categories from `annotations/categories.base.yml` and the optional per-book file.

## Layout

```text
src/modules/reading/
  index.ts           pure API (#modules/reading): render, source map, book rules, category rules, types
  server.ts          index.ts plus the loaders that read the books tree (#modules/reading/server)
  browser.ts         source-map helpers for page scripts (#modules/reading/browser)
  domain/            no file access
    render/          index.ts (pipeline), positions, headings and captions, links, callouts, mermaid, crossrefs, blocks and source map
    sourcemap.ts, text.ts, book.ts, categories.ts, types.ts
  infrastructure/    books.ts, categories.ts: YAML and README files under a books root
```

Behavior: [openspec/specs/reader](../../../openspec/specs/reader/spec.md). Formats and rendering rules: [docs/reader/SPEC.md](../../../docs/reader/SPEC.md). The reader's former Pages site, glossary, and book commands were dropped (D23).

## Tests

```bash
npm run test:reader                                   # fixtures/books
READER_ROOT=/path/to/ai-generated-books npm run test:reader   # the full books corpus
```
