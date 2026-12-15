# Tasks

## 1. Decisions

- [x] 1.1 ADR 0022 (single modular app) and ADR 0023 (site, glossary, CLIs dropped); D4, D5, D14, D20 marked superseded
- [x] 1.2 `npm run validate:specs` passes

## 2. Remove the site, the glossary, and the book CLIs

- [x] 2.1 Move the theme toggle into the annotation app
- [x] 2.2 Delete `packages/reader/web`, `client`, `ci`, the site model, glossary code, checks, and CLIs, with their tests and dependencies
- [x] 2.3 Corpus tests no longer expect the rejected categories
- [x] 2.4 Update `openspec/specs/reader` and `docs/reader/SPEC.md`

## 3. One application

- [x] 3.1 One `package.json`, one strict `tsconfig.json`, no workspaces; Dockerfile checked locally
- [x] 3.2 Move code into `src/modules`, `src/shared`, `src/config`, `src/compose.ts`; Dockerfile and entrypoint checked locally
- [x] 3.3 Annotation interface reaches book files only through ports
- [x] 3.4 `src/shared/git` takes its configuration as parameters and no longer changes `process.env`
- [x] 3.5 Split `reanchor.ts`
- [x] 3.6 `reading`: `domain/` and `infrastructure/`, `render` split by step
- [x] 3.7 dependency-cruiser boundaries, every rule an error
- [ ] 3.8 One coverage gate; `deploy/workflows/ci.yml` updated

## 4. Documentation

- [ ] 4.1 Architecture requirements leave `openspec/specs/*` for ADRs and docs
- [ ] 4.2 README, `AGENTS.md`, agent pointers, `docs/annotations/SPEC.md` drift
- [ ] 4.3 The specs site still builds
- [ ] 4.4 `npm run validate:specs` passes, then archive the change
