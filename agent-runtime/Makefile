SYSTEM_PYTHON ?= python3
VENV ?= .venv
PYTHON ?= $(abspath $(VENV)/bin/python)
AGENT_PORT ?= 8090
RAG_PORT ?= 8091

# Disable LangSmith tracing in test/eval targets so offline/airgapped CI never
# attempts network exports. Override LANGSMITH_DISABLED=false when tracing.
export LANGSMITH_DISABLED ?= true

PYTEST ?= $(PYTHON) -m pytest -p no:langsmith

.PHONY: venv install-dev lock-check test lint typecheck contracts contracts-check agent-eval rag-eval sft-dataset online-eval verify docker-build run-agent-runtime run-rag-runtime

venv:
	@if [ ! -x "$(PYTHON)" ]; then $(SYSTEM_PYTHON) -m venv $(VENV); fi
	$(PYTHON) -m pip install --upgrade pip

install-dev:
	@if command -v uv >/dev/null 2>&1; then \
		uv sync --frozen --all-packages --all-extras; \
	else \
		$(MAKE) venv; \
		$(PYTHON) -m pip install -e "packages/shared[dev]"; \
		$(PYTHON) -m pip install -e "services/agent-runtime[dev]"; \
		$(PYTHON) -m pip install -e "services/rag-runtime[dev]"; \
		$(PYTHON) -m pip install -e "services/sandbox-runner[dev]"; \
		$(PYTHON) -m pip install -e "services/reference-mcp[dev]"; \
		$(PYTHON) -m pip install -e "packages/sdk[dev]"; \
	fi

lock-check:
	uv lock --check

test:
	cd packages/shared && $(PYTEST)
	cd services/agent-runtime && $(PYTEST)
	cd services/rag-runtime && $(PYTEST)
	cd services/sandbox-runner && $(PYTEST)
	cd services/reference-mcp && $(PYTEST)
	cd packages/sdk && $(PYTEST)

lint:
	$(PYTHON) -m ruff check packages/shared services/agent-runtime services/rag-runtime services/sandbox-runner services/reference-mcp packages/sdk scripts

typecheck:
	cd packages/shared && $(PYTHON) -m mypy .
	cd services/agent-runtime && $(PYTHON) -m mypy .
	cd services/rag-runtime && $(PYTHON) -m mypy .
	cd services/sandbox-runner && $(PYTHON) -m mypy .
	cd services/reference-mcp && $(PYTHON) -m mypy .
	cd packages/sdk && $(PYTHON) -m mypy .

contracts:
	$(PYTHON) scripts/generate_contracts.py

contracts-check:
	$(PYTHON) scripts/generate_contracts.py --check

agent-eval:
	cd services/agent-runtime && $(PYTHON) -m allcallall_agent_runtime.eval_runner --out evals/reports

sft-dataset:
	$(PYTHON) scripts/export_sft.py --out evals/sft_dataset.jsonl

online-eval:
	$(PYTHON) scripts/run_online_eval.py --baseline-db eval_runs.db

rag-eval:
	cd services/rag-runtime && $(PYTHON) -m allcallall_rag_runtime.eval_runner --out evals/reports

verify: test lint typecheck contracts-check agent-eval rag-eval sft-dataset

docker-build:
	docker build -f services/agent-runtime/Dockerfile -t allcallall-agent-runtime:local .
	docker build -f services/rag-runtime/Dockerfile -t allcallall-rag-runtime:local .
	docker build -f services/sandbox-runner/Dockerfile -t allcallall-sandbox-runner:local .

run-agent-runtime:
	cd services/agent-runtime && $(PYTHON) -m uvicorn allcallall_agent_runtime.main:app --reload --port $(AGENT_PORT)

run-rag-runtime:
	cd services/rag-runtime && $(PYTHON) -m uvicorn allcallall_rag_runtime.main:app --reload --port $(RAG_PORT)
