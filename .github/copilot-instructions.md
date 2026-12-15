# GitHub Copilot

Read and follow [AGENTS.md](../AGENTS.md) at the repository root before editing.

Non-negotiable reminders from that file:

- Keep `openspec/specs/` and `docs/annotations/SPEC.md` in sync with behavior, and run `npm run validate:specs`. OpenSpec describes observable behavior only; architecture goes in `docs/adr/` and AGENTS.md.
- Never add or edit `.github/workflows/`. Workflows live in `deploy/workflows/` and the owner copies them by hand.
- UI is shadcn/ui, light and dark. Never use green, emerald, or lime.
- The AI never resolves, reopens, triages, or recategorizes an annotation.
- The service never writes to GitHub (read-only git, no GitHub API).
- Domain stays pure. `process.env` is read only in config, once at startup.
