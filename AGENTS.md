# AGENTS.md — AllCallAll Contributor & Coding-Agent Guide

AllCallAll is a realtime collaboration + AI Agent platform. This monorepo holds
the Go backend, the React web app, the Expo mobile app, and the Electron desktop
shell. The Python Agent/RAG runtime lives in a separate repository
(`../allcallall-agent-runtime`), checked out as a sibling directory and built in
CI (`platform-ci.yml`).

## Repository layout

- `backend/` — Go (Gin) API + embedded/extracted workers. Source of truth for product data.
- `web/` — React + Vite production web client.
- `mobile/` — Expo native Android/iOS app.
- `desktop/` — Electron wrapper around the web app.
- `contracts/` — legacy JSON fixtures only; authoritative schemas live in the sibling Python repo.
- `docs/` — maintained documentation set; entry point `docs/README.md` (`INDEX.md` is a compatibility pointer).

## Build & test commands

**Dependency installs always run from the repository root with pnpm.** This is a
pnpm workspaces repo (`pnpm-workspace.yaml`) and the root `pnpm-lock.yaml` is
the single source of truth. Never add workspace lockfiles under `web/`,
`mobile/`, or `desktop/`. `pnpm-workspace.yaml` sets `nodeLinker: hoisted` for Expo Metro and
Electron Builder compatibility.

Backend:
  cd backend && go build ./...
  cd backend && go test ./internal/...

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
    `../packages/shared/{validation,format,e2ee}.test.ts`).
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

Root Makefile (`make verify` runs backend tests + `cd web && pnpm run typecheck` + mobile tsc +
Python pytest; the Python steps are skipped with a notice when the sibling
`allcallall-agent-runtime` checkout is absent). The web project uses a solution tsconfig, so a bare `tsc --noEmit` is a
no-op there — always use `cd web && pnpm run typecheck`):
  make fmt                 # gofmt -w on backend/
  make lint                # go vet + golangci-lint + check-unbounded-find (backend) + lint (web + mobile)
  make test                # backend + web + mobile + desktop test suites
  make test-backend        # cd backend && go test ./...
  make verify              # vendored patch check + backend tests + web/mobile typecheck (+ python when the
                           #   sibling repo is present). Quick, but NOT complete:
                           #   no lint, no web/mobile test suites.
  make verify-full         # what "ready to merge" means: vendored patch check + build + vet + the pagination
                           #   gate + every test suite + lint on clients +
                           #   python pytest. Fails if the sibling repo is missing
                           #   instead of silently skipping it.
  make web-contract-check  # web OpenAPI contract check

## Architecture boundaries

- Go backend (`backend/`) owns users, organizations, conversations, meetings,
  transcripts, permissions, approvals, audit logs, and write execution.
- Python runtime (`../allcallall-agent-runtime`) owns agent orchestration,
  LangGraph workflows, RAG, rerank, grounding, traces, citations, tool
  proposals, and evaluation.
- `contracts/` in this repo holds legacy fixtures only; authoritative schemas
  are generated and checked in the sibling repo via `make contracts-check`.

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
  Web E2E suite, and desktop checks. `platform-ci.yml` runs
  the Python agent/RAG runtimes, MySQL checkpoint idempotency contract, sandbox
  control plane, OpenAPI contract drift, Helm/Kubernetes schema validation, and
  image build+scan.
- Push over SSH.
- Never commit `.env`, `.omo`, `.workbuddy`, or `output/`.

## Docs entry points

- `docs/README.md` — maintained documentation set.
- `INDEX.md`, `CLAUDE.md`, and `docs/reference/AGENTS.md` — compatibility pointers kept for
  old links and tooling conventions. **This root `AGENTS.md` is the single source of
  truth**; anything the pointers say that conflicts with it is out of date.
