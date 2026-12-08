# Message Privacy and Compliance

This document explains AllCallAll's message privacy architecture and configuration. It follows a **transit-not-archive** model aligned with data minimization, recall, and right-to-erasure obligations (including PIPL).

Scope boundary: general host, network, and authentication security is covered in [Security Guide](deployment-security.md); this document covers **the lifecycle and compliance controls of message content itself**.

## Design Principles

1. **Transit hub, not permanent archive.** Message bodies exist on the server only for delivery and bounded retention, then are physically purged.
2. **Fail closed.** If message encryption is enabled without a valid master key, the process refuses to start rather than silently falling back to plaintext storage.
3. **Preserve timeline skeletons, destroy content.** TTL expiration, recall, and erasure clear message bodies, metadata, ciphertext envelopes, attachments, and search index copies while keeping structural skeletons (ID, timestamp, sender) intact so conversation timelines and read cursors stay consistent.
4. **Single-point policy assembly.** The API server and all worker binaries call `runtime.ApplyPrivacyPolicies` (`backend/internal/runtime/privacy.go`) so API and worker processes can never diverge in encryption or retention policy.
5. **Opt-in by default (except search minimization).** Search index minimization is enabled by default; all other privacy controls are explicitly configured via environment variables.

## Controls Overview

### 1. Retention TTL (P0)

| Aspect | Detail |
| --- | --- |
| Implementation | `backend/internal/collaboration/message_retention.go` |
| Migration | `000009_message_retention` |
| Text messages | Body physically purged after 72 hours (default) |
| Media messages | Body and attachment objects physically purged after 120 hours (default) |
| Exemptions | System and call-event messages are preserved by default |
| Execution | Background worker purges in bounded batches (`MESSAGE_RETENTION_CLEANUP_BATCH_LIMIT`) every `MESSAGE_RETENTION_CLEANUP_INTERVAL_MIN` minutes |

```bash
MESSAGE_RETENTION_ENABLED=true
MESSAGE_RETENTION_TEXT_TTL_HOURS=72
MESSAGE_RETENTION_MEDIA_TTL_HOURS=120
MESSAGE_RETENTION_PURGE_SYSTEM=false
MESSAGE_RETENTION_CLEANUP_INTERVAL_MIN=30
MESSAGE_RETENTION_CLEANUP_BATCH_LIMIT=500
```

### 2. Application-Layer Envelope Encryption (P0)

| Aspect | Detail |
| --- | --- |
| Implementation | `backend/internal/messagecrypto` |
| Migration | `000010_message_encryption` |
| Algorithm | Per-message random AES-256-GCM DEK wrapped by the configured master key and stored alongside ciphertext |

The master key must be a base64-encoded 32-byte key. **Enabling encryption without a valid master key causes config loading to fail and aborts process startup** so misconfiguration can never write plaintext to the database.

```bash
MESSAGE_ENCRYPTION_ENABLED=true
MESSAGE_ENCRYPTION_MASTER_KEY=<base64-encoded-32-byte-key>
MESSAGE_ENCRYPTION_KEY_ID=k1
```

During key rotation, retain decryption support for the previous `KeyID` until older messages naturally expire past their retention TTL.

### 3. Message Recall (P0)

| Aspect | Detail |
| --- | --- |
| Implementation | `backend/internal/collaboration/message_recall.go` |
| Migration | `000011_message_recall` |
| Endpoint | `POST /api/v1/conversations/:id/messages/:messageId/recall` |

Recall destroys **five surfaces**: message body, metadata, ciphertext envelope, attachment objects, and search index copies, keeping only the skeleton with `recalled_at` and `recalled_by`. The endpoint is idempotent.

Organization admins can force-recall past the standard time window when `MESSAGE_RECALL_ALLOW_ADMIN_OVERRIDE=true`; every override records an audit event.

```bash
MESSAGE_RECALL_ENABLED=true
MESSAGE_RECALL_WINDOW_MINUTES=2
MESSAGE_RECALL_ALLOW_ADMIN_OVERRIDE=true
```

### 4. Search Index Minimization (P1)

Aligned with the data-minimization principle (PIPL Art. 6): because the search cluster (Elasticsearch) often sits outside the primary database trust boundary, it should not hold full message bodies.

`BuildMessageSearchDocument` indexes only a **rune-truncated snippet** plus `body_length` rather than the full message body.

```bash
SEARCH_INDEX_ENABLED=true              # Privacy-first default
SEARCH_INDEX_BODY_SNIPPET_MAX_RUNES=64
```

> Policy normalization (`Normalized()`) clamps minimum snippet length without ever flipping an explicit `Enabled=false` back to `true`.

### 5. Right to Erasure / One-Click Purge (P1)

Aligned with PIPL Art. 47. Implemented in `backend/internal/collaboration/message_erasure.go` (migration `000012_message_erasure`).

| Endpoint | Authorization |
| --- | --- |
| `POST /api/v1/organizations/:id/users/:userId/messages/erase` | Self-service for own messages; `owner`/`admin` for any organization member |
| `POST /api/v1/organizations/:id/messages/erase` | `owner`/`admin` only |

Erasure destroys bodies, attachments, and search copies, stamps `erased_at`/`erased_by`, executes in bounded batches, and is idempotent (`erased_at IS NULL` guard). Unauthorized callers receive `403`.

### 6. Content Moderation Hook (P1)

`ModerationService` is a pluggable interface with a built-in case-insensitive `KeywordModerationService`. Moderation runs **asynchronously and non-blockingly** (5-second timeout) after `PublishMessageCreatedFromOutbox`; moderation failures log warnings without blocking message delivery.

Matches emit a `message.moderated` audit event and broadcast `message.moderation_flagged`.

```bash
CONTENT_MODERATION_ENABLED=true
CONTENT_MODERATION_KEYWORDS=keyword1,keyword2
```

To integrate an external moderation provider, implement `ModerationService` and wire it in `runtime.ContentModerationFromConfig`.

### 7. Mandatory Transport TLS (P2)

The `RequireTLS` middleware guards the `/api/v1` route group. Direct TLS connections or requests carrying `X-Forwarded-Proto: https` **from a trusted proxy** (`TRUSTED_PROXIES`) are allowed; plaintext traffic receives `403 HTTPS_REQUIRED`. Health, readiness, status, and metrics endpoints stay outside this middleware so kubelet probes over Pod IPs continue working.

```bash
SECURITY_REQUIRE_TLS=true
TRUSTED_PROXIES=10.0.0.0/8
```

### 8. Audit Log Retention (P2)

Organization audit log retention is controlled by `AUDIT_LOG_RETENTION_DAYS` (default `180` days, meeting common 6-month minimum regulatory baselines). `StartAuditRetentionWorker` periodically purges expired records in batches via `PurgeExpiredAuditEvents`.

```bash
AUDIT_LOG_RETENTION_DAYS=180
```

### 9. Identity Verification Gate (P2)

Migration `000013_identity_binding` adds `real_name` and `identity_verified` to `users` and `require_identity_verification` to `organization_policies`.

When enabled for an organization, unverified users are rejected during `AcceptOrganizationInvite` with `ErrIdentityVerificationRequired`. External identity-proofing providers integrate outside the core repository.

### 10. Realtime Event Retention (`chat_events`)

The `chat_events` table backs WebSocket reconnect replay (one row per recipient per event). Once past the replay window, rows are purged in bounded batches by `StartRealtimeEventRetentionWorker` (`PurgeExpiredRealtimeEvents`) to prevent unbounded table growth.

```bash
CHAT_EVENT_RETENTION_DAYS=7                  # Replay window in days (<=0 disables cleanup)
CHAT_EVENT_RETENTION_CLEANUP_INTERVAL_MIN=60 # Cleanup interval in minutes
CHAT_EVENT_RETENTION_CLEANUP_BATCH_LIMIT=500 # Batch delete cap to avoid long table locks
```

Lowering the retention window does not disconnect active WebSocket clients; reconnecting clients with a `since_id` older than the window fall back to standard conversation-list and message pagination.

## Operations Checklist

- [ ] `SECURITY_REQUIRE_TLS=true` and `TRUSTED_PROXIES` configured accurately in production
- [ ] `MESSAGE_ENCRYPTION_MASTER_KEY` injected from KMS/Secret Manager (never in images, compose files, or Git)
- [ ] Retention TTLs reviewed with product and legal stakeholders
- [ ] Cleanup worker running (`cmd/cleanup-worker` or `EMBEDDED_WORKERS=1`)
- [ ] `AUDIT_LOG_RETENTION_DAYS` meets applicable statutory minimums
- [ ] `CHAT_EVENT_RETENTION_DAYS` aligned with the intended reconnect replay window
- [ ] `SEARCH_INDEX_BODY_SNIPPET_MAX_RUNES` minimized when Elasticsearch sits outside the core DB boundary

## Schema Migration Notes

Schema changes follow a dual-track contract: production runs numbered SQL migrations under `backend/migrations/0000xx_*.sql` (`golang-migrate`), while test environments bootstrap from `models.AllModels()`. Whenever adding or altering tables/columns:

1. Update the GORM model struct in `backend/internal/models/`.
2. Add paired `*.up.sql` and `*.down.sql` migrations in `backend/migrations/`.
3. Bump `currentSchemaVersion` in `backend/internal/runtime/migrations.go` (currently `21`).
4. Update the version and schema assertions in `backend/internal/runtime/migrations_test.go`.

## Related Documentation

- [Security Guide](deployment-security.md) — general infrastructure and transport security
- [Runtime Configuration](../configuration/runtime.md) — full configuration reference
- [Privacy and Account Deletion Support](../../guides/operations/privacy-and-account-deletion.md) — app-store compliance and support runbook
