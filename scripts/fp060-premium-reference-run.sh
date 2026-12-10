#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in
  --inspect|--inspect-deepseek|--inspect-openai-pilots|--inspect-reusable-reference|--inspect-replacement-reference|--inspect-first-scene-reference)
    test "$#" -eq 1
    pnpm --filter @framepilot/worker exec tsx src/channel-premium-reference-run.ts "$1"
    exit 0
    ;;
  --render-rejected-scene-diagnostics)
    test "$#" -eq 1
    ;;
  --run-reusable-reference|--run-replacement-reference|--run-first-scene-reference)
    test "$#" -eq 2
    test -f "$2"
    ;;
  *) exit 2 ;;
esac
branch="$(git branch --show-current)"
if [ "$1" = "--render-rejected-scene-diagnostics" ]; then
  # Offline diagnostic only; no paid execution from a feature branch.
  case "$branch" in
    main|fix/fp060-offline-diagnostic-preview) ;;
    *) exit 2 ;;
  esac
else
  test "$branch" = "main"
fi
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$branch")"
target="$PWD/tmp/fp060-reference-preparation-ZCxqgNNU"
test -s "$target/provider-reconciliation.json"
test -s "$target/sol-provider-reconciliation.json"
test -s "$target/deepseek-provider-reconciliation.json"
preparation_sha="e3c13fdf423bec0f63d9b1812782ffa7ec856d592e4c78636f12e13f53bd5211"
test "$(shasum -a 256 "$target/preparation-report.json" | awk '{print $1}')" = "$preparation_sha"
# Keep the address identical to the TypeScript runner's 24-character slug.
batch="$PWD/tmp/fp060-premium-batch-reuse-${preparation_sha:0:24}"
if [ "$1" = "--run-replacement-reference" ]; then
  test -d "$batch"
  test -f "$batch.key"
  batch="$batch-replacement-1"
elif [ "$1" = "--run-first-scene-reference" ]; then
  test -d "$batch"
  test -f "$batch.key"
  test -d "$batch-replacement-1"
  test -f "$batch-replacement-1.key"
  batch="$batch-first-scene-1"
fi
if [ "$1" = "--render-rejected-scene-diagnostics" ]; then
  test -d "$batch-first-scene-1"
  test -f "$batch-first-scene-1.key"
elif [ -e "$batch" ] || [ -L "$batch" ] || [ -e "$batch.key" ] || [ -L "$batch.key" ]; then
  printf '%s\n' "Reference preparation already has a retained attempt; inspect evidence, do not replay." >&2
  exit 1
fi
test "$(shasum -a 256 "$target/isolated-database.sql" | awk '{print $1}')" = "7079cd2dc4529590ce06cac30c96b0ca8dc25e983f4605f90f146f29fb7183a4"
unset DATABASE_URL FRAMEPILOT_ENABLE_CHANNEL_AUTHORING
docker image inspect postgres:16 >/dev/null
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
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U "$role" -d "$role" < "$target/isolated-database.sql" >/dev/null
pnpm --filter @framepilot/worker exec tsx src/channel-premium-reference-run.ts "$@"
if [ "$1" = "--render-rejected-scene-diagnostics" ]; then
  printf '\nFP-060 REJECTED CANDIDATE DIAGNOSTICS RENDERED — NOT APPROVED\n'
else
  printf '\nFP-060 AUTOMATED REFERENCES RENDERED — OWNER REVIEW REQUIRED\n'
fi
