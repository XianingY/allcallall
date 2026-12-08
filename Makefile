# AllCallAll Project Makefile
# Common commands for development

PYTHON ?= python3
# CI checks the runtime out inside this repository; developers use a sibling.
AGENT_RUNTIME_DIR ?= $(firstword $(wildcard allcallall-agent-runtime ../allcallall-agent-runtime))
AGENT_RUNTIME_ABS_DIR = $(abspath $(AGENT_RUNTIME_DIR))
RUNTIME_VENV_PYTHON = $(if $(wildcard $(AGENT_RUNTIME_DIR)/.venv/bin/python),$(AGENT_RUNTIME_ABS_DIR)/.venv/bin/python,$(PYTHON))
# The runtime repo's `make install-dev` maintains a single root .venv and
# installs every service into it. Per-service venvs are legacy artifacts that
# can shadow the root venv with stale dependencies, so prefer the root venv.
AGENT_RUNTIME_PYTHON ?= $(RUNTIME_VENV_PYTHON)
RAG_RUNTIME_PYTHON ?= $(RUNTIME_VENV_PYTHON)

.PHONY: help setup install-hooks build-android build-android-release build-ios clean clean-android test test-backend run-backend run-api run-agent-runtime run-rag-runtime run-user-service run-agent-worker run-outbox-worker run-data-worker run-search-worker run-cleanup-worker beta-seed dev-android dev-ios fmt lint verify verify-full bench bench-save bench-compare dashboard-bench agent-runtime-test python-agent-eval python-rag-eval agent-eval rag-eval rerank-eval workflow-eval task-eval mcp-tool-server realtime-replay-bench chat-ws-replay-bench web-contract-check web-performance-check agent-performance-suite helm-check release-check release-stamp

# Default target
help:
	@echo "AllCallAll Development Commands"
	@echo "================================"
	@echo ""
	@echo "Setup:"
	@echo "  make setup            - Install project dependencies"
	@echo ""
	@echo "Build:"
	@echo "  make build-android    - Build Android debug APK"
	@echo "  make build-ios        - Build iOS (requires macOS)"
	@echo ""
	@echo "Backend:"
	@echo "  make run-backend      - Start backend server"
	@echo "  make run-api          - Start API server (EMBEDDED_WORKERS configurable)"
	@echo "  make run-agent-runtime - Start Python LangGraph Agent Runtime"
	@echo "  make run-rag-runtime - Start Python RAG Runtime"
	@echo "  make run-user-service - Start standalone gRPC User Service"
	@echo "  make run-agent-worker - Start standalone Agent worker"
	@echo "  make run-outbox-worker - Start standalone Outbox worker"
	@echo "  make run-data-worker  - Start standalone Kafka settlement Data worker"
	@echo "  make run-search-worker - Start standalone Elasticsearch indexing worker"
	@echo "  make run-cleanup-worker - Start standalone Cleanup worker"
	@echo "  make beta-seed        - Seed a small-team Beta demo workspace"
	@echo "  make dashboard-bench  - Run enterprise dashboard and message-list benchmarks"
	@echo "  make agent-eval       - Run deterministic Agent eval harness"
	@echo "  make agent-runtime-test - Run Python Agent Runtime tests and checks"
	@echo "  make python-agent-eval - Run Python LangGraph task eval fixtures"
	@echo "  make python-rag-eval  - Run Python RAG Runtime eval fixtures"
	@echo "  make rag-eval         - Run deterministic RAG retrieval eval harness"
	@echo "  make rerank-eval      - Run RAG rerank eval with baseline comparison"
	@echo "  make workflow-eval    - Run deterministic Workflow multi-agent eval harness"
	@echo "  make task-eval        - Run deterministic black-box task eval harness"
	@echo "  make mcp-tool-server  - Start MCP-compatible read-only tool server"
	@echo "  make realtime-replay-bench - Run local realtime replay benchmark"
	@echo "  make chat-ws-replay-bench - Run authenticated chat WebSocket replay benchmark"
	@echo "  make web-contract-check - Verify OpenAPI and generated Web types are synchronized"
	@echo "  make web-performance-check - Build Web and enforce bundle budgets"
	@echo "  make helm-check        - Lint and render the Kubernetes Helm chart"
	@echo "  make agent-performance-suite - Run end-to-end agent benchmark suite"
	@echo "  make bench             - Run hot-path Go micro-benchmarks (evidence, not a gate)"
	@echo "  make bench-save NAME=x - Save 5-run benchmark evidence to $(BENCH_DIR)"
	@echo "  make bench-compare OLD=x NEW=y - Compare two saved evidence files with benchstat"
	@echo "  make release-check     - Full release gate: verify-full + contract + Helm + manifest consistency"
	@echo "  make release-stamp     - Stamp HEAD SHA into release/manifest.yaml before tagging"
	@echo ""
	@echo "Clean:"
	@echo "  make clean            - Clean all build artifacts"
	@echo "  make clean-android    - Clean Android build only"
	@echo ""

# ===========================
# Setup Commands
# ===========================

setup:
	@echo "Installing workspace dependencies via pnpm..."
	pnpm install --frozen-lockfile
	cd backend && go mod download
	@echo "Setup complete!"

install-hooks:
	@echo "Configuring git core.hooksPath -> scripts/git-hooks..."
	git config core.hooksPath scripts/git-hooks
	chmod +x scripts/git-hooks/pre-commit
	@echo "Done. Staged changes are now scanned for secrets before each commit."
	@echo "Install gitleaks (brew install gitleaks) for full rule coverage."

# ===========================
# Build Commands
# ===========================

build-android:
	@echo "Building Android debug APK..."
	cd mobile && bash scripts/run-android-gradle-with-env.sh :app:assembleDebug
	@echo "APK built at: mobile/android/app/build/outputs/apk/debug/"

build-android-release:
	@echo "Building Android release APK..."
	cd mobile && bash scripts/run-android-gradle-with-env.sh :app:assembleRelease
	@echo "APK built at: mobile/android/app/build/outputs/apk/release/"

build-ios:
	@echo "Building iOS..."
	cd mobile/ios && xcodebuild -workspace AllCallAll.xcworkspace -scheme AllCallAll -configuration Debug

# ===========================
# Backend Commands
# ===========================

run-backend:
	@echo "Starting backend server..."
	cd backend && go run cmd/server/main.go

run-api:
	@echo "Starting API server..."
	cd backend && EMBEDDED_WORKERS=$${EMBEDDED_WORKERS:-1} go run ./cmd/server

run-agent-runtime:
	@echo "Starting Python LangGraph Agent Runtime (standalone repo)..."
	cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m uvicorn allcallall_agent_runtime.main:app --reload --port $${PY_AGENT_RUNTIME_PORT:-8090}

run-rag-runtime:
	@echo "Starting Python RAG Runtime (standalone repo)..."
	cd "$(AGENT_RUNTIME_DIR)/services/rag-runtime" && $(RAG_RUNTIME_PYTHON) -m uvicorn allcallall_rag_runtime.main:app --reload --port $${PY_RAG_RUNTIME_PORT:-8091}

run-user-service:
	@echo "Starting standalone gRPC User Service..."
	cd backend && go run ./cmd/user-service

run-agent-worker:
	@echo "Starting standalone Agent worker..."
	cd backend && go run ./cmd/agent-worker

run-outbox-worker:
	@echo "Starting standalone Outbox worker..."
	cd backend && go run ./cmd/outbox-worker

run-data-worker:
	@echo "Starting standalone Kafka settlement Data worker..."
	cd backend && go run ./cmd/data-worker

run-search-worker:
	@echo "Starting standalone Elasticsearch search worker..."
	cd backend && go run ./cmd/search-worker

run-cleanup-worker:
	@echo "Starting standalone Cleanup worker..."
	cd backend && go run ./cmd/cleanup-worker

beta-seed:
	@echo "Seeding small-team Beta demo workspace..."
	cd backend && go run ./cmd/beta-seed

# ===========================
# Clean Commands
# ===========================

clean: clean-android
	@echo "Cleaning build artifacts..."
	rm -rf web/dist mobile/.expo desktop/dist
	@echo "Clean complete!"

clean-android:
	@echo "Cleaning Android build..."
	rm -rf mobile/android/app/.cxx
	rm -rf mobile/android/app/build
	rm -rf mobile/android/.gradle
	cd mobile/android && ./gradlew clean

# ===========================
# Test Commands
# ===========================

test:
	@echo "Running tests..."
	cd backend && go test ./...
	pnpm --filter allcallall-web test
	pnpm --filter allcallall-mobile test
	pnpm --filter allcallall-desktop run check
	pnpm --filter allcallall-desktop run lint

test-backend:
	@echo "Running backend tests..."
	cd backend && go test ./...

helm-check:
	helm lint infra/helm/allcallall
	helm template allcallall infra/helm/allcallall --namespace allcallall > /tmp/allcallall-helm.yaml
	@if command -v kubeconform >/dev/null 2>&1; then \
		kubeconform -strict -summary -ignore-missing-schemas /tmp/allcallall-helm.yaml; \
	elif command -v docker >/dev/null 2>&1; then \
		echo "kubeconform not found; using the CI image ghcr.io/yannh/kubeconform:v0.8.0 via Docker..."; \
		docker run --rm -v /tmp/allcallall-helm.yaml:/chart.yaml:ro ghcr.io/yannh/kubeconform:v0.8.0 -strict -summary -ignore-missing-schemas /chart.yaml; \
	else \
		echo "ERROR: kubeconform is not installed and Docker is unavailable."; \
		echo "       Install kubeconform or run this in CI."; \
		exit 1; \
	fi

agent-performance-suite:
	./scripts/load/run-agent-performance-suite.sh

# ===========================
# Hot-path Go micro-benchmarks
# ===========================
# These benchmarks (outbox claim/publish, processor batch, agent context
# assembly, realtime replay/purge) are regression *evidence*, not a CI gate:
# absolute numbers are machine- and SQLite-specific. Compare two saved runs on
# the same machine with benchstat instead of reading a single run.
BENCH_PKGS ?= ./internal/events/... ./internal/agent/... ./internal/collaboration/...
BENCH_DIR ?= /tmp/allcallall-bench

bench:
	@echo "Running hot-path micro-benchmarks..."
	cd backend && go test -run '^$$' -bench . -benchmem $(BENCH_PKGS)

bench-save:
ifndef NAME
	$(error NAME is required, e.g. make bench-save NAME=before-change)
endif
	@mkdir -p $(BENCH_DIR)
	@echo "Saving 5 benchmark runs to $(BENCH_DIR)/$(NAME).txt..."
	cd backend && go test -run '^$$' -bench . -benchmem -count 5 $(BENCH_PKGS) | tee $(BENCH_DIR)/$(NAME).txt

bench-compare:
ifndef OLD
	$(error OLD is required, e.g. make bench-compare OLD=before-change NEW=after-change)
endif
ifndef NEW
	$(error NEW is required, e.g. make bench-compare OLD=before-change NEW=after-change)
endif
	@if command -v benchstat >/dev/null 2>&1; then \
		benchstat $(BENCH_DIR)/$(OLD).txt $(BENCH_DIR)/$(NEW).txt; \
	else \
		echo "benchstat not found; installing via go run (first use downloads it)..."; \
		cd backend && go run golang.org/x/perf/cmd/benchstat@latest $(BENCH_DIR)/$(OLD).txt $(BENCH_DIR)/$(NEW).txt; \
	fi

agent-eval:
	@echo "Running deterministic Agent eval harness..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/agent-eval -provider $${AGENT_PROVIDER:-rules}

rag-eval:
	@echo "Running deterministic RAG eval harness..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/rag-eval

rerank-eval:
	@echo "Running deterministic RAG rerank eval harness..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/allcallallctl rerank-eval -out /tmp/allcallall-rerank-eval

workflow-eval:
	@echo "Running deterministic Workflow eval harness..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/agent-eval -fixture ./internal/agent/testdata/workflow_eval_cases.json

task-eval:
	@echo "Running deterministic black-box task eval harness..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/allcallallctl task-eval -runtime $${AGENT_RUNTIME:-go} -fixture ./internal/agent/testdata/task_eval_cases.json

agent-runtime-test:
	@echo "Running Python Agent Runtime tests..."
	cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m pytest -p no:langsmith
	cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m ruff check .
	cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m mypy .

python-agent-eval:
	@echo "Running Python LangGraph Agent Runtime eval..."
	cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m allcallall_agent_runtime.eval_runner --out evals/reports

python-rag-eval:
	@echo "Running Python RAG Runtime eval..."
	cd "$(AGENT_RUNTIME_DIR)/services/rag-runtime" && $(RAG_RUNTIME_PYTHON) -m allcallall_rag_runtime.eval_runner --out evals/reports

mcp-tool-server:
	@echo "Starting MCP-compatible read-only tool server..."
	cd backend && go run ./cmd/mcp-tool-server

dashboard-bench:
	@echo "Running enterprise dashboard and message-list benchmarks..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go test -run '^$$' -bench 'Benchmark(GetOrganizationAdminSummary|ListMessages)' ./internal/collaboration

realtime-replay-bench:
	@echo "Running local realtime replay benchmark..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/realtime-replay-bench -events 2000 -recipients 10 -replay-window 120 -replay-limit 100

chat-ws-replay-bench:
	@echo "Running authenticated chat WebSocket replay benchmark..."
	@mkdir -p /tmp/allcallall-go-cache
	cd backend && GOCACHE=$${GOCACHE:-/tmp/allcallall-go-cache} go run ./cmd/chat-ws-replay-bench -events 2000 -recipients 10 -replay-window 120 -replay-limit 100 -clients 5

web-contract-check:
	@echo "Checking Web OpenAPI contract..."
	pnpm --filter allcallall-web run contract:check

web-performance-check:
	@echo "Checking Web bundle budget..."
	pnpm --filter allcallall-web run build && pnpm --filter allcallall-web run bundle:budget

verify:
	@echo "Running verification suite (backend tests + typechecks)..."
	@echo "NOTE: this does NOT run lint, the web/mobile test suites, or the"
	@echo "      Python runtime tests. Use 'make verify-full' before declaring"
	@echo "      a change ready - see AGENTS.md."
	pnpm run deps:patch-check
	cd backend && go test ./...
	pnpm --filter allcallall-web run typecheck
	pnpm --filter allcallall-mobile run typecheck
	@if [ -d "$(AGENT_RUNTIME_DIR)" ]; then \
		cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m pytest -p no:langsmith; \
		cd "$(AGENT_RUNTIME_ABS_DIR)/services/rag-runtime" && $(RAG_RUNTIME_PYTHON) -m pytest -p no:langsmith; \
	else \
		echo "NOTICE: allcallall-agent-runtime is not checked out, so the Python"; \
		echo "        runtime tests did NOT run. An all-green 'make verify' here"; \
		echo "        is not a pass. Clone it as a sibling directory (AGENTS.md),"; \
		echo "        or run 'make verify-full', which fails on the missing repo."; \
	fi

# verify-full is what "ready to merge" should mean: build, vet, the pagination
# gate, every test suite, lint on all clients, and the Python runtime
# tests - with no silent skips.
verify-full:
	@echo "Running the FULL verification suite..."
	pnpm run deps:patch-check
	pnpm run test:docs && pnpm run docs:check
	cd backend && go build ./...
	cd backend && go vet ./...
	cd backend && go run ./cmd/check-unbounded-find
	cd backend && go test -race ./internal/...
	pnpm --filter allcallall-web run typecheck
	pnpm --filter allcallall-web run lint
	pnpm --filter allcallall-web test
	pnpm --filter allcallall-mobile run typecheck
	pnpm --filter allcallall-mobile run lint
	pnpm --filter allcallall-mobile test
	pnpm --filter allcallall-desktop run check
	pnpm --filter allcallall-desktop run lint
	@if [ ! -d "$(AGENT_RUNTIME_DIR)" ]; then \
		echo "ERROR: allcallall-agent-runtime is required for verify-full."; \
		echo "       Clone it as a sibling directory (see AGENTS.md)."; \
		exit 1; \
	fi
	@echo "Checking Python runtime dev dependencies (pytest collection dry-run)..."
	@cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m pytest --collect-only -q >/dev/null 2>&1 || { \
		echo "ERROR: agent-runtime dev dependencies are missing or broken."; \
		echo "       Run 'make install-dev' in $(AGENT_RUNTIME_ABS_DIR) and retry."; \
		exit 1; \
	}
	@cd "$(AGENT_RUNTIME_ABS_DIR)/services/rag-runtime" && $(RAG_RUNTIME_PYTHON) -m pytest --collect-only -q >/dev/null 2>&1 || { \
		echo "ERROR: rag-runtime dev dependencies are missing or broken."; \
		echo "       Run 'make install-dev' in $(AGENT_RUNTIME_ABS_DIR) and retry."; \
		exit 1; \
	}
	cd "$(AGENT_RUNTIME_DIR)/services/agent-runtime" && $(AGENT_RUNTIME_PYTHON) -m pytest -p no:langsmith
	cd "$(AGENT_RUNTIME_ABS_DIR)/services/rag-runtime" && $(RAG_RUNTIME_PYTHON) -m pytest -p no:langsmith
	@echo "verify-full passed."

# release-check is the gate for cutting a tag: everything verify-full covers,
# plus the docs consistency check, the Web OpenAPI contract, the Helm chart,
# and the release manifest consistency audit (scripts/release-check.sh).
release-check: verify-full web-contract-check helm-check
	@echo "Checking documentation consistency..."
	pnpm run test:docs && pnpm run docs:check
	@echo "Checking release manifest consistency..."
	bash scripts/release-check.sh
	@echo "release-check passed."

release-stamp:
	bash scripts/release-stamp.sh

# ===========================
# Development Commands
# ===========================

dev-android:
	@echo "Starting Metro bundler and Android emulator..."
	pnpm --filter allcallall-mobile exec expo start --android

dev-ios:
	@echo "Starting Metro bundler and iOS simulator..."
	pnpm --filter allcallall-mobile exec expo start --ios

# ===========================
# Code Style
# ===========================

fmt:
	@echo "Formatting Go sources..."
	cd backend && gofmt -w .

lint:
	@echo "Vetting backend, running backend linters, and linting web + mobile + desktop..."
	cd backend && go vet ./...
	cd backend && go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.14.0 run
	cd backend && go run ./cmd/check-unbounded-find
	pnpm --filter allcallall-web run lint
	pnpm --filter allcallall-mobile run lint
	pnpm --filter allcallall-desktop run lint
