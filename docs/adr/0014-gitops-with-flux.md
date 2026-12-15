# D14. GitOps with Flux from one repository

## Status

Accepted

## Context

The cluster should follow this repository rather than a dashboard. Image tags move by automation, secrets by SOPS.

## Decision

GitOps with Flux from one repository.

## Consequence

The service repository holds the app, the Helm chart, and the Flux manifests. Images are built by GitHub Actions to GHCR. Flux image automation (`ImageRepository`, `ImagePolicy`, `ImageUpdateAutomation`) commits the new tag with a write deploy key scoped to this repository. Secrets are SOPS + age (SPEC sections 3.5 and 13.2).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
