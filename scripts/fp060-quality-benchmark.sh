#!/usr/bin/env bash
# Explicit one-time paid comparison. Existing run directories are never reset.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
test "$#" -eq 1
test "$1" = "--authorize-v3-0.03-usd"
head="$(git rev-parse HEAD)"
base="1d5096926d1a49dc35bc6c96defb7bb7d66cfd07"
test "$(git branch --show-current)" = "main"
test -z "$(git status --porcelain)"
test "$head" = "$(git rev-parse origin/main)"
git diff --check "$base" "$head"
git diff --exit-code "$base" "$head" -- packages/storage/migrations apps/studio \
  apps/worker/src/index.ts apps/worker/src/production.ts \
  apps/worker/src/brand-publication.ts
unset DATABASE_URL FRAMEPILOT_ENABLE_CHANNEL_AUTHORING \
  FP060_TEST_ROLE FP060_TEST_DATABASE_URL FP060_ALLOW_PAID_COMPARISON
dump="$PWD/tmp/fp060-channel-director-checks-1zJmna48/isolated-database.sql"
result="$PWD/tmp/fp060-channel-director-checks-1zJmna48/director-result.json"
review="$PWD/tmp/fp060-channel-assembly-checks-BVFqqgLA/review-manifest.json"
verify_prior() {
  test "$(shasum -a 256 "$dump" | awk '{print $1}')" = \
    "d7003b1318ec52294cf88206daa74f0f99edc40bc9f4dfebc9c9b8cec9a3e410"
  test "$(shasum -a 256 "$result" | awk '{print $1}')" = \
    "1ae94bd65225fe3dded35c5ffc016d35c2f381bbb3870ad1b4c68cdf087d1c6b"
  test "$(shasum -a 256 "$review" | awk '{print $1}')" = \
    "b5628bdda6d90bab3b65ec760bd98d8bebdf8839c58c66bf54245d8d85852a33"
  test "$(shasum -a 256 "$PWD/tmp/fp060-channel-quality-checks-1JCrzSwf/comparison.json" | awk '{print $1}')" = \
    "54c28fa5369d9ad94bcdb2f8d3f97ad1af937f0e917e3928aea3dfa6cff64b29"
  test "$(shasum -a 256 "$PWD/tmp/fp060-channel-quality-checks-RdDS9H8x/comparison.json" | awk '{print $1}')" = \
    "7fd032e4101a1a4d3d8f54d1a87972066ce7f01085618ac06536771ca465043b"
  echo "Accepted evidence and rejected v1/v2 comparisons: VERIFIED"
}
verify_prior
target="$PWD/tmp/fp060-channel-quality-benchmark-v3"
test ! -e "$target"
evidence="$(mktemp -d "$PWD/tmp/fp060-channel-quality-checks-XXXXXXXX")"
echo "Qualification evidence: $evidence"
echo "=== Source checks before any inference ==="
format_failed=0
while IFS= read -r file; do
  case "$file" in *.ts|*.md) ;; *) continue ;; esac
  if ! pnpm exec prettier --check "$file" 2>&1 | tee -a "$evidence/formatting.log"; then
    format_failed=1
    pnpm exec prettier "$file" > "$evidence/formatted.tmp"
    diff -u "$file" "$evidence/formatted.tmp" | tee -a "$evidence/formatting-diff.log" || true
  fi
done < <(git diff --name-only "$base" "$head")
rm -f "$evidence/formatted.tmp"
if [ "$format_failed" -ne 0 ]; then
  echo "Inference: NOT STARTED"
  exit 1
fi
pnpm exec vitest run packages/ai/src/channel-quality-director.test.ts \
  apps/worker/src/channel-narration-producer.test.ts packages/ai/src/gateway.test.ts \
  packages/ai/src/ollama.test.ts \
  2>&1 | tee "$evidence/focused.log"
pnpm typecheck 2>&1 | tee "$evidence/typecheck.log"
pnpm lint 2>&1 | tee "$evidence/lint.log"
echo "=== Launch disposable isolated PostgreSQL ==="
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
[[ "$container_id" =~ ^[a-f0-9]{64}$ ]]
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




echo "=== Restore isolated database ==="
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U "$role" -d "$role" \
  < "$dump" > "$evidence/restore.log"
mkdir -m 700 "$target"
mkdir -m 700 "$target/local" "$target/hosted"
openssl rand 32 > "$target/private-quality.key"
export FP060_QUALITY_TARGET="$target"
echo "Private run directory: $target"
echo "=== Real local complete-scene director ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-quality-benchmark.ts --local 2>&1 | tee "$evidence/local.log"
echo "=== Real hosted complete-scene director v3; authorized reservation USD 0.03 ==="
export FP060_ALLOW_PAID_COMPARISON=v3-0.03-usd
pnpm --filter @framepilot/worker exec tsx \
  src/channel-quality-benchmark.ts --hosted 2>&1 | tee "$evidence/hosted.log"
unset FP060_ALLOW_PAID_COMPARISON
echo "=== Recover both authenticated runs without inference ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-quality-benchmark.ts --verify 2>&1 | tee "$evidence/verify.log"
cp "$target/comparison.json" "$evidence/comparison.json"
shasum -a 256 "$evidence/comparison.json"
docker rm -f "$container_id" >/dev/null
container_id=""
unset FP060_TEST_DATABASE_URL FP060_TEST_ROLE
verify_prior
git diff --check
test -z "$(git status --porcelain)"
git fetch origin main </dev/null
test "$head" = "$(git rev-parse HEAD)"
test "$head" = "$(git rev-parse origin/main)"
printf '\nFP-060 9Q2c REAL DIRECTOR COMPARISON RECORDED\n'
printf 'Commit: %s\nEvidence: %s\n' "$head" "$evidence"
printf 'Local and hosted candidates: AUTHENTICATED\n'
printf 'Hosted usage: RECONCILED\n'
printf 'Original scene: PRESERVED\n'
printf 'Editorial approval: NONE\n'
printf 'Rendering, migration and production changes: NONE\n'
printf 'Next: SEMANTIC COMPARISON AND RENDER INTEGRATION\n'
