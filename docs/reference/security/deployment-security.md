# AllCallAll Security Guide

## Overview

This document outlines infrastructure, authentication, transport, and operational security best practices for developing and running AllCallAll in production. For message retention, envelope encryption, recall, erasure, and PIPL compliance controls, see [Message Privacy and Compliance](privacy-and-compliance.md).

## Authentication and Authorization

### 1. JWT Token Security

#### Signing Secret Requirements

- Generate a cryptographically random secret of at least 32 bytes: `openssl rand -base64 32`.
- **Startup enforcement**: The Go backend rejects startup if `JWT_SECRET` is shorter than 32 bytes, preventing offline brute-force attacks against HS256 signatures.
- Configure bounded lifetimes:
  - Access token: 15–60 minutes
  - Refresh token: 7 days (rotated on every refresh; replay of a revoked refresh token revokes all active sessions for the user)

#### Token Storage

- **Mobile clients**: Store session material in platform secure storage (iOS Keychain / Android Keystore with hardware-backed keystore preferred and software keystore fallback when TEE/StrongBox is unavailable).
- **Web client**: Keep access tokens in memory only and rely on `HttpOnly`, `Secure`, `SameSite` refresh cookies; never persist tokens in `localStorage`.

#### Token Transport

```http
# Always send bearer tokens over HTTPS in production
Authorization: Bearer <token>
```

### 2. Password Security

#### Session Isolation on Password Changes

- Changing a password or completing a verified password reset revokes all active refresh sessions for that user (including the current device) so a previously stolen refresh cookie cannot survive recovery.
- Email verification codes (registration, password reset, account deletion) are stored only as SHA-256 hashes and compared in constant time.
- Password-reset initiation returns a uniform response regardless of whether an email exists to prevent account enumeration.

#### Password Policy and Hashing

- Minimum length: 8 characters (recommended: mixed case, digits, and symbols; avoid common weak passwords).
- Passwords are hashed with `bcrypt` (`golang.org/x/crypto/bcrypt`) using automatic per-password salts and constant-time verification (`bcrypt.CompareHashAndPassword`).

### 3. Access Control

- All authenticated routes pass through JWT authentication middleware (`AuthMiddleware`), and organization-scoped operations enforce membership and role checks (`owner` / `admin` vs. `member`).
- Internal support endpoints (`/api/v1/internal/*`) require dedicated service tokens and are blocked at the public reverse proxy (`infra/nginx.tls.conf`).

## Data Protection

### 1. Encryption at Rest and in Transit

- **Passwords**: `bcrypt` salted hashes.
- **Secrets (`JWT_SECRET`, SMTP passwords, Vault/OpenBao tokens, `MESSAGE_ENCRYPTION_MASTER_KEY`)**: Injected exclusively via environment variables or a secret manager; never committed to Git.
- **Transport**: Enforce HTTPS for API traffic (`SECURITY_REQUIRE_TLS=true`), WSS for WebSockets, and TLS/STARTTLS for SMTP.

### 2. Log Redaction and Minimization

- Never log raw passwords, bearer tokens, refresh cookies, verification codes, or unwrapped MCP secrets.
- Redact PII such as email local-parts in diagnostic logs where full addresses are not required.

### 3. Input Validation and Injection Prevention

- Validate all request payloads via Gin struct binding tags and enforce strict pagination/batch limits (checked in CI by `backend/cmd/check-unbounded-find`).
- Use parameterized GORM queries exclusively — never concatenate untrusted input into raw SQL.
- Enforce Content Security Policy (`CSP`), `X-Content-Type-Options: nosniff`, and MIME sniffing on attachment uploads (neutralizing active content types such as HTML/SVG/JS to `application/octet-stream` with `Content-Disposition: attachment`).

## Transport and Network Security

### 1. HTTPS / WSS Reverse Proxy Configuration

- Use certificates issued by a trusted CA (e.g., Let's Encrypt with automated renewal) and enable HSTS (`Strict-Transport-Security: max-age=31536000; includeSubDomains`).
- Set `TRUSTED_PROXIES` to the exact reverse-proxy / ingress CIDR(s) so `X-Forwarded-Proto` and client IP headers are honored only from trusted proxies (default: loopback `127.0.0.1`, `::1`).
- See [infra/nginx.tls.conf](../../../infra/nginx.tls.conf) for the reference production Nginx configuration (HTTP/2, TLS 1.2/1.3, `ssl_session_tickets off`, WebSocket proxy locations, CSP headers, and `/api/v1/internal/` denial).

### 2. CORS Configuration

- Configure `CORS_ALLOWED_ORIGINS` explicitly to trusted production frontend origins when `AllowCredentials` is enabled; never combine wildcard `*` origins with credentials.

## Threat Mitigations

### 1. Brute-Force and Rate Limiting

- Rate-limit authentication, verification-code, and password-reset endpoints per IP and per account, returning `Retry-After` headers when throttled.
- Email verification codes are 6 digits, expire after 10 minutes, enforce atomic attempt counters, and are invalidated immediately after use.

### 2. WebRTC and TURN Security

- WebRTC media streams are encrypted end-to-end over DTLS-SRTP (with optional application-layer E2EE key exchange via `@allcallall/shared`).
- Configure TURN credentials via environment variables (`TURN_USERNAME`, `TURN_PASSWORD`) or time-limited ephemeral TURN secrets; never hardcode static credentials in `infra/turnserver.conf`.

### 3. WebSocket Authentication

- WebSocket connections (`chat`, `rooms`, `signaling`, `translation`) authenticate with short-lived single-use tickets issued over authenticated HTTPS (`POST /api/v1/ws/tickets`) rather than placing long-lived JWTs in URL query strings that could leak into proxy access logs.

### 4. SSRF Protection

- Knowledge URL ingestion and MCP endpoint validation block loopback, link-local, RFC1918, CGNAT, and IPv4-mapped IPv6 addresses at both URL validation and socket-dial time (dialing the validated literal IP directly to prevent DNS-rebinding TOCTOU attacks).

## Security Monitoring and Incident Response

### 1. Audit Events and Metrics

- Emit structured audit logs for authentication events, password resets, role/policy changes, tool approvals, message recalls/erasures, and abuse reports.
- Alert on abnormal login failure spikes, refresh-token reuse revocations, elevated 4xx/5xx error rates, and sandbox/SSRF rejections.

### 2. Incident Classification and Response

- **P0 (Critical)**: Active data exfiltration, credential compromise, or unauthorized remote code execution.
- **P1 (High)**: Authorization bypass, tenant boundary breach, or production outage.
- **P2 (Medium)**: Information disclosure or localized denial of service.
- **P3 (Low)**: Hardening gap or non-exploitable misconfiguration.

Response lifecycle:

```text
1. Detect & Triage -> 2. Classify & Assess -> 3. Contain & Isolate -> 4. Eradicate & Recover -> 5. Postmortem & Prevention
```

For suspected credential or data exposure: confirm scope, revoke affected tokens/secrets immediately, preserve immutable audit logs, notify affected stakeholders, ship fixes, and complete a root-cause postmortem.

## Production Hardening Checklist

### Infrastructure and Hosts

- Restrict host firewall ingress to required ports (443, and SSH over bastion/VPN only).
- Disable SSH password login (`PasswordAuthentication no`) and root SSH (`PermitRootLogin no`).
- Bind internal datastores (MySQL, Redis, Elasticsearch, Prometheus, Grafana) to private networks or loopback (`127.0.0.1`), never `0.0.0.0` on public interfaces.
- Keep `PPROF_ENABLED=false` in production (bound to `127.0.0.1:6060` only when explicitly enabled for local profiling).
- Require Redis authentication (`requirepass`) and disable dangerous commands (`FLUSHDB`, `FLUSHALL`, `KEYS`).

### Application and CI/CD

- [ ] `SECURITY_REQUIRE_TLS=true` and `TRUSTED_PROXIES` configured accurately
- [ ] All secrets sourced from KMS / OpenBao / Kubernetes Secrets (no `.env` or static keys in Git)
- [ ] `golangci-lint`, `gosec`, `gitleaks`, `pnpm audit --audit-level=high`, and Trivy image scans green
- [ ] Automated encrypted backups verified with restore drills (see `infra/backup/backup.sh`)
- [ ] Monitoring, alerting, and audit log retention active

## Related Documentation

- [HTTP API Reference](../api/http-api.md)
- [Runtime Configuration](../configuration/runtime.md)
- [Data Model Reference](../api/data-model.md)
- [Deployment Guide](../../guides/deployment/deployment-guide.md)
- [Message Privacy and Compliance](privacy-and-compliance.md)
