# Runtime Contract Governance

This directory contains the authoritative JSON Schemas and golden fixtures defining the HTTP API boundary between the **Go backend** (`backend/`) and the **Python Agent/RAG runtimes** (`agent-runtime/`).

## Layout

- `contracts/schemas/agent-runtime.schema.json` — generated JSON Schemas for the Agent Runtime HTTP API.
- `contracts/schemas/rag-runtime.schema.json` — generated JSON Schemas for the RAG Runtime HTTP API.
- `contracts/fixtures/*.json` — golden request/response fixtures used by contract and evaluation checks.

## Commands

Regenerate schemas from the Pydantic models in `agent-runtime/`:

```bash
make contracts
```

Verify committed schemas are up to date:

```bash
make contracts-check
```

## Governance Rules

1. Any change to the Go ↔ Python runtime HTTP API boundary must update the Pydantic models in `agent-runtime/` and regenerate `contracts/schemas/*.schema.json` via `make contracts`.
2. Both `backend/` and `agent-runtime/` must remain wire-compatible with the committed schemas; `platform-ci.yml` enforces `make contracts-check` on every pull request and push.
3. Update `contracts.sha256` in `release/manifest.yaml` whenever schemas change and verify with `make release-check`.
