# AllCallAll

[简体中文](README.zh-CN.md) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

AllCallAll is an open-source realtime collaboration platform with an AI Agent
layer. It combines team conversations, meetings, recordings, transcripts,
knowledge retrieval, approval-gated automation, and administration in one
self-hostable monorepo.

## Why AllCallAll

Collaboration products often separate discussion, meetings, searchable context,
and AI automation into disconnected systems. AllCallAll keeps those workflows
together while preserving a strict authority boundary: the Go platform owns
product data and writes, while the Python runtime proposes and explains Agent
actions.

The project is designed for contributors who want to study or extend a real
cross-platform system rather than a single-framework demo.

## What Is Included

- Organization workspaces, invitations, contacts, conversations, notes, and
  audit trails.
- Realtime messaging, presence, WebSocket replay, WebRTC signaling, meeting
  rooms, recordings, and transcript ingestion.
- A React/Vite production Web client, an Expo Android/iOS client, and a thin
  Electron desktop shell.
- In-repo Python Agent Runtime (`agent-runtime/`) with LangGraph orchestration,
  bounded Agentic RAG, grounding, citations, sandboxed MCP execution, memory,
  approvals, and evaluation.
- MySQL, Redis, S3-compatible recording storage, optional Kafka-compatible
  event transport, optional Elasticsearch, and Kubernetes/Helm assets.
- Contract, unit, integration, browser, mobile, desktop, security, and
  image-validation checks in CI.

Realtime translation code remains for compatibility, but its mobile UI entry
points are currently hidden. Deterministic evaluation results are regression
evidence for checked fixtures, not general model-quality claims.

## Architecture

```text
React Web ─┐
Expo Mobile├──> Go API / workers ───> MySQL, Redis, object storage
Electron ──┘            │
                        ├──> Python Agent Runtime (agent-runtime/) ──> model providers
                        ├──> Python RAG Runtime (agent-runtime/) ────> retrieval adapters
                        └──> Sandbox Control Plane + Runner ─────────> isolated MCP tools
```

Although unified in one repository, Go and Python maintain a strict runtime boundary:

- `backend/` (Go) owns users, organizations, conversations, meetings,
  transcripts, permissions, approvals, audit logs, and write execution.
- `agent-runtime/` (Python) owns LangGraph orchestration, retrieval planning,
  reranking, grounding, citations, tool proposals, sandbox runner execution,
  and evaluation.
- HTTP, OpenAPI (`docs/api/openapi.yaml`), JSON Schemas (`contracts/schemas/`),
  and the Go Tool Bridge form the integration boundary. Python never writes
  product data directly.

See the [system documentation](docs/README.md) for data flows and component
details.

## Quick Start

Prerequisites: Go 1.27, Node.js 24 with pnpm 10, Python 3.12 with `uv` (for
Agent/RAG services), and Docker Compose.

Install workspace dependencies from the repository root and start MySQL and
Redis:

```bash
make setup
./scripts/development/start-services.sh
```

Run the Go API:

```bash
cd backend
CONFIG_PATH=./configs/config.yaml go run ./cmd/server
```

In separate terminals, start the Web client (and optionally the Python Agent &
RAG runtimes):

```bash
pnpm --filter allcallall-web run dev
make run-agent-runtime
make run-rag-runtime
```

The Web app is served at `http://localhost:5173`; the API health endpoint is
`http://localhost:8080/api/v1/health`. For native, desktop, extracted-worker,
and Agent runtime setup, follow the maintained [Quick Start](docs/getting-started/quick-start.md).

## Repository Map

| Path | Responsibility |
| --- | --- |
| `backend/` | Go/Gin API, product domains, persistence, workers, sandbox control plane & supervisor |
| `agent-runtime/` | Python FastAPI + LangGraph Agent Runtime, RAG Runtime, Sandbox Runner, Reference MCP, and SDK |
| `contracts/` | Authoritative JSON Schemas and golden fixtures for the Go ↔ Python runtime boundary |
| `web/` | React + Vite production Web application |
| `mobile/` | Expo native Android/iOS application |
| `desktop/` | Electron shell around the Web application |
| `packages/` | Shared TypeScript packages (`@allcallall/api-types`, `@allcallall/shared`) |
| `infra/` | Local infrastructure, Docker Compose, images, and Kubernetes Helm chart |
| `deploy/` | Deployment-oriented configuration and scripts |
| `docs/` | Maintained product and runtime documentation (`docs/agent-runtime/`) |

## Documentation

- [Documentation index](docs/README.md)
- [Quick start](docs/getting-started/quick-start.md)
- [Backend guide](backend/README.md)
- [Agent runtime guide](agent-runtime/README.md)
- [API reference](docs/reference/api/http-api.md)
- [Configuration reference](docs/reference/configuration/runtime.md)
- [Deployment guide](docs/guides/deployment/deployment-guide.md)
- [Message privacy and compliance](docs/reference/security/privacy-and-compliance.md)

`INDEX.md` remains as a compatibility pointer for older links.

## Project Status

AllCallAll is under active development and remains pre-1.0. The core product
flows and automated checks are implemented, while deployment hardening,
large-scale validation, and some optional integrations continue to evolve.

The merge-ready local gate is:

```bash
make verify-full
```

Use `make verify` for a faster development check; it omits full linting and
several client test suites.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the
[Code of Conduct](CODE_OF_CONDUCT.md), and use the issue and pull-request
templates. JavaScript dependency installation for `web/`, `mobile/`, and
`desktop/` must always run from the repository root via `pnpm` so the root
`pnpm-lock.yaml` remains authoritative; Python dependencies are managed via
`agent-runtime/uv.lock`.

## Security and Support

Do not disclose vulnerabilities in public issues. Follow the private reporting
instructions in [SECURITY.md](SECURITY.md). For usage questions, reproducible
bugs, and feature discussions, see [SUPPORT.md](SUPPORT.md).

## License

AllCallAll is available under the [MIT License](LICENSE).
