# FAQ

Frequently asked questions for AllCallAll development. If an answer conflicts
with current code, prefer the root `README.md`, `AGENTS.md`, `backend/README.md`,
and `docs/README.md`.

## Repository Layout

### How is the monorepo organized?

AllCallAll is a single unified monorepo containing:

- `backend/` — Go API, workers, and Sandbox Control Plane/Supervisor (authoritative product data and writes).
- `agent-runtime/` — Python FastAPI + LangGraph Agent Runtime, RAG Runtime, Sandbox Runner, Reference MCP, shared models, and SDK (`uv.lock` workspace).
- `contracts/` — Authoritative JSON Schemas and golden fixtures for the Go ↔ Python HTTP boundary.
- `web/`, `mobile/`, `desktop/`, `packages/` — React Web, Expo Mobile, Electron Desktop, and shared TypeScript packages (`pnpm-lock.yaml`).
- `infra/` — Docker Compose, Nginx, observability, and Kubernetes Helm chart.

Go and Python still maintain a strict runtime boundary over HTTP (Tool Bridge, shared `AGENT_RUNTIME_TOOL_TOKEN`): write operations remain proposal-only in Python and are approved and executed exclusively by Go.

## Local Development

### How do I install dependencies and start locally?

See [Quick Start](../getting-started/quick-start.md) for the full flow. Short version from the repository root:

```bash
make setup
./scripts/development/start-services.sh
```

Then start the Go API (`cd backend && CONFIG_PATH=./configs/config.yaml go run ./cmd/server`), Web (`pnpm --filter allcallall-web run dev`), and optionally the Python runtimes (`make run-agent-runtime` and `make run-rag-runtime`).

### How do I run the test suites?

- Full merge gate: `make verify-full`
- Backend: `cd backend && go build ./... && go test -race ./...`
- Python runtime: `make -C agent-runtime verify` (pytest across all 6 workspace packages, ruff, mypy strict, `contracts-check`, deterministic evals)
- Web: `pnpm --filter allcallall-web run typecheck && pnpm --filter allcallall-web run lint && pnpm --filter allcallall-web run test:coverage`
- Mobile: `pnpm --filter allcallall-mobile run typecheck && pnpm --filter allcallall-mobile run lint && pnpm --filter allcallall-mobile test`
- Desktop: `pnpm --filter allcallall-desktop run check && pnpm --filter allcallall-desktop run lint`

### Git push fails over HTTPS — what now?

Push over SSH (`git@github.com:XianingY/allcallall.git`).

## CI/CD

### Which workflows run on this repo?

- `ci.yml` — Backend (with `-race`), Mobile (`test:runners`, `deps:patch-check`, `pnpm audit`), Web (`contract:check`, `test:coverage`, bundle budget, E2E), Desktop (`check`, `lint`, build).
- `platform-ci.yml` — In-repo Python workspace (`uv lock --check`, `contracts-check`, pytest/ruff/mypy, evals), MySQL checkpoint/idempotency contract, Sandbox Go + Go/Python supervisor contract, OpenAPI drift, Helm/kubeconform validation, and image build/smoke/Trivy scans.
- `release.yml` — Triggered on `v*.*.*` tags to build, scan, SBOM, push, and cosign-sign all 8 container images under `ghcr.io/xianingy/allcallall/*`.

## Security and Configuration

### Is the support API open by default?

No. `SUPPORT_INTERNAL_ONLY` is fail-closed: unless explicitly disabled, the internal support API only accepts requests from internal networks (`403 SUPPORT_NETWORK_FORBIDDEN` otherwise), and public Nginx blocks `/api/v1/internal/`.

### Is there global rate limiting?

Yes. `GlobalRateLimit` middleware applies per-client-IP coarse limiting to all endpoints except `/health` (`GLOBAL_RATE_LIMIT`, default 600 per `GLOBAL_RATE_WINDOW`, default 1m). It fails open if Redis is unhealthy.

### Where are mobile E2EE keys stored?

In the platform Keychain/Keystore (native targets, with hardware-backed keystore preferred and software keystore fallback). Web targets use ephemeral `sessionStorage` only. Identity keys are never written to plaintext `AsyncStorage` or `localStorage`.

### Where is the full environment variable reference?

- Backend / web / mobile / infra: [Runtime Configuration](../reference/configuration/runtime.md)
- Python runtime (`PY_AGENT_*` / `PY_RAG_*`): [Agent Runtime Configuration](../agent-runtime/reference/configuration.md)

## Documentation

### Where is the documentation index?

The canonical documentation index for the entire unified repository is [docs/README.md](../README.md) (with root [INDEX.md](../../INDEX.md) kept as a compatibility pointer).
