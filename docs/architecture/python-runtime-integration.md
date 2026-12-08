# Python Agent Runtime Integration

AllCallAll keeps the Go backend (`backend/`) as the authoritative business data and approval plane while delegating AI orchestration and retrieval planning to the in-repo Python workspace (`agent-runtime/`). The current release baseline image tag is `v0.3.0`.

## Services and Capabilities

The Python workspace (`agent-runtime/`) provides:

- **Agent Runtime** (`agent-runtime/services/agent-runtime`, port `8090`): FastAPI + LangGraph harness with bounded role loops, dynamic routing (`chat`, `consult`, `risk`), two-tier `CheckAgent` quality/safety validation, context compression, MySQL/SQLite checkpoint persistence, and interrupt/resume approval support.
  - Presets: `meeting_brief`, `risk_review`, `follow_up_planner`, `context_qa`, and `react_general`.
  - Endpoints: `GET /health`, `GET /ready`, `GET /v1/capabilities`, `POST /v1/agents/react/run`, `POST /v1/agents/react/resume`, `POST /v1/workflows/{preset}/run`, `POST /v1/workflows/{preset}/resume`.
- **RAG Runtime** (`agent-runtime/services/rag-runtime`, port `8091`): Adaptive retrieval planning (`single_pass`, `graph_augmented`, `multi_hop`), reranking, evidence packs, grounding checks, and an optional Qdrant adapter.
- **Sandbox Runner** (`agent-runtime/services/sandbox-runner`, port `8093`): Isolated MCP execution worker and Unix-socket supervisor transport.
- **Reference MCP** (`agent-runtime/services/reference-mcp`): Deterministic HTTPS MCP server for end-to-end transport and idempotency testing.

## Authority Boundary

Go (`backend/`) owns:

- authentication, RBAC, and organization membership
- conversations, meetings, transcripts, and knowledge sources
- tool schema validation and read-tool authorization
- human approvals, audit history, and all durable business writes

Python (`agent-runtime/`) owns:

- LangGraph DAG orchestration and bounded ReAct role loops
- retrieval planning, reranking, and citation grounding
- prompt/provider adapters (`rules` and `openai_compatible`)
- structured trace events, write-tool proposals, and deterministic evaluations

Python calls Go read-only tools through the authenticated internal Tool Bridge:

- Go: `AGENT_RUNTIME_TOOL_TOKEN`
- Agent Runtime: `PY_AGENT_TOOL_BRIDGE_BASE_URL`, `PY_AGENT_TOOL_BRIDGE_TOKEN`
- RAG Runtime: `PY_RAG_TOOL_BRIDGE_BASE_URL`, `PY_RAG_TOOL_BRIDGE_TOKEN`

Mutating tools are never executed by Python. Python emits proposals such as `write_conversation_message`, `create_follow_up_task`, and `upsert_agent_memory`; Go creates approval records and executes writes only after explicit approval.

## Verification and Evaluation

Run deterministic runtime checks and evaluations from the repository root:

```bash
make contracts-check
make agent-runtime-test
make python-agent-eval
make python-rag-eval
make rerank-eval
```

These deterministic fixture evaluations verify orchestration invariants, grounding, approval safety, and retrieval metrics; they are regression gates rather than open-domain LLM quality claims.

## Related Documentation

- [Agent Runtime Overview](../agent-runtime/architecture/overview.md)
- [Harness Architecture](../agent-runtime/architecture/harness.md)
- [Loop Engineering](../agent-runtime/architecture/loop-engineering.md)
- [Runtime Configuration](../agent-runtime/reference/configuration.md)
- [Contract Governance](../../contracts/README.md)
