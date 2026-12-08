# AllCallAll Integration

The Go backend (`backend/`) integrates the Python Agent and RAG runtimes (`agent-runtime/`) over HTTP.

## Environment Variables

Backend environment:

```bash
AGENT_RUNTIME=python_langgraph
PY_AGENT_RUNTIME_BASE_URL=http://agent-runtime:8090
PY_RAG_RUNTIME_BASE_URL=http://rag-runtime:8091
PY_AGENT_RUNTIME_STRICT=true
AGENT_RUNTIME_TOOL_TOKEN=<shared-token>
```

Agent Runtime environment:

```bash
PY_AGENT_PROVIDER=rules
PY_AGENT_TOOL_BRIDGE_BASE_URL=http://backend:8080
PY_AGENT_TOOL_BRIDGE_TOKEN=<shared-token>
PY_RAG_RUNTIME_BASE_URL=http://rag-runtime:8091
```

RAG Runtime environment:

```bash
PY_RAG_RERANK_PROVIDER=rules
PY_RAG_TOOL_BRIDGE_BASE_URL=http://backend:8080
PY_RAG_TOOL_BRIDGE_TOKEN=<shared-token>
```

## Local Compose Wiring

Both `infra/docker-compose.yml` and `infra/docker-compose.agent-runtime.local.yml` build the Python runtime services directly from the in-repo `agent-runtime/` workspace (`context: ../agent-runtime`).

The snippets above cover minimal cross-service wiring. The full runtime variable reference (including checkpointing, quality loops, and context compression) lives in the [configuration reference](../reference/configuration.md); Go backend configuration lives in [runtime configuration](../../reference/configuration/runtime.md).
