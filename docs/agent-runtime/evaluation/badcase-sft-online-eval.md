# Badcase, SFT, and Online Evaluation Loop

This document describes the feedback loop inside `agent-runtime/` that captures online failure cases, exports labeled SFT datasets for external model tuning, and compares candidate model versions against stored evaluation baselines.

## Loop Overview

```text
[Online run_workflow]
      |  (opt-in: PY_AGENT_ENABLE_BADCASE_CAPTURE=true)
      v
[Part 1] Badcase Classification: classify_badcase derives deterministic failure
         categories from existing runtime signals and persists them in BadcaseStore.
         Human reviewers supply label_corrected_response -> sft_eligible=True.
      |
      v
[Part 2] SFT Dataset Export: build_sft_dataset converts eligible labeled records
         into chat-messages format and export_sft_dataset writes JSONL for external
         fine-tuning -> produces a new ModelVersion.
      |
      v
[Part 3] Online Evaluation: run_online_eval evaluates candidate vs. baseline across
         golden fixtures (evals/cases.json) and sampled cases using 15-dimension
         eval_runner assertions + IR metrics.
```

## Part 1 — Badcase Classification

- `badcase.py`: `classify_badcase(request, response)` classifies failures in priority order `APPROVAL_BYPASS > REVIEW_REJECT > RETRIEVAL_MISS > TIMEOUT > RUNTIME_ERROR`; `BadcaseStore` reuses the single-connection SQLite storage pattern used by checkpoints.
- Signals come strictly from existing response/trace fields (`OutputDecision.final_verdict`, `status`/`stop_reason`/grounding, write-tool `approval_required`) with zero extra telemetry coupling.
- Categories: `RETRIEVAL_MISS`, `HALLUCINATION`, `ROUTE_ERROR`, `APPROVAL_BYPASS`, `TIMEOUT`, `REVIEW_REJECT`, `USER_DECLINE`, `UNSUPPORTED_MISHANDLE`, `RUNTIME_ERROR`.
- Wiring: opt-in in `harness.py` via `enable_badcase_capture` and `badcase_sqlite_path` in `config.py`.

## Part 2 — SFT Dataset Export

- `sft_dataset.py`: `build_sft_sample` builds samples only from labeled, `sft_eligible` records with a `label_corrected_response`.
- Safety invariants enforced during export:
  - `APPROVAL_BYPASS`: corrected write-tool proposals must retain `approval_required=True` or the sample is dropped.
  - `UNSUPPORTED_MISHANDLE`: corrected output must have empty `proposed_tool_calls` or the sample is dropped.
  - All other categories assemble the assistant turn from the corrected summary and grounded citations.
- `export_sft_dataset(records, out_path)` writes JSONL (`SFTSample` per line) for consumption by external fine-tuning pipelines.

## Part 3 — Online Evaluation

- `online_eval.py`: reuses `eval_runner` 15-dimension assertions and `engineering_harness` IR metrics (`hit_rate_at_5`, `mrr`, `ndcg_at_5`), mirroring Go's `rag_eval.go`.
- `compare_eval_runs(baseline, candidate, target_categories)` computes per-metric deltas; `improved` requires no regression on targeted badcase categories and no regression on overall pass rate.
- `EvalRunStore` (SQLite) persists evaluation history and looks up the latest baseline per model version via `latest_for_version`.

## CLI Commands

From `agent-runtime/`:

```bash
# 1. Export labeled badcases to an SFT JSONL dataset
make sft-dataset

# 2. Run online evaluation comparing a candidate version against the stored baseline
make online-eval
```

All Python changes must satisfy `ruff`, `mypy --strict`, `uv lock --check`, and `make contracts-check`.
