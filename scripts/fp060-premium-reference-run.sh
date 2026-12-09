#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" -eq 1
case "$1" in
  --inspect|--inspect-deepseek|--inspect-openai-pilots)
    pnpm --filter @framepilot/worker exec tsx src/channel-premium-reference-run.ts "$1"
    exit 0
    ;;
  --authorize-6-usd|--authorize-deepseek-pilot|--authorize-gpt-5-mini-pilot|--authorize-gpt-oss-120b-pilot|--authorize-gpt-5.2-pilot) ;;
  *) exit 2 ;;
esac
test "$(git branch --show-current)" = "main"
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
target="$PWD/tmp/fp060-reference-preparation-ZCxqgNNU"
test -s "$target/provider-reconciliation.json"
if [[ "$1" == --authorize-*-pilot ]]; then
  slug="${1#--authorize-}"
  slug="${slug%-pilot}"
  test -s "$target/sol-provider-reconciliation.json"
  test ! -e "$PWD/tmp/fp060-$slug-pilot-ZCxqgNNU"
  test ! -e "$PWD/tmp/fp060-$slug-pilot-ZCxqgNNU.key"
  if [ "$slug" != "deepseek" ]; then
    test -s "$target/deepseek-provider-reconciliation.json"
    test ! -e "$PWD/tmp/fp060-editorial-video-ZCxqgNNU-${slug//./-}-pilot"
  fi
else
  test ! -e "$PWD/tmp/fp060-premium-batch-ZCxqgNNU"
  test ! -e "$PWD/tmp/fp060-premium-batch-ZCxqgNNU.key"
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
pnpm --filter @framepilot/worker exec tsx src/channel-premium-reference-run.ts "$1"
if [[ "$1" == --authorize-*-pilot ]]; then
  printf '\nFP-060 SELECTED MODEL PILOT — REVIEW REQUIRED\n'
  exit 0
fi
shasum -a 256 \
  "$PWD/tmp/fp060-editorial-video-ZCxqgNNU-systems-of-tomorrow/video.mp4" \
  "$PWD/tmp/fp060-editorial-video-ZCxqgNNU-the-human-paradox/video.mp4" \
  "$PWD/tmp/fp060-premium-batch-ZCxqgNNU/batch-review.json"
printf '\nFP-060 AUTOMATED REFERENCES RENDERED — OWNER REVIEW REQUIRED\n'
