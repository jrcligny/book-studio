# OpenSpec changes

Proposed behavior changes live here, one folder per change, until they are archived into `openspec/specs/`.

A change folder follows the [OpenSpec spec-driven schema](https://github.com/Fission-AI/OpenSpec): `proposal.md`, `design.md`, `tasks.md`, and delta specs under `specs/<domain>/spec.md` with `## ADDED Requirements`, `## MODIFIED Requirements`, `## REMOVED Requirements`, or `## RENAMED Requirements`.

`clean-architecture/` is in flight. It records the layering, the error model, and the config-injection design. Behavior deltas are added only when a pull request changes what a caller can observe. The specs under `openspec/specs/` describe the repository as it stands: implemented behavior for the reader, anchoring, and the annotation MVP, and the decided contracts for translation and export add-ons (not built yet).

Archive a change only after the code and the main spec say the same thing. `docs/` stays the architecture record; update the linked section in the same change.
