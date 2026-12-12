#!/usr/bin/env bash
# Read-only runtime replay and source qualification. Never deploy or infer.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
root="$PWD"
branch="feat/fp060-private-auto-production"
evidence="$root/tmp/fp060-auto-media-diagnostic-ve2yc72t"
replay="$root/scripts/fp060-auto-media-replay.mjs"
worker="sha256:bea2ff8c03516d67d8bd5512fcbd1b86545f910b964caeda6f46fb9b1e946a51"
test "$(git branch --show-current)" = "$branch"
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$branch")"
git merge-base --is-ancestor 0037cd436991297ec7e59c5ce7955f9ef26d4a3c HEAD
test "$(docker context show)" = "desktop-linux"
test -z "${DOCKER_HOST:-}"
test -z "${DOCKER_CONTEXT:-}"
test -f "$evidence/original-storyboard.json"
test -f "$evidence/media-checkpoints.json"
test -f "$evidence/runtime.txt"
test -f "$replay"
target="$(mktemp -d "$root/tmp/fp060-auto-media-correction-XXXXXXXX")"
echo "Evidence: $target"
snapshot() {
  docker inspect --format '{{.Name}} {{.Image}} {{.State.Running}}' \
    framepilot-studio-1 framepilot-worker-1 framepilot-db-1
}
fingerprints() {
  shasum -a 256 "$evidence/original-storyboard.json" \
    "$evidence/media-checkpoints.json" "$evidence/runtime.txt"
}
snapshot > "$target/runtime-before.txt"
diff -u "$evidence/runtime.txt" "$target/runtime-before.txt"
fingerprints > "$target/evidence-before.txt"
phase="syntax"
finish() {
  result=$?
  trap - EXIT
  set +e
  snapshot > "$target/runtime-after.txt" || result=1
  diff -u "$target/runtime-before.txt" "$target/runtime-after.txt" || result=1
  fingerprints > "$target/evidence-after.txt" || result=1
  diff -u "$target/evidence-before.txt" "$target/evidence-after.txt" || result=1
  printf '\n=== FP-060 OFFLINE MEDIA QUALIFICATION ===\n'
  echo "Exit status: $result"
  echo "Last phase: $phase"
  echo "New inference requested: NONE"
  echo "New rendering requested: NONE"
  echo "Production deployment requested: NONE"
  echo "Evidence: $target"
  exit "$result"
}
trap finish EXIT
echo "=== Syntax check committed replay ==="
node --check "$replay"
echo "=== Reproduce failure in deployed Worker image ==="
phase="deployed-replay"
docker run --rm -i --pull never --network none --memory 1g \
  --workdir /app/apps/worker \
  --mount "type=bind,src=$evidence,dst=/evidence,readonly" \
  --env FP060_EVIDENCE=/evidence \
  --env FP060_EXPECT=deployed \
  --entrypoint node "$worker" \
  --import tsx --input-type=module < "$replay" \
  2>&1 | tee "$target/deployed-replay.log"
echo "=== Verify corrected source implementation ==="
phase="corrected-replay"
(
  cd "$root/apps/worker"
  FP060_EVIDENCE="$evidence" FP060_EXPECT=corrected \
    node --import tsx --input-type=module < "$replay"
) 2>&1 | tee "$target/corrected-replay.log"
echo "=== Format changed source files ==="
phase="format"
files=(
  packages/schemas/src/diagram-objects.ts
  packages/ai/src/generation.ts
  packages/ai/src/generation.test.ts
  packages/ai/src/prompts.ts
  apps/worker/src/measured-choreography.ts
  apps/worker/src/measured-choreography.test.ts
  apps/worker/src/production.ts
  scripts/fp060-auto-media-replay.mjs
)
pnpm exec prettier --write "${files[@]}" 2>&1 | tee "$target/format.log"
pnpm exec prettier --check "${files[@]}"
echo "=== Focused regression tests ==="
phase="regression"
pnpm exec vitest run \
  packages/schemas/src/diagram-objects.test.ts \
  packages/ai/src/generation.test.ts \
  packages/ai/src/narration-choreography.test.ts \
  apps/worker/src/measured-choreography.test.ts \
  packages/storage/src/automatic-private-export.test.ts \
  2>&1 | tee "$target/regression.log"
echo "=== Static verification ==="
phase="typecheck"
pnpm typecheck 2>&1 | tee "$target/typecheck.log"
phase="lint"
pnpm lint 2>&1 | tee "$target/lint.log"
git diff --check
phase="format-commit"
git add "${files[@]}"
if ! git diff --cached --quiet; then
  git commit -m "style(fp060): format automatic media recovery corrections and replay"
  git push origin "$branch"
fi
test -z "$(git status --porcelain)"
git rev-parse HEAD | tee "$target/qualified-source.txt"
phase="qualified"
df -h .
sysctl vm.swapusage
echo "FP-060 OFFLINE MEDIA CORRECTION QUALIFIED"
