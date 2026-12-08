# Release Process

`release/manifest.yaml` is the single source of truth for a tagged release:
product version, commit SHA, contract schema hash, DB schema version, client
versions, and published image digests. `scripts/release-check.sh` verifies
consistency across the entire unified monorepo.

## Cutting a Release

1. Land all changes on `main` and keep `ci.yml` + `platform-ci.yml` green.
2. Bump `product.version` in `release/manifest.yaml` and update the version
   references verified by `scripts/release-check.sh` (Helm `values.yaml`,
   `Chart.yaml` `appVersion`, `infra/docker-compose.production.yml`,
   `backend/README.md`, `docs/architecture/python-runtime-integration.md`).
3. If `contracts/schemas/*.json` changed, run `make contracts` and update
   `contracts.sha256` in `release/manifest.yaml`:

   ```sh
   cd contracts/schemas && { for f in $(ls *.json | sort); do cat "$f"; printf '\n'; done; } | sha256sum
   ```

   Re-run `make release-check`.
4. Stamp and tag:

   ```sh
   make release-stamp   # writes repositories.allcallall.sha = HEAD
   git add release/manifest.yaml && git commit -m "release: stamp manifest for <version>"
   git tag <version> && git push origin <version>
   ```

   Pushing the tag triggers `.github/workflows/release.yml`, which builds,
   Trivy-scans, generates SBOMs, pushes to `ghcr.io/xianingy/allcallall/*`, and
   cosign-signs all 8 images (`backend`, `sandbox-control-plane`,
   `sandbox-supervisor`, `elasticsearch-ik`, `agent-runtime`, `rag-runtime`,
   `sandbox-runner`, `web`).
5. Fill in image digests after publish completes:

   ```sh
   gh api "repos/XianingY/allcallall/packages/container/<image>/versions" \
     --jq '.[] | select(.metadata.container.tags[] == "<version>") | .name'
   ```

   Write each digest into `release/manifest.yaml`, commit, and push. Helm and
   Compose reference the semantic version tag; the manifest records the exact
   immutable digest audit trail.

## Local Prerequisites

- `make verify-full` runs Go, Web, Mobile, Desktop, Docs, and the in-repo
  Python workspace (`agent-runtime/.venv` created via `make setup` or
  `make -C agent-runtime install-dev`).
- `make helm-check` uses `kubeconform` on `PATH` or falls back to Docker image
  `ghcr.io/yannh/kubeconform:v0.8.0`.
