# AllCallAll Agent Runtime

Python orchestration, retrieval, sandbox execution, and evaluation workspace inside the AllCallAll monorepo.

## Responsibilities and Safety Boundary

The Go backend (`../backend/`) remains authoritative for users, organizations, conversations, meetings, transcripts, permissions, approvals, audit logs, and durable writes. This workspace (`agent-runtime/`) owns LangGraph orchestration, retrieval planning, reranking, grounding, citations, tool proposals, sandbox runner execution, and evaluation.

The runtime reads authorized context through the Go Tool Bridge and never mutates product databases directly. Write-capable tools emit approval-required proposals; Go validates permissions, records the audit trail, and executes approved writes.

## Workspace Layout

| Path | Responsibility |
| --- | --- |
| `services/agent-runtime/` | FastAPI and LangGraph Agent orchestration service |
| `services/rag-runtime/` | Retrieval planning, reranking, evidence packs, and grounding service |
| `services/sandbox-runner/` | Isolated execution worker and supervisor transport |
| `services/reference-mcp/` | Deterministic HTTPS MCP reference service |
| `packages/shared/` | Shared Pydantic contracts, scoring, and runtime utilities |
| `packages/sdk/` | Typed Python client for Agent and RAG services |
| `scripts/` | Schema generation (`generate_contracts.py`), SFT export, and online eval scripts |
| `examples/` | Local standalone Compose and curl examples |

Authoritative JSON Schemas and golden fixtures live at the repository root in [contracts/README.md](../contracts/README.md).

## Quick Start

Python 3.11+ is required (CI uses Python 3.12); `uv` is recommended to sync the frozen `uv.lock`:

```bash
cd agent-runtime
make install-dev
make lock-check
make verify
```

Run the services locally (or from the repo root via `make run-agent-runtime` / `make run-rag-runtime`):

```bash
make run-agent-runtime
make run-rag-runtime
```

## Runtime APIs

Agent Runtime (`:8090`):

- `GET /health`
- `GET /ready`
- `GET /v1/capabilities`
- `POST /v1/agents/react/run`
- `POST /v1/agents/react/resume`
- `POST /v1/workflows/{preset}/run`
- `POST /v1/workflows/{preset}/resume`

RAG Runtime (`:8091`):

- `GET /health`
- `GET /ready`
- `GET /v1/capabilities`
- `POST /v1/retrieval/query`
- `POST /v1/retrieval/rerank`
- `POST /v1/retrieval/agentic`
- `POST /v1/grounding/check`

## Documentation

- [Documentation index](../docs/README.md)
- [Runtime quick start](../docs/agent-runtime/getting-started/quick-start.md)
- [Architecture overview](../docs/agent-runtime/architecture/overview.md)
- [Harness architecture](../docs/agent-runtime/architecture/harness.md)
- [Configuration reference](../docs/agent-runtime/reference/configuration.md)
- [Tool Bridge protocol](../docs/agent-runtime/reference/tool-bridge-protocol.md)
- [AllCallAll integration](../docs/agent-runtime/guides/allcallall-integration.md)
- [Evaluation methodology](../docs/agent-runtime/evaluation/methodology.md)
- [Engineering harness](../docs/agent-runtime/evaluation/engineering-harness.md)
- [Contract governance](../contracts/README.md)

See [.github/CONTRIBUTING.md](../.github/CONTRIBUTING.md), [.github/SECURITY.md](../.github/SECURITY.md), and [LICENSE](../LICENSE) for contribution and security policies.
