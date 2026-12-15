# Architecture decision records

Decisions D1–D21 were taken in [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1 and extracted here so a spec edit cannot drop them. D22 onward are recorded here first. SPEC §3.1 is the index and links here.

| # | Decision | Record |
|---|---|---|
| D1 | Postgres is the source of truth. | [0001](0001-postgres-source-of-truth.md) |
| D2 | JSONL is an export format only. | [0002](0002-jsonl-export-only.md) |
| D3 | Annotations do not live in the book repository. | [0003](0003-annotations-outside-the-book-repository.md) |
| D4 | Hosting is a single-node k3s on an OVH VPS. Superseded 2026-12-14 (Coolify). | [0004](0004-single-node-k3s.md) |
| D5 | Exposure only through a Cloudflare Tunnel. Superseded 2026-12-14 (Coolify, Traefik). | [0005](0005-cloudflare-tunnel.md) |
| D6 | Human login is oauth2-proxy. Superseded 2026-12-14. | [0006](0006-oauth2-proxy.md) |
| D7 | The annotation module only reads the books repository. | [0007](0007-read-only-books-repository.md) |
| D8 | The default branch is the only baseline. | [0008](0008-default-branch-baseline.md) |
| D9 | Humans decide. | [0009](0009-humans-decide.md) |
| D10 | The service never blocks a merge. | [0010](0010-service-never-blocks-a-merge.md) |
| D11 | One renderer. | [0011](0011-one-renderer.md) |
| D12 | An MCP server is the AI channel. | [0012](0012-mcp-ai-channel.md) |
| D13 | Anchors are content-based hunks. | [0013](0013-content-based-anchors.md) |
| D14 | GitOps with Flux from one repository. Superseded 2026-12-14 (Coolify). | [0014](0014-gitops-with-flux.md) |
| D15 | Development from an iPad: Safari and GitHub Codespaces. | [0015](0015-ipad-and-codespaces.md) |
| D16 | Annotation and translation are separate modules. | [0016](0016-separate-annotation-and-translation.md) |
| D17 | Priority: reader, annotation MVP, export add-ons, translation. | [0017](0017-priority-order.md) |
| D18 | GitHub remains the identity provider, through oauth2-proxy. Superseded 2026-12-14. | [0018](0018-github-identity-via-proxy.md) |
| D19 | The reader is implemented in this repository. | [0019](0019-reader-in-this-repository.md) |
| D20 | Postgres is CloudNativePG on the VPS. Superseded 2026-12-14 (Coolify). | [0020](0020-cloudnativepg.md) |
| D21 | Merging a pull request never resolves annotations automatically. | [0021](0021-merge-never-resolves.md) |
| D22 | One application organized in modules; packages and workspaces are dropped. | [0022](0022-single-modular-app.md) |
| D23 | The reader Pages site, the glossary feature, and the book CLIs are dropped. | [0023](0023-reader-site-glossary-and-book-clis-dropped.md) |
