# Workflows to copy by hand

This repository's GitHub token cannot write `.github/workflows`. The files in this directory are the workflows the owner copies into place.

- `ci.yml` belongs in **this** repository as `.github/workflows/ci.yml`. It runs the test suite and `npm run validate:specs` (OpenSpec structure, `example.jsonl` against the event schema, and `openspec validate --specs --strict`).
- `pages.yml` belongs in **this** repository as `.github/workflows/pages.yml`. On a push to `main` it builds `site/` with base path `/book-studio/` and deploys `site/dist` to GitHub Pages with `actions/configure-pages`, `actions/upload-pages-artifact`, and `actions/deploy-pages`. Until that copy exists, publish with `npm run publish:specs` ([`scripts/publish-specs.sh`](../../scripts/publish-specs.sh)), which pushes the built site to the orphan branch `gh-pages`. The Pages setting for that path is **Deploy from a branch**, branch `gh-pages`, folder `/`. If the source is later switched to **GitHub Actions**, the `gh-pages` branch becomes unused: Pages serves the workflow artifact, and further branch pushes do not update the site.
- `notify-annot.yml` belongs in **jrcligny/ai-generated-books** as `.github/workflows/notify-annot.yml`. It is the reconcile call from annotation SPEC §10.3. It sends `Authorization: Bearer` with the `ci` API key (`ANNOT_TOKEN`). It does not resolve annotations. A merge only supplies the optional "PR #N merged" label.

Do not commit these files under `.github/workflows` from an agent that lacks the workflow scope.
