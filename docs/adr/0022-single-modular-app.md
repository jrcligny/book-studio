# D22. One application organized in modules

## Status

Accepted (2026-12-15)

## Context

book-studio grew as an npm workspaces monorepo: `packages/anchoring`, `packages/platform`, `packages/reader`, and `modules/annotation`. Only one deployable exists, the annotation service that Coolify builds from the Dockerfile. Nothing is published to a registry. The package boundaries cost four `package.json` files, four tsconfigs, per-package scripts, and a Dockerfile that knows the workspace layout, while the real boundaries (pure kernel, I/O, delivery) were only enforced for `modules/annotation`.

## Decision

book-studio is **one application** with one `package.json`, one strict `tsconfig.json`, one test and coverage setup, and no npm workspaces. Code lives under `src/`:

- `src/modules/<name>/`: a feature module (`annotation`, `reading`). A module exposes a public API (`index.ts`, and `server.ts` for server-only entry points). Other code imports a module only through that API.
- `src/shared/<name>/`: kernels shared by modules (`anchoring`, `git`). Shared code never imports a module.
- `src/config/`: the only code that reads `process.env`, once at startup.
- `src/compose.ts`: the single composition root.

Layers inside a module follow the size of the module: `annotation` keeps `domain/`, `application/`, `infrastructure/`, `interface/`; `reading` has `domain/` (pure renderer, source map, category rules) and `infrastructure/` (file loaders) only, because it has no use cases of its own. `shared/anchoring` stays a flat pure library. dependency-cruiser enforces the boundaries with every rule as an error.

## Consequence

D19 (reader in this repository) still holds; the reader becomes `src/modules/reading`. D16 (separate annotation and translation modules) still holds; modules share `src/shared/*` and each other's public API instead of packages. A future translation module or export add-on is a new folder under `src/modules/`, not a package. Architecture lives in ADRs, `AGENTS.md`, and the README; OpenSpec describes only behavior that users can observe.
