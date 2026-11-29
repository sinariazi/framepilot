# Container deployment (FP-046)

## Slice 1 — opt-in Studio and worker image foundation

Native development remains supported. The default `docker compose up -d db` is unchanged. The existing PostgreSQL named volume and repository data directory are reused; no data migration or reset is intended. Use the same URL-safe hexadecimal POSTGRES_PASSWORD already configured in .env. Do not print the fully resolved Compose configuration because it includes the database password.

From repository root, stop native Studio (port 3000) and the native worker before starting containerized replacements. Ensure the existing data directory is present and writable by the container's node user; on Docker Desktop bind-mount permission behavior must be checked locally. Do not recursively change ownership of existing private assets as a first troubleshooting step.

```bash
docker compose --profile app config --quiet
docker compose --profile app build studio
docker compose up -d --wait db
docker compose --profile app run --rm --no-deps studio pnpm --filter @framepilot/storage db:migrate
docker compose --profile app up -d studio
docker compose ps
curl -s http://127.0.0.1:3000/api/health
```

Open http://127.0.0.1:3000 and verify existing projects, media and exports. Health may be degraded because Linux Kokoro and Whisper are not installed in slice 1. The healthcheck verifies HTTP responsiveness, not full production readiness. The worker image is a foundation only: build it with `docker compose --profile worker build worker`, but **do not start the container worker yet**. Linux Python, Whisper and Chromium support will be added and tested in subsequent slices. For now, the native worker can continue serving container Studio using the same database and data directory, provided only one worker is operated.

Ollama remains native on macOS. Docker Desktop uses host.docker.internal; if model discovery is unavailable, verify native Ollama reachability and configure DOCKER_OLLAMA_BASE_URL in .env. Do not expose Ollama to the public internet. Linux host networking may need separate configuration. No model weights, macOS virtual environments, secrets or media are copied into images.

Stop the container Studio with `docker compose stop studio`; then resume native development with `pnpm dev`. Never use `docker compose down -v` on the existing project database.

Status: initial images and profile configuration authored; actual build, permissions, connectivity and restart acceptance pending. Node and pnpm versions pinned; Debian packages are not digest-pinned. The worker's Linux media runtimes and actual render acceptance remain outstanding.
