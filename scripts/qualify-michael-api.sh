#!/usr/bin/env bash
# Isolated actual storage/API; no production DB writes or worker/inference.
set -euo pipefail
cd "$(dirname "$0")/.."
image="$(docker inspect --format '{{.Image}}' framepilot-db-1)"
role="fp060_$(openssl rand -hex 8)"
password="$(openssl rand -hex 24)"
cid=""
cleanup() { if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null; fi; }
trap cleanup EXIT
cid="$(docker run --detach --rm --pull=never --name "framepilot-michael-$role" \
  --label framepilot.purpose=michael-native-api-test --memory 1g \
  --tmpfs /var/lib/postgresql/data:rw,size=512m --publish 127.0.0.1::5432 \
  -e POSTGRES_USER="$role" -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB="$role" "$image")"
ready=0
for attempt in $(seq 1 60); do
  if docker exec "$cid" pg_isready -h 127.0.0.1 -U "$role" -d "$role" >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
port="$(docker port "$cid" 5432/tcp | sed 's/.*://')"
test "$port" != 5433
export FP060_TEST_ROLE="$role"
export FP060_TEST_DATABASE_URL="postgresql://$role:$password@127.0.0.1:$port/$role"
export FP060_TEST_MICHAEL=1
export FRAMEPILOT_ENABLE_HOSTED_GENERATION=0
export FRAMEPILOT_ENABLE_HOSTED_RECOVERY=0
mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/michael-api-review-XXXXXXXX")"
echo "Evidence: $target"
pnpm --filter @framepilot/studio exec tsx scripts/channel-api-smoke.ts | tee "$target/api-report.json"
