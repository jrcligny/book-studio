# D12. An MCP server is the AI channel

## Status

Accepted

## Context

Grok needs a tool channel that is not the human UI. MCP over Streamable HTTP is that channel.

## Decision

An MCP server is the AI channel.

## Consequence

Grok reads annotations, records verdicts, and comments through MCP over Streamable HTTP (SPEC section 11.8). It does not resolve. Authentication is an API key of role `mcp`, not Cloudflare Access.

## Source

Extracted from [docs/annotations/SPEC.md](../annotations/SPEC.md) §3.1. That section is the index.
