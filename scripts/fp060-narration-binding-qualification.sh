#!/usr/bin/env bash
# Private, host-only qualification. Never connect to the production database.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
base="556b99fea8a1b79d0092f22e9f46b996ebb94ed0"
head="$(git rev-parse HEAD)"
test "$(git branch --show-current)" = "main"
test -z "$(git status --porcelain)"
test "$head" = "$(git rev-parse origin/main)"
git diff --check "$base" "$head"
git diff --exit-code "$base" "$head" -- \
  apps/studio/app apps/studio/lib \
  apps/worker/src/production.ts apps/worker/src/index.ts \
  packages/storage/migrations/020_channel_draft_bindings.sql \
  packages/storage/migrations/021_channel_scene_artifacts.sql
test "$(git diff --name-only "$base" "$head" -- packages/storage/migrations)" = \
  "packages/storage/migrations/022_channel_narration_bindings.sql"

unset DATABASE_URL AI_GATEWAY_API_KEY VERCEL_AI_GATEWAY_API_KEY \
  OPENAI_API_KEY ANTHROPIC_API_KEY FRAMEPILOT_ENABLE_CHANNEL_AUTHORING \
  FP060_TEST_ROLE FP060_TEST_DATABASE_URL
evidence="$(mktemp -d "$PWD/tmp/fp060-channel-workflow-binding-XXXXXXXX")"
echo "Qualification evidence: $evidence"
prior="$PWD/tmp/fp060-channel-local-narration-BNkgvtjM"
receipt="5c17aaacb133daddb8e116ce904f6a5f85cf4a9eb146c2994094a7c82f0d6f35"

verify_prior() {
  python3 - "$prior" "$receipt" <<'PY'
import hashlib, hmac, json, pathlib, stat, sys
root = pathlib.Path(sys.argv[1])
digest = sys.argv[2]
issue = json.loads((root / "issue.json").read_text())
recovery = json.loads((root / "recovery.json").read_text())
assert issue["sha256"] == recovery["sha256"] == digest
key_file = root / "private-receipt.key"
assert not key_file.is_symlink()
assert stat.S_IMODE(key_file.stat().st_mode) == 0o600
key = key_file.read_bytes()
assert len(key) == 32
env = json.loads((root / "receipts" / (digest + ".json")).read_text())
payload = env["payload"].encode()
assert hashlib.sha256(payload).hexdigest() == digest
assert hmac.compare_digest(env["mac"], hmac.new(key, b"framepilot/channel-narration-receipt/v1\0" + payload, hashlib.sha256).hexdigest())
assert json.loads(payload) == issue["receipt"]
asset = issue["receipt"]["audioAsset"]
assert asset["sha256"] == "da63ea0d148c64f919a1e9bb2bc5167aaa19bcdbd83fd903c02974562dfa543d"
wavs = list((root / "isolated-store" / "assets" / asset["id"]).glob("*.wav"))
assert len(wavs) == 1
assert hashlib.sha256(wavs[0].read_bytes()).hexdigest() == asset["sha256"]
print("Prior real receipt and WAV: VERIFIED")
PY
}

echo "=== Preserve accepted evidence ==="
verify_prior | tee "$evidence/prior-before.log"

format_failed=0
focused_failed=0
regression_failed=0
typecheck_failed=0
lint_failed=0
echo "=== Formatting ==="
while IFS= read -r file; do
  case "$file" in
    *.ts|*.tsx|*.md|*.json)
      if ! pnpm exec prettier --check "$file" 2>&1 | tee -a "$evidence/formatting.log"; then
        format_failed=1
        pnpm exec prettier "$file" > "$evidence/formatted.tmp"
        diff -u "$file" "$evidence/formatted.tmp" | tee -a "$evidence/formatting-diff.log" || true
      fi
      ;;
  esac
done < <(git diff --name-only "$base" "$head")
rm -f "$evidence/formatted.tmp"

echo "=== Focused tests ==="
if ! pnpm exec vitest run \
  apps/worker/src/channel-narration-producer.test.ts \
  apps/worker/src/channel-scene-preview.test.ts \
  apps/worker/src/artifact-cache.test.ts \
  packages/storage/src/channel-scene-artifacts.test.ts \
  packages/storage/src/channel-profiles.test.ts \
  packages/schemas/src/channel-profile.test.ts \
  packages/media/src/speech.test.ts \
  packages/media/src/captions.test.ts \
  packages/media/src/store.test.ts \
  packages/video/src/channel-scene-visual-frame.test.ts \
  2>&1 | tee "$evidence/focused.log"; then
  focused_failed=1
fi

echo "=== Extended regression ==="
if ! pnpm exec vitest run packages/schemas packages/storage packages/ai \
  packages/video packages/media packages/timeline packages/runtime \
  apps/studio/lib apps/worker/src 2>&1 | tee "$evidence/regression.log"; then
  regression_failed=1
fi
echo "=== Workspace and E2E typecheck ==="
if ! pnpm typecheck 2>&1 | tee "$evidence/typecheck.log"; then
  typecheck_failed=1
fi
echo "=== Workspace and E2E lint ==="
if ! pnpm lint 2>&1 | tee "$evidence/lint.log"; then
  lint_failed=1
fi
status() { if [ "$1" -eq 0 ]; then printf PASSED; else printf FAILED; fi; }
printf '\nFP-060 SLICE 9D3b3b SOURCE QUALIFICATION\n'
printf 'Commit: %s\nEvidence: %s\n' "$head" "$evidence"
printf 'Formatting: %s\n' "$(status "$format_failed")"
printf 'Focused tests: %s\n' "$(status "$focused_failed")"
printf 'Extended regression: %s\n' "$(status "$regression_failed")"
printf 'Workspace typecheck: %s\n' "$(status "$typecheck_failed")"
printf 'Workspace lint: %s\n' "$(status "$lint_failed")"
if [ "$((format_failed + focused_failed + regression_failed + typecheck_failed + lint_failed))" -ne 0 ]; then
  printf 'Isolated database: NOT STARTED\nProduction changes: NONE\nFP-060 SLICE 9D3b3b BLOCKED\n'
  exit 1
fi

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

echo "=== Isolated migration 21 to 22 and real narration binding ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-narration-binding-smoke.ts --private-binding-smoke \
  2>&1 | tee "$evidence/database.log"

python3 - "$evidence/database.log" <<'PY'
import json, pathlib, sys
report = json.loads(pathlib.Path(sys.argv[1]).read_text().splitlines()[-1])
assert report["status"] == "verified"
assert report["upgrade"] == [22]
for flag in ("previousLedgerPreserved", "legacyDraftPreserved", "exactStoryboard", "exactRevisionDigest", "authenticatedReceipt", "exactReplay", "wrongKeyRejected", "wrongSceneRejected", "wrongProjectRejected", "immutableRows", "directMismatchRejected", "registeredMetadataDriftRejected", "reconnectReadback", "legacyJobRejected"):
    assert report[flag] is True, flag
assert report["providerCalls"] == report["jobs"] == report["exports"] == 0
assert report["storyboards"] == report["bindings"] == report["assets"] == 1
assert report["databaseScope"] == "isolated"
print("Independent database result verification: PASSED")
PY
docker exec "$container_id" pg_dump -U "$role" -d "$role" --no-owner --no-acl > "$evidence/isolated-database.sql"
test -s "$evidence/isolated-database.sql"
shasum -a 256 "$evidence/isolated-database.sql"
docker rm -f "$container_id" >/dev/null
container_id=""
unset FP060_TEST_DATABASE_URL FP060_TEST_ROLE

echo "=== Reverify historical evidence ==="
verify_prior | tee "$evidence/prior-after.log"
git diff --check
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$head"
git fetch origin main </dev/null
test "$head" = "$(git rev-parse origin/main)"
printf '\n============================================\n'
printf 'FP-060 SLICE 9D3b3b FINAL QUALIFICATION\n'
printf '============================================\n'
printf 'Commit: %s\nEvidence: %s\n' "$head" "$evidence"
printf 'Source checks: PASSED\n'
printf 'Migration 21 to 22: VERIFIED (ISOLATED DATABASE ONLY)\n'
printf 'Exact immutable storyboard: VERIFIED\n'
printf 'Authenticated revision digest: VERIFIED\n'
printf 'Real authenticated narration binding: VERIFIED\n'
printf 'Concurrent exact replay and reconnect: VERIFIED\n'
printf 'Wrong key, scope and metadata drift: REJECTED\n'
printf 'Direct SQL mismatch and mutation: REJECTED\n'
printf 'Legacy draft and job guards: PRESERVED\n'
printf 'Prior real narration: PRESERVED\n'
printf 'New paid requests: NONE\n'
printf 'Repeated speech/caption generation: NONE\n'
printf 'New rendering: NONE\n'
printf 'Production changes: NONE\n'
printf 'Repository integrity: VERIFIED\n'
printf 'FP-060 SLICE 9D3b3b QUALIFIED\n'
printf '============================================\n'
