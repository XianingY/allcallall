# Changelog

All notable changes to AllCallAll are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Security

- Configured Gin trusted proxies via `TRUSTED_PROXIES` so `X-Forwarded-Proto` and client IP headers are honored only from trusted proxies; hardened `ForceHTTPSRedirect` against `X-Forwarded-Host` injection.
- Hardened refresh-token rotation with atomic single-use conditional updates and automatic user-wide session revocation on revoked-token replay.
- Eliminated DNS-rebinding TOCTOU windows in knowledge URL ingestion via a custom SSRF-safe `DialContext` dialing validated literal IPs, expanded special-use IPv4/IPv6 CIDR checks, and bounded PDF extraction memory.
- Enforced organization role checks (`owner`/`admin`) on billing summary/usage endpoints, member checks on organization-scoped scheduled tasks, authorization + 50-email caps on `/presence`, and organization query fallback on room WebSockets.
- Sniffed attachment MIME types server-side (`http.DetectContentType`), neutralizing scriptable types (`text/html`, `image/svg+xml`, JavaScript, XML) to `application/octet-stream` with `X-Content-Type-Options: nosniff` and RFC 6266 `Content-Disposition`.
- Pinned 100% of third-party GitHub Actions across all workflows to immutable 40-character commit SHAs, narrowed workflow token permissions, and added concurrency cancellation.
- Hardened Helm `NetworkPolicy` isolation (excluding `sandbox-job` from default DNS egress and adding Prometheus scrape policies), HA Redis/MySQL Compose configs, Nginx TLS directives, and backup scripts (eliminating `eval`, CLI secret args, and blocking `SAVE`).
- Removed `SYSTEM_ALERT_WINDOW` from the Android release manifest and added `android:maxSdkVersion="32"` to legacy external storage permissions.

### Added

- Consolidated the standalone `allcallall-agent-runtime` Python workspace directly into `agent-runtime/` (`services/{agent-runtime,rag-runtime,sandbox-runner,reference-mcp}`, `packages/{shared,sdk}`, `uv.lock`), promoted authoritative JSON Schemas and golden fixtures into root `contracts/`, and integrated runtime documentation under `docs/agent-runtime/`.
- Bidirectional OpenAPI parity test (`backend/internal/server/routes_openapi_test.go`) guaranteeing every registered REST route matches `docs/api/openapi.yaml` and generated `@allcallall/api-types`.
- Shared URL deep-link parsers (`parseMeetingIdFromURL`, `parseConversationIdFromURL`, `parseInvitationCodeFromURL`) in `@allcallall/shared` with unit tests, wired into Mobile and aligned with Desktop.
- ESLint configuration and CI gate for the Electron desktop shell (`desktop/eslint.config.mjs`).
- Jest coverage reporting configuration (`test:jest:coverage`) in `mobile/`, expanded full-tree Web coverage (`web/src/**/*.{ts,tsx}`), and extended Mobile runner coverage checks across `src/`, `test/`, and `packages/shared/`.
- Repository governance and developer-experience files: `CHANGELOG.md`, `.github/release.yml`, `.github/CODEOWNERS`, `.editorconfig`, and `.devcontainer/devcontainer.json`.

### Changed

- Removed `jiebago` and its 4.8 MB dictionary in favor of zero-dependency CJK bigram/unigram + Unicode word tokenization in Go grounding checks.
- Hardened outbox event processing with panic recovery, worker-fenced status updates, and UTC Go timestamps (replacing MySQL-only `NOW()`).
- Hardened `ChatHub` WebSockets (read limits, pong deadlines, single-writer pings, graceful `Drain`) and ordered server shutdown (`HTTP` -> `workers/hubs` -> `DB/Redis`).
- Wired `react-native-webrtc@124.0.7` patch through `pnpm.patchedDependencies` and verified application in `deps:patch-check`.
- Unified Web error boundary (`ErrorBoundary.tsx`), CSS/Tailwind design tokens, meeting tab-lock TTL with heartbeat, E2EE sessionStorage parse recovery, and `apiDownload` refresh error handling.
- Decomposed Go bootstrap (`internal/bootstrap/{infra,workers,server}.go`), Mobile collaboration API (`mobile/src/api/collaboration/`), and `ConversationDetailScreen` into cohesive modules and eliminated `any` in Mobile WebRTC signaling helpers.
- Harmonized maintained product documentation under `docs/` to English and retired drifted `infra/k8s/` and legacy `contracts/fixtures/`.

### Removed

- Unused dependencies across `web/` and `mobile/`; aligned workspace TypeScript version to `^5.9.3`.
- Duplicate `backend/cmd/agent-eval/` evaluation copies and duplicate `AppErrorBoundary` component in `web/`.

## [0.3.0] - 2026-12-07

### Changed

- Migrated JavaScript monorepo workspaces (`web/`, `mobile/`, `desktop/`, `packages/*`) to `pnpm@10.34.9` with a single root `pnpm-lock.yaml` and cleared all High/Critical advisory findings.
- Cleaned legacy archive/interview assets and rewrote repository Git history to remove tracked build artifacts and oversized binaries.
- Landed P0 security and reliability fixes across Go backend, Web, Mobile, Desktop, Nginx/WAF, backup scripts, and CI workflows.
