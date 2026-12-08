# Agent Runtime Quick Start

This guide starts the Python Agent and RAG runtime services inside the AllCallAll monorepo (`agent-runtime/`).

## Prerequisites

- Python 3.11 or newer (CI uses Python 3.12).
- `uv` (recommended) or `pip`/`venv`.

## Install and Verify

Run setup from `agent-runtime/`:

```bash
cd agent-runtime
make install-dev
make lock-check
make verify
```

## Run the Services

Start each service in its own terminal (from the repository root):

```bash
make run-agent-runtime
```

```bash
make run-rag-runtime
```

The Agent Runtime listens on port `8090` and the RAG Runtime listens on port `8091` by default. Health endpoints are available at `/health`.

## Connect the Product Backend

The minimal environment settings and Compose integration are documented in [AllCallAll Integration](../guides/allcallall-integration.md). Review the [Configuration Reference](../reference/configuration.md) before enabling model providers, checkpoint persistence, or external retrieval adapters.

## Next Steps

- [Architecture Overview](../architecture/overview.md)
- [Tool Bridge Protocol](../reference/tool-bridge-protocol.md)
- [Evaluation Methodology](../evaluation/methodology.md)
