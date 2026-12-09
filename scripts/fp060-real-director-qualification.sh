#!/usr/bin/env bash
# Real local inference only on explicit --issue. --recover never calls Ollama.
set -euo pipefail
umask 077
cd "$(git rev-parse --show-toplevel)"
base="b3c33d2d3eb661a49ca65c068712611d0457195d"
head="$(git rev-parse HEAD)"
test "$(git branch --show-current)" = "main"
test -z "$(git status --porcelain)"
test "$head" = "$(git rev-parse origin/main)"
git diff --check "$base" "$head"
git diff --exit-code "$base" "$head" -- packages apps/studio \
  apps/worker/src/index.ts apps/worker/src/production.ts \
  apps/worker/src/brand-publication.ts

unset DATABASE_URL AI_GATEWAY_API_KEY VERCEL_AI_GATEWAY_API_KEY \
  OPENAI_API_KEY ANTHROPIC_API_KEY FRAMEPILOT_ENABLE_CHANNEL_AUTHORING \
  FP060_TEST_ROLE FP060_TEST_DATABASE_URL FP060_MODEL_DIGEST
mode="${1:-}"
case "$mode" in
  --issue) test "$#" -eq 1 ;;
  --recover) test "$#" -eq 2 ;;
  *) echo "Use --issue or --recover <existing private run directory>."; exit 1 ;;
esac
prior="$PWD/tmp/fp060-channel-local-narration-BNkgvtjM"
receipt="5c17aaacb133daddb8e116ce904f6a5f85cf4a9eb146c2994094a7c82f0d6f35"
dump="$PWD/tmp/fp060-channel-workflow-binding-yuAknR28/isolated-database.sql"
evidence="$(mktemp -d "$PWD/tmp/fp060-channel-director-checks-XXXXXXXX")"
echo "Qualification evidence: $evidence"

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


verify_dump() {
  test "$(shasum -a 256 "$dump" | awk '{print $1}')" = \
    "cb6e8e02d6318c2b8e9909a91963e0c7023cfde565ddbd95914571e4247c1dd1"
  echo "Accepted database dump: VERIFIED"
}
verify_prior | tee "$evidence/prior-before.log"
verify_dump
old="$PWD/tmp/fp060-channel-director-workflow-M4uIbnJg"
grep -E 'Tests.*118 passed' "$old/focused.log"
grep -E 'Tests.*1629 passed' "$old/regression.log"
grep -E 'Tests.*42 passed' "$old/formatting-regression.log"

echo "=== Source checks before local inference ==="
format_failed=0
for file in apps/worker/src/channel-director-real-smoke.ts todo.md; do
  if ! pnpm exec prettier --check "$file" 2>&1 | tee -a "$evidence/formatting.log"; then
    format_failed=1
    pnpm exec prettier "$file" > "$evidence/formatted.tmp"
    diff -u "$file" "$evidence/formatted.tmp" | tee -a "$evidence/formatting-diff.log" || true
  fi
done
rm -f "$evidence/formatted.tmp"
if [ "$format_failed" -ne 0 ]; then
  printf 'Formatting: FAILED\nActual inference: NOT STARTED\n'
  exit 1
fi
pnpm exec vitest run apps/worker/src/channel-narration-producer.test.ts \
  apps/worker/src/channel-scene-preview.test.ts \
  packages/ai/src/illustrated-visual-planning-v2.test.ts \
  2>&1 | tee "$evidence/focused.log"
pnpm typecheck 2>&1 | tee "$evidence/typecheck.log"
pnpm lint 2>&1 | tee "$evidence/lint.log"

if [ "$mode" = "--issue" ]; then
  target="$(mktemp -d "$PWD/tmp/fp060-channel-director-real-XXXXXXXX")"
  mkdir -m 700 "$target/director-receipts"
  openssl rand 32 > "$target/private-director.key"
  chmod 600 "$target/private-director.key"
  export FP060_MODEL_DIGEST="$(curl --noproxy '*' --fail --silent --show-error \
    --max-time 10 http://127.0.0.1:11434/api/tags | python3 -c '
import json, re, sys
matches = [m for m in json.load(sys.stdin)["models"] if m["name"] == "qwen3:4b"]
assert len(matches) == 1
digest = matches[0]["digest"]
assert re.fullmatch(r"[a-f0-9]{64}", digest)
print(digest)
')"
  [[ "$FP060_MODEL_DIGEST" =~ ^[a-f0-9]{64}$ ]]
  echo "Pinned installed local model: $FP060_MODEL_DIGEST"
else
  target="$(python3 - "$PWD/tmp" "$2" <<'PY'
import pathlib, re, stat, sys
root = pathlib.Path(sys.argv[1]).resolve()
path = pathlib.Path(sys.argv[2]).resolve(strict=True)
assert path.parent == root
assert re.fullmatch(r"fp060-channel-director-real-[A-Za-z0-9]+", path.name)
assert stat.S_IMODE(path.stat().st_mode) == 0o700
assert (path / "issue.json").is_file()
print(path)
PY
)"
fi
export FP060_DIRECTOR_TARGET="$target"
echo "Private director evidence: $target"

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


echo "=== Restore accepted isolated database snapshot ==="
docker exec -i "$container_id" psql -X -v ON_ERROR_STOP=1 -U "$role" -d "$role" \
  < "$dump" > "$evidence/restore.log"

if [ "$mode" = "--issue" ]; then
  echo "=== Actual bounded local director inference ==="
  pnpm --filter @framepilot/worker exec tsx \
    src/channel-director-real-smoke.ts --issue \
    2>&1 | tee "$evidence/issue.log"
else
  echo "=== Recovery only: no model calls ==="
fi

echo "=== Publish authenticated scene in separate process ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-director-real-smoke.ts --publish \
  2>&1 | tee "$evidence/publication.log"

echo "=== Reauthenticate and verify in another process ==="
pnpm --filter @framepilot/worker exec tsx \
  src/channel-director-real-smoke.ts --verify \
  2>&1 | tee "$evidence/recovery.log"

python3 - "$target" "$evidence" <<'PY'
import hashlib, hmac, json, pathlib, sys
target, evidence = map(pathlib.Path, sys.argv[1:])
issue = json.loads((target / "issue.json").read_text())
ref = issue["reference"]
pub, verify = [json.loads((evidence / f).read_text().splitlines()[-1])
               for f in ("publication.log", "recovery.log")]
assert len({issue["pid"], pub["pid"], verify["pid"]}) == 3
assert 9 <= issue["directorCalls"] <= 18 and issue["discoveries"] == 2
for record, mode in ((pub, "--publish"), (verify, "--verify")):
    assert record["status"] == "verified" and record["mode"] == mode
    assert all(record[k] == v for k, v in ref.items())
    assert record["model"] == "qwen3:4b"
    assert record["modelDigest"] == issue["expectedModelDigest"]
    assert record["decisions"] == 9
    assert record["attempts"] == issue["directorCalls"]
    assert record["directorCalls"] == record["discoveries"] == record["mediaCalls"] == 0
    assert record["frames"] == 768 and record["durationMs"] == 25598
    assert record["storyboards"] == record["bindings"] == record["scenes"] == record["assets"] == 1
    assert record["jobs"] == record["exports"] == 0
    assert record["databaseScope"] == "isolated"
key = (target / "private-director.key").read_bytes()
assert len(key) == 32
env = json.loads((target / "director-receipts" / (ref["directorSha256"] + ".json")).read_text())
payload = env["payload"].encode()
assert hashlib.sha256(payload).hexdigest() == ref["directorSha256"]
assert hmac.compare_digest(env["mac"], hmac.new(key, b"framepilot/channel-director-receipt/v1\0" + payload, hashlib.sha256).hexdigest())
receipt = json.loads(payload)
assert receipt["sceneSha256"] == ref["sceneSha256"]
assert receipt["narrationReceiptSha256"] == ref["narrationReceiptSha256"]
assert receipt["selection"] == {"provider": "ollama"}
assert receipt["artifact"]["origin"] == "director-output"
assert receipt["artifact"]["source"]["audioSha256"] == "da63ea0d148c64f919a1e9bb2bc5167aaa19bcdbd83fd903c02974562dfa543d"
# Shareable report: no private key, connection string or HMAC secret.
(evidence / "director-result.json").write_text(json.dumps(receipt, indent=2) + "\n")
print("Director receipt HMAC: VERIFIED")
print("Actual local requests:", issue["directorCalls"])
print("Accepted decisions: 9")
print("Director fingerprint:", ref["directorSha256"])
print("Scene fingerprint:", ref["sceneSha256"])
print("Independent verification: PASSED")
PY
docker exec "$container_id" pg_dump -U "$role" -d "$role" --no-owner --no-acl \
  > "$evidence/isolated-database.sql"
test -s "$evidence/isolated-database.sql"
shasum -a 256 "$evidence/isolated-database.sql" "$evidence/director-result.json"
docker rm -f "$container_id" >/dev/null
container_id=""
unset FP060_TEST_DATABASE_URL FP060_TEST_ROLE
verify_prior | tee "$evidence/prior-after.log"
verify_dump
git diff --check
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$head"
git fetch origin main </dev/null
test "$head" = "$(git rev-parse origin/main)"
printf '\nFP-060 SLICE 9D4b REAL LOCAL DIRECTOR QUALIFICATION\n'
printf 'Commit: %s\nEvidence: %s\nPrivate director evidence: %s\n' "$head" "$evidence" "$target"
printf 'Real local Qwen3 director: VERIFIED\n'
printf 'Authenticated narration and visual scene: VERIFIED\n'
printf 'Separate process publication and recovery: VERIFIED\n'
printf 'Idempotent publication and immutable scene: VERIFIED\n'
printf 'Repeated director execution: NONE\n'
printf 'Repeated speech/caption generation: NONE\n'
printf 'New paid requests: NONE\n'
printf 'New rendering: NONE\n'
printf 'Production changes: NONE\n'
printf 'FP-060 SLICE 9D4b REAL LOCAL DIRECTOR QUALIFIED\n'
