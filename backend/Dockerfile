FROM golang:1.27-alpine@sha256:f92b6ef800e499660581efdabdf25d9d817a9d124eaf900924f0504e7e27e12d AS build

ARG GOPROXY=https://proxy.golang.org,direct
ENV GOPROXY=${GOPROXY}

WORKDIR /src

COPY go.mod go.sum ./

RUN --mount=type=cache,target=/go/pkg/mod \
    echo "下载依赖..." && \
    go mod download || \
    (sleep 10 && go mod download) || \
    (sleep 15 && go mod download) || \
    go mod download

COPY . .

ARG TARGETARCH
RUN --mount=type=cache,target=/go/pkg/mod \
    export CGO_ENABLED=0 GOOS=linux GOARCH=${TARGETARCH:-amd64} && \
    go build -trimpath -ldflags='-w -s' -o /out/server ./cmd/server && \
    go build -trimpath -ldflags='-w -s' -o /out/user-service ./cmd/user-service && \
    go build -trimpath -ldflags='-w -s' -o /out/agent-worker ./cmd/agent-worker && \
    go build -trimpath -ldflags='-w -s' -o /out/outbox-worker ./cmd/outbox-worker && \
    go build -trimpath -ldflags='-w -s' -o /out/data-worker ./cmd/data-worker && \
    go build -trimpath -ldflags='-w -s' -o /out/search-worker ./cmd/search-worker && \
    go build -trimpath -ldflags='-w -s' -o /out/cleanup-worker ./cmd/cleanup-worker && \
    go build -trimpath -ldflags='-w -s' -o /out/sandbox-service ./cmd/sandbox-service && \
    go build -trimpath -ldflags='-w -s' -o /out/migrate ./cmd/migrate && \
    go build -trimpath -ldflags='-w -s' -o /out/interview-seed ./cmd/interview-seed

FROM alpine:3.24@sha256:294b683cb724975bec92580e1e685676bd4b50bda910ddb8c51d4cabeaec77e6

# Pin mbedtls3>=3.6.8-r0 to bust stale Buildx cache layers and pull patched
# ffmpeg and mbedtls3 packages (CVE-2026-115490, CVE-2026-116375).
RUN apk upgrade --no-cache && \
    apk add --no-cache ca-certificates ffmpeg "mbedtls3>=3.6.8-r0"

WORKDIR /app
COPY --from=build /out/server ./server
COPY --from=build /out/user-service ./user-service
COPY --from=build /out/agent-worker ./agent-worker
COPY --from=build /out/outbox-worker ./outbox-worker
COPY --from=build /out/data-worker ./data-worker
COPY --from=build /out/search-worker ./search-worker
COPY --from=build /out/cleanup-worker ./cleanup-worker
COPY --from=build /out/sandbox-service ./sandbox-service
COPY --from=build /out/migrate ./migrate
COPY --from=build /out/interview-seed ./interview-seed
COPY configs ./configs
COPY migrations ./migrations

# Drop to a non-root user (matches the USER 10001 precedent used elsewhere in
# the repo). The binaries listen on HTTP_PORT=8080 (>1024), so no privileged
# bind is required. The recordings volume mount point is pre-created and owned
# by the runtime user so the process can write at runtime.
RUN addgroup -g 10001 appuser && \
    adduser -D -H -u 10001 -G appuser appuser && \
    chown -R 10001:10001 /app && \
    mkdir -p /app/recordings && chown -R 10001:10001 /app/recordings
USER 10001:10001

ENV CONFIG_PATH=/app/configs/config.yaml
ENV HTTP_PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:8080/api/v1/health || exit 1
ENTRYPOINT ["/app/server"]
