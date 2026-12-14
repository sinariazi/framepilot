#!/usr/bin/env bash
# One isolated qualification for creator storage, HTTP and actual Studio.
# No production migration, worker, AI inference or paid calls.
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)"
test "$(git rev-parse 'fp060-technical-accepted-2026-12-14^{commit}')" = "467cd3e119130ae9e0e967a603ef3640bcef19ac"
git diff --exit-code 467cd3e1 HEAD -- packages/ai/src packages/media/src packages/video/src packages/timeline/src local-assets apps/worker/src/production.ts
mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/fp060-channel-browser-XXXXXXXX")"
mkdir -p "$target/data"
echo "Evidence: $target"
production_snapshot() {
  docker inspect --format '{{.Name}} {{.Id}} {{.Image}} {{.State.Running}}' \
    framepilot-studio-1 framepilot-worker-1 framepilot-db-1
}
production_snapshot > "$target/production-before.txt"
test "$(grep -c ' true$' "$target/production-before.txt")" = 3
image="$(docker inspect --format '{{.Image}}' framepilot-db-1)"
cid=""
stop_database() {
  if [ -n "$cid" ]; then
    docker rm -f "$cid" >/dev/null || return 1
    cid=""
  fi
}
# Next's generated types entry is tracked as a small source stub. Restore
# only verified generated boilerplate; never discard an unrelated edit.
restore_generated_next_env() {
  if git diff --quiet -- apps/studio/next-env.d.ts; then return; fi
  git diff --cached --quiet -- apps/studio/next-env.d.ts || return 1
  python3 -B - <<'PY' || return 1
from pathlib import Path
import subprocess
path = "apps/studio/next-env.d.ts"
baseline = subprocess.check_output(["git", "show", "HEAD:" + path], text=True)
lines = Path(path).read_text().splitlines()
allowed = set(baseline.splitlines()) | {
    'import "./.next/types/routes.d.ts";',
    'import "./.next/dev/types/routes.d.ts";',
    "// NOTE: This file should not be edited",
    "// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.",
    "// see https://nextjs.org/docs/app/api-reference/config/typescript for more information",
}
if not lines or any(line not in allowed for line in lines):
    raise SystemExit("Unexpected next-env.d.ts edit; inspect manually.")
if not any(line.startswith('import "./.next/') for line in lines):
    raise SystemExit("Unrecognized generated entry; inspect manually.")
PY
  git diff -- apps/studio/next-env.d.ts > "$target/generated-next-env.diff" || return 1
  git restore --worktree -- apps/studio/next-env.d.ts || return 1
  echo "Restored verified generated next-env.d.ts boilerplate."
}
finish() {
  result=$?
  trap - EXIT
  stop_database || result=1
  if production_snapshot > "$target/production-after.txt" &&
    diff -u "$target/production-before.txt" "$target/production-after.txt"; then
    echo "Production runtime: UNCHANGED"
  else
    result=1
    echo "Production preservation check failed; inspect evidence." >&2
  fi
  restore_generated_next_env || result=1
  git diff --check || result=1
  if [ -n "$(git status --porcelain)" ]; then
    git status --short
    result=1
  fi
  if [ "$result" = 0 ]; then
    echo "CREATOR NATIVE THEME MIGRATION, API AND BROWSER QUALIFIED"
  else
    echo "CREATOR QUALIFICATION INCOMPLETE (exit $result)" >&2
  fi
  echo "Evidence: $target"
  exit "$result"
}
trap finish EXIT
start_database() {
  role="fp060_$(openssl rand -hex 8)"
  password="$(openssl rand -hex 24)"
  cid="$(docker run --detach --rm --pull=never \
    --name "framepilot-creator-$role" \
    --label framepilot.purpose=creator-native-test \
    --memory 1g --tmpfs /var/lib/postgresql/data:rw,size=512m \
    --publish 127.0.0.1::5432 \
    -e POSTGRES_USER="$role" -e POSTGRES_PASSWORD="$password" \
    -e POSTGRES_DB="$role" "$image")"
  ready=0
  for attempt in $(seq 1 60); do
    if docker exec "$cid" pg_isready -h 127.0.0.1 -U "$role" -d "$role" >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done
  test "$ready" = 1
  port="$(docker port "$cid" 5432/tcp)"
  port="$(printf '%s' "$port" | sed 's/.*://')"
  export FP060_TEST_ROLE="$role"
  export FP060_TEST_DATABASE_URL="postgresql://$role:$password@127.0.0.1:$port/$role"
}
echo "=== Isolated migration upgrade ==="
start_database
pnpm --filter @framepilot/storage exec tsx src/creator-channel-smoke.ts \
  | tee "$target/database-verification.json"
stop_database
echo "=== Isolated native API and queue ==="
start_database
pnpm --filter @framepilot/studio exec tsx scripts/channel-api-smoke.ts \
  | tee "$target/api-verification.json"
stop_database
echo "=== Isolated Studio browser ==="
start_database
export FP060_CHANNEL_BROWSER_EVIDENCE="$target"
export FP060_CREATOR_BROWSER=1
pnpm --filter @framepilot/storage exec tsx src/channel-browser-db.ts init
DATABASE_URL="$FP060_TEST_DATABASE_URL" \
FRAMEPILOT_DATA_DIR="$target/data" \
FRAMEPILOT_ENABLE_CREATOR_WORKFLOW=1 \
FRAMEPILOT_ENABLE_CHANNEL_AUTHORING=1 \
FRAMEPILOT_ENABLE_HOSTED_GENERATION=0 \
OLLAMA_BASE_URL=http://127.0.0.1:1 \
AI_GATEWAY_API_KEY="" NEXT_TELEMETRY_DISABLED=1 \
pnpm --filter @framepilot/studio build
FP060_CHANNEL_BROWSER_MODE=disabled pnpm exec playwright test --config e2e/channel-browser.config.ts
pnpm --filter @framepilot/storage exec tsx src/channel-browser-db.ts empty
FP060_CHANNEL_BROWSER_MODE=enabled pnpm exec playwright test --config e2e/channel-browser.config.ts
counts="$(docker exec "$cid" psql -U "$role" -d "$role" -tAc \
  "SELECT
   (SELECT count(*) FROM creator_channels),
   (SELECT count(*) FROM projects),
   (SELECT count(*) FROM creator_channel_projects),
   (SELECT count(*) FROM creator_native_project_themes),
   (SELECT count(*) FROM jobs WHERE status='queued'),
   (SELECT count(*) FROM jobs)")"
printf '%s\n' "$counts" | tee "$target/browser-counts.txt"
test "$counts" = "1|6|3|4|2|2"
echo "Browser: 1 channel, 6 projects, 3 grouped, 4 native, 2 queued Fast jobs."
echo "Worker started: NO; AI/render executed: NO."
restore_generated_next_env
