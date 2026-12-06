# book-studio

Specifications for a tool around AI-generated books: a shared Markdown **reader**, an **annotation** service with an MCP server so that Grok can assist human review, and — planned — a tool for the **manual translation** of each book.

**Status: specification stage.** The annotation service is not implemented yet. The reader library exists as code in [`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books) (`tools/reader`, branch `feat/reader`, [PR #22](https://github.com/jrcligny/ai-generated-books/pull/22)). A translation workflow is not specified yet (see the open question in the annotation SPEC).

## Documents

- [Annotation service specification](docs/annotations/SPEC.md)
- [Event schema](docs/annotations/annotation-event.schema.json) and [sample export](docs/annotations/example.jsonl)
- [Reader specification](docs/reader/SPEC.md)

Language: the specifications, the schema and all technical documentation are in English. The books stay in French.

## What lives where

This repository owns both specifications and the event schema. It is also where the service (app, Helm chart, Flux manifests) will be implemented.

The books, their category files, the GitHub Pages site, and — for now — the reader **code** remain in [`jrcligny/ai-generated-books`](https://github.com/jrcligny/ai-generated-books). The service will consume the reader as a versioned npm package. Whether to move that code here is an open question (annotation SPEC §17); the recommendation is to move it eventually, so that the specifications and the code stay in one place.

## License

MIT (see [LICENSE](LICENSE)). `jrcligny/ai-generated-books` has **no license** on file; MIT was chosen for this repository, which will also hold the service code. This choice is flagged for the owner to confirm.
