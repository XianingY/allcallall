# Agent Execution and Approval Flow

This document describes the end-to-end execution, checkpointing, and human-in-the-loop approval architecture for AllCallAll's Agent Platform. It distinguishes clearly between what is verified in local/CI test stacks and what requires production cluster infrastructure (such as Kubernetes `gvisor` RuntimeClass, external OpenBao, managed MySQL/Redis, and production LLM providers).

## Architecture Overview

AllCallAll uses **Go/MySQL** as the source of truth for business state, permissions, approvals, and audit records, **Python/LangGraph** (in the in-repo `agent-runtime/` workspace) as the source of truth for graph execution and checkpoints, and the **Go Tool Gateway** as the sole execution boundary for external tools. Read-only tools execute automatically, while write tools pause for human approval and resume atomically from a versioned checkpoint.

```mermaid
flowchart LR
    Web["Web Agent Lab"] --> API["Go Gin API"]
    API --> Outbox["event_outbox / worker"]
    Outbox --> Py["Python FastAPI + LangGraph"]
    Py --> CP[("MySQL LangGraph checkpoint")]
    Py --> Gateway["Go Tool Gateway"]
    Gateway --> Control["Sandbox Control Plane"]
    Control --> Runner["Sandbox Runner"]
    Runner --> MCP["HTTPS MCP Endpoint"]
    Gateway --> Audit[("MySQL approvals, executions, audit")]
    API --> RAG["Python RAG Runtime"]
    RAG --> ES[("Elasticsearch IK")]
    API --> Bao["OpenBao / Vault"]
    Bao --> Runner
```

### Core Service Responsibilities

| Service | Default Port | Responsibility |
| --- | ---: | --- |
| Web (`web/`) | `5173` (dev) / `80`/`443` | MCP installation management, tool catalog, Agent Lab, approvals, and trace viewer |
| Go API (`backend/`) | `8080` | Authentication, organization RBAC, business state, approvals, audit logs, tool gateway, outbox |
| Agent Runtime (`agent-runtime/services/agent-runtime`) | `8090` | LangGraph graph execution, provider adapters, checkpoint reads/writes, interrupt/resume |
| RAG Runtime (`agent-runtime/services/rag-runtime`) | `8091` | Bounded retrieval, source filtering, citation grounding, RAG metrics |
| Sandbox Control Plane | `8092` | Installation validation, capability verification, Runner dispatch, durable execution receipts |
| Sandbox Runner | `8093` | TLS/SSRF enforcement, one-shot secret unwrapping, isolated MCP tool execution |
| Elasticsearch | `9200` | IK analyzer and `allcallall_context_chunks` search read model |

### Authority Boundaries (Go vs. Python)

| Domain / Action | Authority | Permitted Role of Counterpart | Prohibited Behavior |
| --- | --- | --- | --- |
| Users, organizations, conversations, approvals, audit logs | Go / MySQL | Python receives read-only request context | Python must never mutate business tables or bypass approvals |
| Agent graph node progress, interrupts, checkpoint writes | Python / MySQL saver | Go coordinates using `execution_id` and `expected_checkpoint_version` | Go must never overwrite Python graph state |
| MCP installation, revision, and tool risk classification | Go / MySQL | Runner receives capability pinned to a specific revision | Python must never install or discover MCP servers directly |
| Tool execution and external side effects | Go Gateway + Sandbox Runner | Python emits structured tool-call proposals | Python must never talk directly to Vault, Sandbox, or user MCP servers |
| RAG indexed source data | Go / MySQL | Python RAG performs bounded retrieval and grounding | RAG must never fall back to unauthorized knowledge sources |

Every run carries a deterministic `(run_id, execution_id, call_id)` identity and every checkpoint carries `(checkpoint_id, checkpoint_version)`. Retrying the same `execution_id` returns the committed result; version mismatches return `409 checkpoint_version_conflict`, and revision drift fails closed.

## Execution Sequence

```mermaid
sequenceDiagram
    participant U as User / Web
    participant G as Go API + Worker
    participant P as Python LangGraph
    participant DB as MySQL Checkpoint
    participant S as Sandbox / Runner
    participant M as HTTPS MCP
    participant A as Go Approval / Audit

    U->>G: Create ReAct run
    G->>G: Transactionally persist agent_run + outbox
    G->>P: run(execution_id, expected_checkpoint_version)
    P->>DB: Commit checkpoint + writes atomically
    P->>G: Propose read tool (pinned revision)
    G->>S: Capability-bound execute
    S->>M: TLS + one-shot unwrapped secret
    M-->>S: Untrusted tool data
    S-->>G: Execution receipt
    G-->>P: Tool output tagged untrusted
    P-->>U: Read run ready + trace

    U->>G: Create run requiring write tool
    P->>DB: Persist interrupt + approval identity
    P-->>G: requires_action (checkpoint vN)
    G->>A: Persist approval, revision, tool, checkpoint, audit
    U->>G: Admin approves (idempotent on repeat)
    G->>P: resume(expected vN, decisions)
    P->>DB: Atomically advance to vN+1
    P->>G: Approved tool call
    G->>S: execute(execution_id, call_id)
    S->>M: Write call with idempotency_key
    M-->>S: Single external side effect
    G->>A: Record execution succeeded + audit
    G-->>U: Resumed ready + result
```

### Read-Only vs. Write Tool Runs

- **Read-only tools**: Execute without pausing for approval. Returned payloads are tagged as untrusted MCP data (`mcp_untrusted`) in traces and agent context so external outputs can act as evidence/citations without overriding system policies, tool risk levels, or approval decisions.
- **Write tools**: LangGraph raises a real `interrupt()` inside the tool node and persists the approval request in MySQL. Go exposes the pinned MCP installation, revision, checkpoint version, and approval rationale. Once approved, the worker resumes the exact checkpoint version (`Command(resume=...)`) and executes the tool with an idempotent `execution_id` so restarts or retries never duplicate external side effects.

## Core Data Model Relationships

```text
organizations
  -> conversations
      -> agent_runs
          -> agent_steps
          -> agent_tool_calls
          -> tool_approvals
          -> event_outbox

mcp_installations
  -> mcp_installation_revisions
      -> mcp_tools
          -> mcp_executions

agent_runs
  -> langgraph_checkpoints(thread_id, checkpoint_ns, checkpoint_id)
      -> langgraph_checkpoint_writes(task_id, task_path, write_index)

rag_sources -> rag_source_versions -> rag_chunks -> Elasticsearch read model
```

Business tables store workflow state and audit trails; checkpoint tables store only the typed JSON/blob payloads required for Python graph recovery; `mcp_executions` records the capability-bound installation revision, tool ID, run/call identity, and execution receipt, never raw secret values.

## Security Boundaries

- **Transport & SSRF protection**: Sandbox validation rejects literal IP endpoints, wildcards, HTTP redirects, non-allowlisted private/link-local addresses, and TLS certificate mismatches.
- **Short-lived Ed25519 capabilities**: Go signs short-lived capabilities binding organization, user, conversation, run, pinned revision, permitted tools, audience, and expiration. The Runner re-validates capability claims and revision binding on every execution.
- **One-shot secret unwrapping**: OpenBao issues single-use response-wrapping tokens; the Runner unwraps credentials in tmpfs (`/run/secrets`) and wipes them after execution. Raw secrets never enter logs, traces, checkpoints, or MySQL.
- **Untrusted tool output isolation**: MCP tool responses are strictly treated as untrusted data and can never mutate system prompts, risk tiers, or approval state.
- **Production workload isolation**: Production Kubernetes deployments enforce default-deny `NetworkPolicy`, non-root execution, read-only root filesystems, dropped Linux capabilities, `RuntimeDefault` seccomp, and `gvisor` RuntimeClass (see [Kubernetes Deployment Guide](../guides/deployment/agent-platform-kubernetes.md)).

## Failure Mode Matrix

| Fault Condition | Expected Behavior | Observable Evidence |
| --- | --- | --- |
| Agent Runtime pod/container restart | Resumes from MySQL checkpoint without duplicating write side effects | Preserved `checkpoint_id`/`checkpoint_version`, single execution receipt |
| Duplicate run submission | Returns existing run without creating duplicate outbox rows | Unique constraint on `(organization, user, conversation, dedupe_key)` |
| Duplicate approval submission | Returns existing decision without triggering a second resume | Approval audit and execution count remain unchanged |
| Duplicate tool execution | Returns committed receipt without re-invoking MCP | `execution_id` durable receipt + downstream idempotency key |
| Stale checkpoint version | Returns `409 checkpoint_version_conflict`; committed state unchanged | Agent checkpoint conflict metric counter |
| Installation revision drift | Capability/tool binding check fails closed | Go audit log records revision mismatch |
| Cross-tenant or expired capability | Rejected with `403`/`401` before reaching Runner or MCP | Go gateway audit log + Runner rejection counter |
| Private-network SSRF or redirect | Rejected during MCP installation validation | Control Plane validation error |
| Execution timeout or oversized output | Runner records `failed`/`timed_out`; business state not marked succeeded | Runner metrics and `mcp_executions` status |

## Verification and Evaluation Commands

Run the deterministic Go and Python evaluation harnesses from the repository root:

```bash
make agent-eval             # Deterministic Go Agent eval harness (rules provider)
make rag-eval               # Deterministic RAG retrieval eval harness
make rerank-eval            # RAG rerank eval with baseline comparison
make workflow-eval          # Deterministic multi-agent workflow eval harness
make task-eval              # End-to-end black-box task eval harness
make python-agent-eval      # Python LangGraph Agent Runtime eval fixtures
make python-rag-eval        # Python RAG Runtime eval fixtures
make agent-performance-suite # Agent load/latency suite
```

Deterministic `rules` fixture evaluations verify control-flow invariants, grounding, and schema compliance; they do not measure open-domain LLM quality. Production model providers must be configured explicitly via OpenAI-compatible settings and fail closed in strict mode.

## Scope and Production Boundaries

- **Verified in automated CI and local test suites**: Go/Python/MySQL checkpoint idempotency contract, MCP validation and SSRF/TLS controls, OpenBao wrapping semantics, Sandbox receipts, approval resume flow, grounding checks, and Web/Mobile client suites.
- **Production infrastructure prerequisites**: External OpenBao with Kubernetes Auth, Kubernetes CNI supporting `NetworkPolicy` (plus FQDN policy where dynamic egress is needed), `gvisor` RuntimeClass, multi-replica HPA/PDB sizing, real LLM provider credentials, and managed MySQL/Redis/Kafka clusters.
