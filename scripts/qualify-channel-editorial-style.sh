#!/usr/bin/env bash
# Isolated test of the additive channel metadata upgrade, never live migration.
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)"
mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/channel-style-qualification-XXXXXXXX")"
snapshot() {
  docker inspect --format '{{.Name}} {{.Id}} {{.Image}} {{.State.Running}}' \
    framepilot-studio-1 framepilot-worker-1 framepilot-db-1
}
snapshot > "$target/production-before.txt"
test "$(grep -c ' true$' "$target/production-before.txt")" = 3
cid=""
cleanup() {
  result=$?
  trap - EXIT
  if [ -n "$cid" ]; then docker stop "$cid" >/dev/null || result=1; fi
  snapshot > "$target/production-after.txt" || result=1
  diff -u "$target/production-before.txt" "$target/production-after.txt" || result=1
  git diff --check || result=1
  test -z "$(git status --porcelain)" || result=1
  if [ "$result" = 0 ]; then
    printf '{"passed":true,"sourceRevision":"%s","productionContainersUnchanged":true}\n' "$(git rev-parse HEAD)" > "$target/qualification-summary.json"
  fi
  echo "Evidence: $target"
  exit "$result"
}
trap cleanup EXIT
pnpm --filter @framepilot/schemas typecheck
pnpm --filter @framepilot/storage typecheck
pnpm --filter @framepilot/schemas lint
pnpm --filter @framepilot/storage lint
pnpm --filter @framepilot/studio typecheck
pnpm --filter @framepilot/studio lint
pnpm typecheck:e2e
pnpm lint:e2e
node --experimental-strip-types --test packages/storage/src/project-purge-files.node-test.ts
pnpm exec vitest run \
  packages/storage/src/channel-editorial-styles.test.ts \
  packages/storage/src/creator-native-themes.test.ts \
  apps/studio/lib/local-api.test.ts
image="$(docker inspect --format '{{.Image}}' framepilot-db-1)"
role="fp060_$(openssl rand -hex 8)"
password="$(openssl rand -hex 24)"
cid="$(docker run --detach --rm --pull=never \
  --name "framepilot-style-test-$role" --label framepilot.purpose=channel-style-test \
  --memory 1g --tmpfs /var/lib/postgresql/data:rw,size=512m \
  --publish 127.0.0.1::5432 -e POSTGRES_USER="$role" \
  -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB="$role" "$image")"
ready=0
for attempt in $(seq 1 60); do
  if docker exec "$cid" pg_isready -h 127.0.0.1 -U "$role" -d "$role" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1
port="$(docker port "$cid" 5432/tcp | sed 's/.*://')"
FP060_TEST_ROLE="$role" \
FP060_TEST_DATABASE_URL="postgresql://$role:$password@127.0.0.1:$port/$role" \
pnpm --filter @framepilot/storage exec tsx src/channel-editorial-style-smoke.ts \
  | tee "$target/database-verification.json"
echo "CHANNEL EDITORIAL STYLE ISOLATED QUALIFICATION PASSED"
echo "Live migration: NONE; Docker application replacement: NONE; inference: NONE"
