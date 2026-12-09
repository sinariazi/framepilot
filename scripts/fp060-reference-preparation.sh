#!/usr/bin/env bash
# Private offline preparation only; no provider credentials or production DB.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" -eq 1
test "$1" = "--prepare-local-narration"
test "$(git branch --show-current)" = "main"
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
unset DATABASE_URL AI_GATEWAY_API_KEY VERCEL_AI_GATEWAY_API_KEY OPENAI_API_KEY ANTHROPIC_API_KEY FRAMEPILOT_ENABLE_CHANNEL_AUTHORING
docker image inspect postgres:16 >/dev/null
mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/fp060-reference-preparation-XXXXXXXX")"
role="fp060_$(openssl rand -hex 8)"
password="$(openssl rand -hex 24)"
export FP060_TEST_ROLE="$role"
container_id=""
cleanup() {
  if [ -n "$container_id" ]; then
    docker rm -f "$container_id" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
container_id="$(docker run --pull=never --rm -d --name "$role" \
  --publish 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw \
  -e "POSTGRES_USER=$role" -e "POSTGRES_DB=$role" \
  -e "POSTGRES_PASSWORD=$password" postgres:16)"
ready=0
for attempt in $(seq 1 60); do
  if docker exec "$container_id" pg_isready -h 127.0.0.1 -U "$role" -d "$role" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" -eq 1
endpoint="$(docker port "$container_id" 5432/tcp)"
[[ "$endpoint" =~ ^127\.0\.0\.1:([0-9]+)$ ]]
port="${BASH_REMATCH[1]}"
test "$port" -gt 1024
test "$port" -ne 5433
export FP060_TEST_DATABASE_URL="postgresql://$role:$password@127.0.0.1:$port/$role"
unset password
export FP060_REFERENCE_PREP_TARGET="$target"
printf 'Private preparation: %s\n' "$target"
pnpm --filter @framepilot/worker exec tsx src/channel-reference-preparation.ts --prepare-local-narration
docker exec "$container_id" pg_dump -U "$role" -d "$role" --no-owner --no-acl > "$target/isolated-database.sql"
test -s "$target/isolated-database.sql"
shasum -a 256 "$target/preparation-report.json" "$target/isolated-database.sql"
docker rm -f "$container_id" >/dev/null
container_id=""
git diff --check
test -z "$(git status --porcelain)"
printf '\nFP-060 REFERENCE NARRATION PREPARED\nEvidence: %s\nHosted requests: NONE\nProduction changes: NONE\n' "$target"
