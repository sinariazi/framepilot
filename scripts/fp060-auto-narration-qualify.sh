#!/usr/bin/env bash
# Qualify measured recovery on source and isolated fixture database only.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
root="$PWD"
branch="feat/fp060-private-auto-production"
previous="$root/tmp/fp060-auto-media-correction-ITYe2xHu"
original="$root/tmp/fp060-auto-media-diagnostic-ve2yc72t"
test "$(git branch --show-current)" = "$branch"
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$branch")"
git merge-base --is-ancestor 0c42d6b23e4ff7a5e3248d7c4a93a56be4bbbd46 HEAD
test "$(docker context show)" = "desktop-linux"
test -z "${DOCKER_HOST:-}"
test -z "${DOCKER_CONTEXT:-}"
test "$(cat "$previous/qualified-source.txt")" = "e2c2d62f63103790137c174689309e31b30172bc"
target="$(mktemp -d "$root/tmp/fp060-auto-narration-qualification-XXXXXXXX")"
echo "Evidence: $target"
snapshot() {
  docker inspect --format '{{.Name}} {{.Image}} {{.State.Running}}' \
    framepilot-studio-1 framepilot-worker-1 framepilot-db-1
}
fingerprints() {
  shasum -a 256 "$original/original-storyboard.json" \
    "$original/media-checkpoints.json" "$original/runtime.txt"
}
snapshot > "$target/runtime-before.txt"
diff -u "$previous/runtime-after.txt" "$target/runtime-before.txt"
fingerprints > "$target/evidence-before.txt"
phase="format"
finish() {
  result=$?
  trap - EXIT
  set +e
  snapshot > "$target/runtime-after.txt" || result=1
  diff -u "$target/runtime-before.txt" "$target/runtime-after.txt" || result=1
  fingerprints > "$target/evidence-after.txt" || result=1
  diff -u "$target/evidence-before.txt" "$target/evidence-after.txt" || result=1
  printf '\n=== FP-060 MEASURED NARRATION QUALIFICATION ===\n'
  echo "Exit status: $result"
  echo "Last phase: $phase"
  echo "New real inference requested: NONE"
  echo "New audio synthesis requested: NONE"
  echo "New rendering requested: NONE"
  echo "Production deployment requested: NONE"
  echo "Evidence: $target"
  exit "$result"
}
trap finish EXIT
files=(
  apps/worker/src/automatic-narration-recovery.ts
  apps/worker/src/automatic-narration-recovery.test.ts
  apps/worker/src/automatic-narration-preparation.ts
  apps/worker/src/production.ts
  packages/storage/src/automatic-private-export.ts
  packages/storage/src/automatic-private-export.test.ts
  packages/storage/src/automatic-private-export-smoke.ts
  packages/storage/src/workflow.ts
  packages/storage/src/index.ts
)
echo "=== Format new recovery code ==="
pnpm exec prettier --write "${files[@]}" 2>&1 | tee "$target/format.log"
pnpm exec prettier --check "${files[@]}"
git diff --check
git add "${files[@]}"
if ! git diff --cached --quiet; then
  git commit -m "style(fp060): format measured narration recovery"
  git push origin "$branch"
fi
test -z "$(git status --porcelain)"
echo "=== Focused regression tests ==="
phase="regression"
pnpm exec vitest run \
  packages/schemas/src/diagram-objects.test.ts \
  packages/ai/src/generation.test.ts \
  packages/ai/src/narration-choreography.test.ts \
  apps/worker/src/measured-choreography.test.ts \
  apps/worker/src/automatic-narration-recovery.test.ts \
  packages/storage/src/automatic-private-export.test.ts \
  2>&1 | tee "$target/regression.log"
echo "=== Static verification ==="
phase="typecheck"
pnpm typecheck 2>&1 | tee "$target/typecheck.log"
phase="lint"
pnpm lint 2>&1 | tee "$target/lint.log"
echo "=== Isolated PostgreSQL transition smoke (framepilot_test only) ==="
phase="test-database"
pnpm --filter @framepilot/storage exec tsx src/automatic-private-export-smoke.ts \
  2>&1 | tee "$target/database-smoke.log"
git diff --check
test -z "$(git status --porcelain)"
git rev-parse HEAD | tee "$target/qualified-source.txt"
phase="qualified"
df -h .
sysctl vm.swapusage
echo "FP-060 MEASURED NARRATION SOURCE QUALIFIED"
