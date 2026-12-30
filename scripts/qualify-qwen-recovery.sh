#!/usr/bin/env bash
# Exact-source, isolated PostgreSQL qualification. No production mutation or MLX inference.
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"
test "$(uname -m)" = arm64
test "$(docker context show)" = desktop-linux
test -z "${DOCKER_HOST:-}${DOCKER_CONTEXT:-}${COMPOSE_FILE:-}"
test "$(docker compose ps --status running --services)" = db
test "$(docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -Atc "SELECT count(*) FROM jobs WHERE status IN ('queued','running')")" = 0
node -e 'if (+process.versions.node.split(".")[0] !== 22) process.exit(1)'
source_revision="$(git rev-parse HEAD)"
mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/qwen-recovery-qualification-XXXXXXXX")"
echo "Evidence: $target"
docker inspect --format '{{.Id}} {{.Image}} {{.State.Running}} {{.State.Health.Status}}' framepilot-db-1 > "$target/production-before.txt"
grep -q ' true healthy$' "$target/production-before.txt"
cid=""
cleanup() {
  result=$?
  trap - EXIT
  if [ -n "$cid" ]; then docker stop "$cid" >/dev/null || result=1; fi
  docker inspect --format '{{.Id}} {{.Image}} {{.State.Running}} {{.State.Health.Status}}' framepilot-db-1 > "$target/production-after.txt" || result=1
  diff -u "$target/production-before.txt" "$target/production-after.txt" || result=1
  test "$(git rev-parse HEAD)" = "$source_revision" || result=1
  test -z "$(git status --porcelain)" || result=1
  if [ "$result" = 0 ]; then
    printf '{"passed":true,"sourceRevision":"%s","qwenUpgradeFrom28":true,"productionDatabaseNotTargeted":true}\n' "$source_revision" > "$target/qualification-summary.json"
  fi
  echo "Evidence: $target"
  exit "$result"
}
trap cleanup EXIT
for package in runtime media schemas storage worker studio; do
  pnpm --filter "@framepilot/$package" typecheck
  pnpm --filter "@framepilot/$package" lint
done
pnpm exec vitest run \
  packages/media/src/qwen.test.ts apps/worker/src/qwen-batch.test.ts \
  apps/worker/src/worker-heartbeat.test.ts apps/worker/src/host-resources.test.ts \
  packages/runtime/src/media-readiness.test.ts packages/storage/src/queue.test.ts \
  apps/studio/lib/media-state.test.ts packages/schemas/src/api-contracts.test.ts \
  apps/worker/src/documentary-pacing.test.ts packages/storage/src/workflow.test.ts \
  apps/studio/lib/local-api.test.ts apps/worker/src/caption-checkpoints.test.ts \
  apps/studio/lib/caption-recovery-api.test.ts
(cd packages/media/python && python3 -B -m unittest test_qwen_synthesize_v1.py)
image="$(docker inspect --format '{{.Image}}' framepilot-db-1)"
nonce="$(openssl rand -hex 8)"
password="$(openssl rand -hex 24)"
cid="$(docker run --detach --rm --pull=never \
  --name "framepilot-qwen-queue-test-$nonce" --label framepilot.purpose=qwen-queue-test \
  --memory 1g --tmpfs /var/lib/postgresql/data:rw,size=512m \
  --publish 127.0.0.1::5432 -e POSTGRES_USER=framepilot \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=framepilot_test "$image")"
ready=0
for attempt in $(seq 1 60); do
  if docker exec "$cid" pg_isready -h 127.0.0.1 -U framepilot -d framepilot_test >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1
port="$(docker port "$cid" 5432/tcp | sed 's/.*://')"
test "$port" != 5433
FRAMEPILOT_QWEN_UPGRADE_TEST=1 \
DATABASE_URL="postgresql://framepilot:$password@127.0.0.1:$port/framepilot" \
pnpm --filter @framepilot/worker verify:queue | tee "$target/database-verification.log"
echo "QWEN RECOVERY ISOLATED QUALIFICATION PASSED"
