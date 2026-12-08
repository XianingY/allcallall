# AGENTS.md — AllCallAll Contributor & Coding-Agent Guide

AllCallAll is a realtime collaboration + AI Agent platform. This unified
monorepo holds the Go backend, the Python Agent/RAG/Sandbox runtime workspace,
the authoritative JSON Schema contracts, the React web app, the Expo mobile app,
and the Electron desktop shell.

## Repository layout

- `backend/` — Go (Gin) API + embedded/extracted workers + sandbox control plane & supervisor. Source of truth for product data.
- `agent-runtime/` — Python FastAPI + LangGraph Agent Runtime, RAG Runtime, Sandbox Runner, Reference MCP, shared Python models, and Python SDK (`uv.lock` workspace).
- `contracts/` — authoritative JSON Schemas (`contracts/schemas/*.schema.json`) and golden fixtures (`contracts/fixtures/*.json`) for the Go ↔ Python runtime boundary.
- `web/` — React + Vite production web client.
- `mobile/` — Expo native Android/iOS app.
- `desktop/` — Electron wrapper around the web app.
- `packages/` — shared TypeScript packages (`@allcallall/api-types`, `@allcallall/shared`).
- `docs/` — maintained documentation set; entry point `docs/README.md` (`INDEX.md` is a compatibility pointer).

## Build & test commands

**JavaScript dependency installs always run from the repository root with pnpm.**
This is a pnpm workspaces repo (`pnpm-workspace.yaml`) and the root
`pnpm-lock.yaml` is the single source of truth. Never add workspace lockfiles
under `web/`, `mobile/`, or `desktop/`. `pnpm-workspace.yaml` sets
`nodeLinker: hoisted` for Expo Metro and Electron Builder compatibility.

**Python dependencies live in `agent-runtime/` with `uv.lock`.** Run
`make -C agent-runtime install-dev` (which uses `uv sync --frozen --all-packages --all-extras`
when `uv` is installed) to maintain the single `agent-runtime/.venv`.

Backend:
  cd backend && go build ./...
  cd backend && go test ./internal/...

Python Runtime:
  make -C agent-runtime install-dev
  make -C agent-runtime verify          # pytest (6 packages) + ruff + mypy + contracts-check + evals
  make contracts-check                  # verify contracts/schemas/*.schema.json are in sync

Web:
  cd web && pnpm run dev
  cd web && pnpm run typecheck   # tsc -p tsconfig.app.json --noEmit (bare `tsc --noEmit` is a no-op on the solution tsconfig)
  cd web && pnpm test

Mobile:
  cd mobile && pnpm run typecheck   # tsc --noEmit
  cd mobile && pnpm test            # runs test:runners (coverage gate) + test:unit + test:jest
  cd mobile && pnpm run test:jest   # jest-expo: the React-Native-dependent suites

  Two runners, by design:
  - `test:unit` runs an explicit file list on the Node test runner (tsx --test).
    Use it for pure-logic tests that do NOT import react-native (including
    `../packages/shared/{validation,format,e2ee,links}.test.ts`).
  - `test:jest` runs jest with the `jest-expo` preset for React-Native-dependent
    suites. The scope is pinned via `jest.testMatch` in package.json. jest needs
    the `jest-shims/expo-virtual-env.js` shim, mapped from the Metro-only
    virtual module `expo/virtual/env` (babel-preset-expo rewrites
    `process.env.EXPO_PUBLIC_*` into a named import from it).
  Add new pure-logic tests to the `test:unit` list; add new RN-dependent tests
  under one of the jest `testMatch` globs. An unlisted test silently never runs.

  Both `web` and `mobile` run React `19.2.3`, and `react-test-renderer` is
  pinned to `19.2.3` to match the app's React version.

Desktop:
  cd desktop && pnpm run dev
  cd desktop && pnpm run check && pnpm run lint

Root Makefile:
  make setup               # pnpm install + go mod download + agent-runtime/.venv install-dev
  make fmt                 # gofmt -w on backend/
  make lint                # go vet + golangci-lint + check-unbounded-find + Python ruff + web/mobile/desktop lint
  make test                # backend + Python runtime + web + mobile + desktop test suites
  make test-backend        # cd backend && go test ./...
  make contracts           # regenerate contracts/schemas/*.schema.json
  make contracts-check     # verify contracts/schemas/*.schema.json match Pydantic models
  make verify              # vendored patch check + backend tests + web/mobile typecheck + Python tests & contracts
  make verify-full         # what "ready to merge" means: patches + docs + Go build/vet/pagination/race +
                           #   web/mobile/desktop typecheck/lint/tests + full Python test/lint/mypy/contracts/uv.lock
  make web-contract-check  # web OpenAPI contract check

## Architecture boundaries

- Go backend (`backend/`) owns users, organizations, conversations, meetings,
  transcripts, permissions, approvals, audit logs, and write execution.
- Python runtime (`agent-runtime/`) owns agent orchestration, LangGraph
  workflows, RAG, rerank, grounding, traces, citations, tool proposals,
  sandbox runner execution, and evaluation.
- `contracts/` holds the authoritative JSON Schemas and golden fixtures,
  generated and checked via `make contracts` / `make contracts-check`.

## Security defaults

- Production MUST use HTTPS; never serve the API over plain HTTP. Set
  `SECURITY_REQUIRE_TLS=true` so the API rejects plaintext `/api/v1` traffic.
  Health, readiness, status and metrics endpoints are registered on a route
  group that does **not** apply this middleware, because kubelet probes talk
  to the Pod IP without an `X-Forwarded-Proto` header.
- Message privacy policies (retention TTL, envelope encryption, recall, search
  minimization, erasure, moderation) are assembled in
  `backend/internal/runtime/privacy.go`. Any new process must call
  `ApplyPrivacyPolicies` so policy stays consistent across API and workers.
- All secrets and keys come from environment variables; never hardcode
  credentials or tokens. `configs/config.yaml` supports `${VAR}` (required,
  fails startup when unset) and `${VAR:-default}` (optional).
- Never commit `.env`, `.omo`, `.workbuddy`, or `output/`.

## Conventions

- Write clear, descriptive commit messages.
- CI's merge-blocking workflows are `ci.yml` and `platform-ci.yml`. Keep both
  green before merging. `ci.yml` runs backend, mobile (including `test:runners`,
  `deps:patch-check`, and `pnpm audit`), web (including `contract:check`,
  `test:coverage` gate, and coverage artifact upload), the authenticated Beta
  Web E2E suite, and desktop checks/lint. `platform-ci.yml` runs the in-repo
  Python workspace & runtime suites (`uv lock --check`, `contracts-check`,
  pytest/ruff/mypy, deterministic evals), MySQL checkpoint idempotency contract,
  sandbox control plane + Go/Python supervisor contract, OpenAPI contract drift,
  Helm/Kubernetes schema validation, and image build+smoke+scan.
- Push over SSH.
- Never commit `.env`, `.omo`, `.workbuddy`, or `output/`.

## Docs entry points

- `docs/README.md` — maintained documentation set (covers Go backend, clients, infra, and `docs/agent-runtime/`).
- `INDEX.md`, `CLAUDE.md`, and `docs/reference/AGENTS.md` — compatibility pointers kept for
  old links and tooling conventions. **This root `AGENTS.md` is the single source of
  truth**; anything the pointers say that conflicts with it is out of date.
