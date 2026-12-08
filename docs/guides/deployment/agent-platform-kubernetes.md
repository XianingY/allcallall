# Agent Platform Kubernetes Deployment

This guide corresponds to the Helm chart in `infra/helm/allcallall`. The chart deploys stateless workloads only; MySQL, Redis, and OpenBao must be supplied by managed cloud services or separately operated stateful stacks. Production clusters require Kubernetes 1.27+, a CNI supporting `NetworkPolicy`, an Ingress controller, Metrics Server, and a `gvisor` `RuntimeClass`.

## Deployment Topology

The chart deploys the API, Agent worker, Outbox worker, optional Cleanup worker, Agent Runtime, RAG Runtime, Sandbox Control Plane, shared HTTPS Sandbox Runner, Web frontend, pre-upgrade migration Job, and dynamically created short-lived OCI Sandbox Jobs. Each workload uses a dedicated `ServiceAccount`. Only the trusted Sandbox Control Plane mounts a Kubernetes API token, scoped via a namespace `Role` limited to creating/reading/deleting Jobs, reading Pod status, and creating/deleting per-Job `NetworkPolicy` objects. Untrusted Sandbox Jobs use a dedicated `ServiceAccount` with `automountServiceAccountToken: false`. All long-lived Deployments include resource requests/limits, `topologySpreadConstraints`, HPAs, and PDBs.

The Sandbox Control Plane, shared Runner, and dynamic Sandbox Jobs default to `runtimeClassName: gvisor`, run as non-root users with read-only root filesystems, disallow privilege escalation, drop all Linux capabilities, and use the `RuntimeDefault` seccomp profile. OCI Job user images must be pinned by digest; an init container injects the static supervisor into a size-capped memory-backed `emptyDir`, and the trusted Runner sidecar invokes user commands over a mode-`0600` Unix socket. The chart never creates `hostPath` or other host mounts.

## Prerequisites

Verify `RuntimeClass` and `NetworkPolicy` availability before installing:

```bash
kubectl get runtimeclass gvisor
kubectl api-resources | grep networkpolicies
kubectl -n kube-system get pods -l k8s-app=kube-dns
```

If your cloud provider uses a different gVisor `RuntimeClass` name or isolates gVisor onto a dedicated node pool, update `components.sandboxControlPlane.runtimeClassName`, `components.sandboxRunner.runtimeClassName`, and `components.sandboxJobs.runtimeClassName` together, and add matching `nodeSelector` and `tolerations`. The chart intentionally does not create a `RuntimeClass`, as runtime handlers belong to cluster infrastructure rather than application releases.

## External Dependencies and Secrets

Default values reference an `allcallall-external` Secret without creating it. Manage it via External Secrets, Secrets Store CSI, or encrypted GitOps secrets — never commit credentials into values files. The Secret must contain:

- `mysql-dsn`: Go API and worker MySQL DSN.
- `checkpoint-mysql-dsn`: Python LangGraph checkpointer `mysql://` DSN.
- `sandbox-receipt-mysql-dsn`: Sandbox Control Plane MySQL DSN for execution receipts; the production DB user should have read/write grants solely on `sandbox_execution_receipts`.
- `mcp-capability-ed25519-private-key`: Shared Ed25519 private key used by the API and Agent worker to sign short-lived tool capabilities (base64-encoded 32-byte seed or 64-byte private key).
- `sandbox-capability-ed25519-public-key`: Matching base64-encoded 32-byte Ed25519 public key injected into Sandbox Control Plane (which never holds the private key). Because the chart always deploys Sandbox workloads, this key must be present even while MCP/Sandbox feature flags are disabled during staged rollouts.
- `redis-password`: Redis password (key must exist even if empty in non-production environments).
- `openbao-token`: Credential used by the Go control plane to access OpenBao; production clusters should replace long-lived tokens with short-lived Kubernetes Auth credentials.

For ephemeral or staging clusters, generate a matching keypair and create the Secret from shell variables:

```bash
eval "$(./scripts/development/generate-agent-capability-keypair.sh)"
kubectl create namespace allcallall
kubectl -n allcallall create secret generic allcallall-external \
  --from-literal=mysql-dsn="$ALLCALLALL_MYSQL_DSN" \
  --from-literal=checkpoint-mysql-dsn="$ALLCALLALL_CHECKPOINT_MYSQL_DSN" \
  --from-literal=sandbox-receipt-mysql-dsn="$ALLCALLALL_SANDBOX_RECEIPT_MYSQL_DSN" \
  --from-literal=mcp-capability-ed25519-private-key="$MCP_CAPABILITY_ED25519_PRIVATE_KEY" \
  --from-literal=sandbox-capability-ed25519-public-key="$SANDBOX_CAPABILITY_ED25519_PUBLIC_KEY" \
  --from-literal=redis-password="$ALLCALLALL_REDIS_PASSWORD" \
  --from-literal=openbao-token="$ALLCALLALL_OPENBAO_TOKEN"
```

`generate-agent-capability-keypair.sh` generates an ephemeral Ed25519 PEM via OpenSSL, prints the matching base64 seed and public key, and immediately removes the temporary PEM. Never generate the two keys independently. When `MCP_PLATFORM_ENABLED=true`, the private key is mandatory; when `SANDBOX_EXECUTION_ENABLED=true`, the API and Agent worker also verify at startup that the configured public key derives from the private key and refuse to boot on mismatch. Helm injects `APP_ENV=production` by default so the migration Job exclusively owns schema migrations.

Every call from the API or Agent worker to the Sandbox Control Plane (`validate`, `execute`, `lookup`) signs an independent 30-second Ed25519 JWT with audience `allcallall-sandbox-control-plane` (isolated from the tool capability audience) bound to HTTP method, escaped path, request digest, and `iat`/`nbf`/`exp`/`jti`. The authorization digest includes the one-shot `secret_wrap_token` so intercepted tokens cannot swap wrapping tokens, whereas the durable idempotency receipt excludes that short-lived token. Every endpoint except `/health` returns `401` on missing, expired, cross-operation, or mismatched-digest JWTs.

OpenBao stores user MCP credentials while MySQL stores only Vault paths. The Runner receives only a single-use 60-second response-wrapping token, unwraps it inside `/run/secrets` tmpfs, and wipes it after execution. Secret values must never appear in logs, traces, or Kubernetes Events.

## NetworkPolicy

When `networkPolicy.enabled=true`, the chart enforces default-deny ingress and egress on all platform pods and opens only explicit paths:

- Ingress Controller -> Web and API.
- Web, Agent Runtime, and RAG Runtime -> API.
- API and Agent worker -> Agent Runtime, RAG Runtime, and Sandbox Control Plane.
- Agent Runtime -> RAG Runtime.
- Sandbox Control Plane -> shared HTTPS Runner, dynamic OCI Jobs, Kubernetes API, and receipt MySQL (the Runner itself holds no DB credentials and has no DB egress).
- Dynamic OCI Jobs (`sandbox-job`) have no default DNS or external MCP egress from the chart's baseline policies; egress is restricted to Control Plane ingress and explicitly configured OpenBao CIDRs plus per-Job policies. Installation-declared OCI network allowlists accept at most 32 exact hostnames (no wildcards or raw IPs). The Control Plane rejects private/special-use IP resolutions, pins up to 64 resolved public IPs into both Pod `hostAliases` and a per-Job `NetworkPolicy`, and allows TCP/443 only. Tools requiring dynamic subdomains must use a CNI with FQDN policy rather than opening `0.0.0.0/0`.
- DNS egress to the configured `kube-dns` pods for non-sandbox-job platform workloads.

External egress CIDRs must be configured explicitly under `external.*.egressCIDRs` (MySQL, Redis, OpenBao, model providers, MCP endpoints, container registries, and `external.kubernetesApiCIDRs`). The Runner does not inherit API egress. Set `external.kubernetesApiCIDRs` to the API server service CIDR matching `KUBERNETES_SERVICE_HOST`; an empty list denies egress rather than allowing all destinations.

Standard Kubernetes `NetworkPolicy` does not filter by FQDN. When managed services rotate IP addresses, layer Cilium or Calico FQDN policies while keeping the chart's default-deny rules intact — never fall back to `0.0.0.0/0`. HTTPS MCP calls still undergo TLS, redirect, DNS-rebinding, and private-IP validation inside the Sandbox.

## Installation and Verification

Copy the production example values file and fill in endpoints, Secret names, CIDRs, Ingress hostnames, and pinned image tags/digests:

```bash
cp infra/helm/allcallall/values-production.example.yaml /tmp/allcallall-values.yaml
helm lint infra/helm/allcallall
helm template allcallall infra/helm/allcallall \
  --namespace allcallall \
  -f /tmp/allcallall-values.yaml | kubeconform -strict -summary -ignore-missing-schemas
helm upgrade --install allcallall infra/helm/allcallall \
  --namespace allcallall --create-namespace \
  -f /tmp/allcallall-values.yaml \
  --atomic --timeout 15m
```

The migration Job runs as a `pre-install,pre-upgrade` hook; if migration fails, Helm aborts the rollout. Verify the deployment after installation:

```bash
kubectl -n allcallall get deploy,job,hpa,pdb,networkpolicy
kubectl -n allcallall get pods -l app.kubernetes.io/component=sandbox-runner \
  -o jsonpath='{range .items[*]}{.metadata.name}{" runtime="}{.spec.runtimeClassName}{"\n"}{end}'
kubectl -n allcallall auth can-i create jobs.batch \
  --as=system:serviceaccount:allcallall:allcallall-allcallall-sandbox-control-plane
kubectl -n allcallall auth can-i create pods \
  --as=system:serviceaccount:allcallall:allcallall-allcallall-sandbox-control-plane
kubectl -n allcallall port-forward svc/allcallall-allcallall-api 8080:8080
curl --fail http://127.0.0.1:8080/api/v1/health
curl --fail http://127.0.0.1:8080/api/v1/metrics
```

## Staged Feature-Flag Rollout

Start the initial upgrade with the new platform flags disabled:

```yaml
features:
  mcpPlatformEnabled: false
  sandboxExecutionEnabled: false
  langgraphMysqlCheckpointEnabled: false
  legacyGoRuntimeEnabled: true
```

After additive migrations succeed, enable capabilities sequentially: MySQL checkpoint shadow mode -> Sandbox read-only tools -> write-tool approvals -> full MCP publication. Before advancing each phase, monitor checkpoint conflict/recovery rates, Sandbox cold-start and execution latency, approval queue depth, timeouts, quota rejections, tenant rejections, and secret unwrap failures. Keep `legacyGoRuntimeEnabled` for one release cycle as an emergency fallback for legacy non-MCP runs.

During an emergency rollback, disable `SANDBOX_EXECUTION_ENABLED` and `MCP_PLATFORM_ENABLED` first to halt new tool execution while preserving MySQL checkpoint tables (never execute destructive down migrations in production). Re-enable flags step by step once root cause is resolved.

### Runtime Authority Boundaries and Approval Recovery

Go/MySQL is authoritative for business entities, permissions, approval decisions, audits, and tool side effects; Python/LangGraph is authoritative for graph node progress and checkpoint payloads. Both layers communicate exclusively via versioned requests carrying `execution_id`, run scope, and `expected_checkpoint_version`, using fixed thread IDs `agent:{run_id}` or `workflow:{run_id}`.

Before calling Python for the first time, Go persists a normalized immutable runtime request (stripped of short-lived capabilities). If a crash happens after Python commits a checkpoint but before Go records the response, the worker retries with the exact immutable request and `execution_id`. Python returns the committed outcome for identical executions and returns `409` on payload drift, scope mismatch, or checkpoint version conflict; Go always fails closed on `409`.

Approval recovery follows a fixed four-step protocol:

1. Python uses a genuine LangGraph `interrupt()` to checkpoint deterministic approval requests, tool-call IDs, arguments, and digests, returning `requires_action`.
2. Go persists checkpoint metadata, approval records, and pinned MCP installation/revision/tool IDs. The approval HTTP endpoint only records the decision transactionally and enqueues an outbox event once the approval set is complete; tools never execute inside HTTP handlers.
3. The Agent worker consumes the outbox event and calls Python resume with the full decision set; Python validates scope, approval identity, and expected version before advancing via `Command(resume=...)`.
4. Go executes approved tools only after checkpoint CAS succeeds. Rejected calls do not execute; local business writes and tool-call completion commit in the same MySQL transaction. MCP calls must match the pinned revision recorded at approval time or fail closed.

`runtime_owner` is immutable once created: `legacy_go` runs stay on the legacy engine, and `python_langgraph` runs stay bound to Python across retries and recovery (never silently downgraded if Python is temporarily unavailable).

### Sandbox Receipts and Crash Recovery

The Sandbox Control Plane writes a durable receipt keyed by `execution_id` before invoking the Runner. The request digest binds organization, user, run, installation revision, tool, and arguments while excluding the one-shot `secret_wrap_token`. Only one caller per `(execution_id, digest)` may enter the Runner; digest drift returns a conflict. On the OCI path, once the Job is created and the supervisor socket is ready, the Control Plane persists `job_id` into the running receipt before forwarding the request with the wrapping token directly to the Pod IP in memory — the token never enters Job specs, environment variables, or Kubernetes Events. Terminal Runner outcomes are committed to the receipt before returning to Go. Go reconciles receipts via CAS from active to terminal states and commits the first terminal transition alongside the `mcp.execution.terminal` outbox event in one transaction.

If the parent run still holds a worker lease, the terminal handler defers resumption until lease expiry. A dedicated recovery sweep also scans expired running runs and emits idempotent outbox events keyed by the previous lease token. Both the API embedded worker and standalone Agent workers must run with identical MCP, Sandbox, OpenBao, and capability configurations.

External third-party MCP side effects cannot participate in an atomic MySQL transaction. If a Runner triggers an external side effect and the Control Plane crashes before committing the terminal receipt, the expired receipt transitions to `outcome_unknown`, which Go surfaces as a timeout with alerting and **never** auto-replays. Upgrading that window to exactly-once requires durable `execution_id` idempotency in the downstream MCP; by default, the platform guarantees no automatic duplicate side effects.

Before upgrading, drain or cancel any legacy paused runs created by pre-interrupt simulated approvals, as they lack real LangGraph interrupts and cannot be resumed by the new endpoint. During rollbacks, revert Go and Python images as a matched pair while preserving additive schema, checkpoint, and receipt tables. CI's `up -> down -> up` test verifies reversibility in isolated test databases and must not be run destructively in production.

### Checkpoint Consistency Boundaries

The MySQL checkpointer buffers new checkpoints and pending writes produced by a single `graph.invoke` in bounded memory and commits them inside a single MySQL transaction once invocation succeeds. Concurrent readers never observe partial writes; any version conflict or insert failure rolls back the namespace version and all buffered payloads together. Each invocation is capped at 256 checkpoints, 4,096 writes, and 16 MiB serialized payload (`checkpoint_transaction_too_large` above limit).

Atomicity is scoped to the execution boundary rather than per individual LangGraph node. If a pod exits mid-invocation, the invocation replays from the last committed execution while the Go Tool Gateway enforces deterministic `(run_id, call_id)` deduplication against duplicate side effects.

## Quotas, Retention, and Observability

Default platform limits match product policy: 5 personal installations, 20 published organization installations, concurrency 2 per user and 10 per organization, 30s per execution, 0.5 CPU, 512 MiB memory, and 256 KiB output. Checkpoints and tool payloads are retained for 30 days; organization audit logs are retained for 180 days. Deleting a user or installation revokes OpenBao secrets before purging execution payloads and checkpoints.

The API (`/api/v1/metrics`), Agent Runtime (`/metrics`), and RAG Runtime (`/metrics`) expose Prometheus metrics with scrape annotations and corresponding `NetworkPolicy` allowances. When `observability.otlpEndpoint` is configured, Go API and worker deployments export traces under distinct `OTEL_SERVICE_NAME` values; ensure `observability.otlpEgressCIDRs` permits traffic to the OpenTelemetry Collector. Alerts should cover checkpoint conflict rates, resume failures, MCP p95 latency, Sandbox cold-start p95 latency, approval backlog, Sandbox failures/timeouts, quota rejections, cross-tenant rejections, and secret unwrap failures.
