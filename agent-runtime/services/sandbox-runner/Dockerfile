# Builder stage: resolves and installs the frozen dependency set with uv. The
# build tooling (uv, uvx, the lockfile) stays in this stage and never reaches
# the runtime image.
FROM python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS builder

WORKDIR /app

# uv resolves and installs from the frozen uv.lock so the image is byte-for-byte
# reproducible instead of depending on whatever pip resolves at build time.
RUN pip install --no-cache-dir uv

COPY pyproject.toml uv.lock ./
COPY services/sandbox-runner ./services/sandbox-runner

# uv sync installs the frozen dependency set; the workspace member itself is
# `virtual` in the lock, so install it explicitly as a non-editable wheel.
RUN uv sync --frozen --no-dev --no-cache --project services/sandbox-runner \
    && VIRTUAL_ENV=/app/.venv uv pip install --no-cache --no-deps ./services/sandbox-runner

# Runtime stage: only the frozen venv and the application source. Ownership is
# set inline on COPY; a chown -R pass would duplicate every file into a new
# layer and bloat the image.
FROM python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e AS runtime

RUN groupadd --gid 10001 runner && useradd --uid 10001 --gid runner --no-create-home runner && \
    python -m pip uninstall -y --root-user-action=ignore pip setuptools
WORKDIR /app

COPY --from=builder --chown=10001:10001 /app/.venv /app/.venv
COPY --from=builder --chown=10001:10001 /app/services/sandbox-runner /app/services/sandbox-runner

USER 10001:10001
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8093
CMD ["uvicorn", "allcallall_sandbox_runner.main:app", "--host", "0.0.0.0", "--port", "8093", "--no-access-log"]
