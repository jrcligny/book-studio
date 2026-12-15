# D4. Hosting is a single-node k3s on an OVH VPS

## Status

Accepted

## Context

The service is one process and one database. A multi-node cluster is more machinery than the traffic needs.

## Decision

Hosting is a single-node k3s on an OVH VPS (VPS-1 or VPS-2).

## Consequence

No Kubernetes ingress controller, no certificate manager, no public port (SPEC sections 13.1 and 13.3).

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
