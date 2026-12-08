# Eval Methodology

The eval suite is deterministic and fixture-based.

It measures:

- task success
- tool intent match
- approval safety
- citation grounding
- retrieval refinement
- dynamic route match
- knowledge-graph expansion
- rerank ordering
- context sufficiency
- max-iteration compliance
- unsupported-claim guarding

These numbers are regression evidence for the runtime behavior and safety boundary. They are not open-domain LLM quality claims.

## Recommended Commands

From the repository root:

```bash
make python-agent-eval
make python-rag-eval
```

Or from `agent-runtime/`:

```bash
make agent-eval
make rag-eval
```

## Current Deterministic Evidence

- Agent runtime: 9/9 fixtures pass across meeting brief, risk review, follow-up planning, context QA, approval safety, memory upsert proposals, and unsupported-claim guarding.
- RAG runtime: 3/3 fixtures pass with 100% route match and graph expansion success on graph-required cases.

IR-metric regression anchors (`engineering_harness.py`, 120-case fixture in `tests/test_engineering_harness.py`; metrics mirrored from the Go evaluator so both stacks report comparable numbers — see [Engineering Harness](engineering-harness.md)):

- `HitRate@5 = 0.9667`
- `MRR = 0.9083`
