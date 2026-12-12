# Workflows to copy by hand

This repository's GitHub token cannot write `.github/workflows`. The files in this directory are the workflows the owner copies into place.

- `ci.yml` belongs in **this** repository as `.github/workflows/ci.yml`.
- `notify-annot.yml` belongs in **jrcligny/ai-generated-books** as `.github/workflows/notify-annot.yml`. It is the reconcile call from annotation SPEC §10.3. It does not resolve annotations. A merge only supplies the optional "PR #N merged" label.

Do not commit these files under `.github/workflows` from an agent that lacks the workflow scope.
