#!/usr/bin/env bash
# Review-only host qualification. No provider calls, editorial approval or render.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
base="bb6690943e189e2afd3ef92f2619de8da7fb0e22"
head="$(git rev-parse HEAD)"
test "$(git branch --show-current)" = "main"
test -z "$(git status --porcelain)"
test "$head" = "$(git rev-parse origin/main)"
git diff --check "$base" "$head"
git diff --exit-code "$base" "$head" -- packages/storage/migrations apps/studio \
  apps/worker/src/index.ts apps/worker/src/production.ts \
  apps/worker/src/brand-publication.ts

unset DATABASE_URL AI_GATEWAY_API_KEY VERCEL_AI_GATEWAY_API_KEY \
  OPENAI_API_KEY ANTHROPIC_API_KEY FRAMEPILOT_ENABLE_CHANNEL_AUTHORING \
  FP060_TEST_ROLE FP060_TEST_DATABASE_URL
dump="$PWD/tmp/fp060-channel-director-checks-1zJmna48/isolated-database.sql"
result="$PWD/tmp/fp060-channel-director-checks-1zJmna48/director-result.json"
verify_prior() {
  test "$(shasum -a 256 "$dump" | awk '{print $1}')" = \
    "d7003b1318ec52294cf88206daa74f0f99edc40bc9f4dfebc9c9b8cec9a3e410"
  test "$(shasum -a 256 "$result" | awk '{print $1}')" = \
    "1ae94bd65225fe3dded35c5ffc016d35c2f381bbb3870ad1b4c68cdf087d1c6b"
  echo "Accepted real director evidence: VERIFIED"
}
verify_prior
evidence="$(mktemp -d "$PWD/tmp/fp060-channel-assembly-checks-XXXXXXXX")"
echo "Qualification evidence: $evidence"
format_failed=0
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
focused_failed=0
regression_failed=0
typecheck_failed=0
lint_failed=0
if ! pnpm exec vitest run apps/worker/src/channel-narration-producer.test.ts \
  apps/worker/src/channel-scene-preview.test.ts \
  packages/ai/src/illustrated-visual-planning-v2.test.ts \
  packages/storage/src/channel-scene-artifacts.test.ts \
  packages/storage/src/channel-profiles.test.ts \
  2>&1 | tee "$evidence/focused.log"; then
  focused_failed=1
fi
if ! pnpm exec vitest run packages/schemas packages/storage packages/ai \
  packages/video packages/media packages/timeline packages/runtime \
  apps/studio/lib apps/worker/src 2>&1 | tee "$evidence/regression.log"; then
  regression_failed=1
fi
if ! pnpm typecheck 2>&1 | tee "$evidence/typecheck.log"; then
  typecheck_failed=1
fi
if ! pnpm lint 2>&1 | tee "$evidence/lint.log"; then
  lint_failed=1
fi
status() { if [ "$1" -eq 0 ]; then printf PASSED; else printf FAILED; fi; }
printf '\nFP-060 SLICE 9D4c SOURCE QUALIFICATION\n'
printf 'Formatting: %s\n' "$(status "$format_failed")"
printf 'Focused tests: %s\n' "$(status "$focused_failed")"
printf 'Regression: %s\n' "$(status "$regression_failed")"
printf 'Typecheck: %s\n' "$(status "$typecheck_failed")"
printf 'Lint: %s\n' "$(status "$lint_failed")"
if [ "$((format_failed + focused_failed + regression_failed + typecheck_failed + lint_failed))" -ne 0 ]; then
  echo "Isolated review: NOT STARTED"
  exit 1
fi
target="$(mktemp -d "$PWD/tmp/fp060-channel-assembly-XXXXXXXX")"
mkdir -m 700 "$target/approval-receipts"
openssl rand 32 > "$target/private-approval.key"
chmod 600 "$target/private-approval.key"
export FP060_ASSEMBLY_TARGET="$target"
echo "Private assembly evidence: $target"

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



echo "=== Restore qualified real scene database ==="
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U "$role" -d "$role" \
  < "$dump" > "$evidence/restore.log"
echo "=== Reauthenticate and assemble review manifest ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-video-assembly-smoke.ts --review 2>&1 | tee "$evidence/review.log"
echo "=== Recompute exact manifest in separate process ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-video-assembly-smoke.ts --recover-review 2>&1 | tee "$evidence/recovery.log"
python3 - "$target" "$evidence" <<'PY'
import hashlib, json, pathlib, sys
target, evidence = map(pathlib.Path, sys.argv[1:])
review = json.loads((target / "review.json").read_text())
manifest = review["manifest"]
digest = hashlib.sha256(json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
assert digest == review["sha256"]
records = [json.loads((evidence / f).read_text().splitlines()[-1])
           for f in ("review.log", "recovery.log")]
assert records[0]["pid"] != records[1]["pid"]
for record in records:
    assert record["status"] == "verified" and record["manifestSha256"] == digest
    assert record["frames"] == 768 and record["totalAudioSamples"] == 614400
    assert record["audioSamples"] + record["silenceSamples"] == 614400
    assert record["providerCalls"] == record["jobs"] == record["exports"] == 0
    assert record["scenes"] == record["assets"] == record["bindings"] == 1
    assert record["editorialApprovalIssued"] is False
    assert record["databaseScope"] == "isolated"
assert list((target / "approval-receipts").iterdir()) == []
(evidence / "review-manifest.json").write_text(json.dumps(review, indent=2) + "\n")
print("Review manifest digest:", digest)
print("Audio samples:", records[0]["audioSamples"])
print("End silence samples:", records[0]["silenceSamples"])
print("Independent verification: PASSED")
PY
cp "$result" "$evidence/director-result.json"
shasum -a 256 "$evidence/review-manifest.json" "$evidence/director-result.json"
docker rm -f "$container_id" >/dev/null
container_id=""
unset FP060_TEST_DATABASE_URL FP060_TEST_ROLE
verify_prior
git diff --check
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$head"
git fetch origin main </dev/null
test "$head" = "$(git rev-parse origin/main)"
printf '\nFP-060 SLICE 9D4c FINAL QUALIFICATION\n'
printf 'Commit: %s\nEvidence: %s\nPrivate assembly evidence: %s\n' "$head" "$evidence" "$target"
printf 'Source and synthetic multi-scene tests: PASSED\n'
printf 'Real single-scene review manifest: VERIFIED\n'
printf 'Separate process deterministic reconstruction: VERIFIED\n'
printf 'Approval boundary: VERIFIED WITH MOCK ADAPTERS\n'
printf 'Real editorial approval: NONE\n'
printf 'Provider calls: NONE\n'
printf 'New rendering: NONE\n'
printf 'Database migrations: NONE\n'
printf 'Production changes: NONE\n'
printf 'FP-060 SLICE 9D4c REVIEW ASSEMBLY QUALIFIED\n'
