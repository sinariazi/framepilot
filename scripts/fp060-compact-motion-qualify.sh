#!/usr/bin/env bash
# Focused source and isolated fixture database checks only; no build or deployment.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
branch="feat/fp060-private-auto-production"
test "$(git branch --show-current)" = "$branch"
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$branch")"
test "$(docker context show)" = "desktop-linux"
test -z "${DOCKER_HOST:-}"
test -z "${DOCKER_CONTEXT:-}"
target="$(mktemp -d "$PWD/tmp/fp060-compact-motion-qualification-XXXXXXXX")"
echo "Evidence: $target"
snapshot() {
  docker inspect --format '{{.Name}} {{.Id}} {{.Image}} {{.State.Running}} {{.State.StartedAt}}' \
    framepilot-studio-1 framepilot-worker-1 framepilot-db-1
}
snapshot > "$target/runtime-before.txt"
phase="format"
finish() {
  result=$?
  trap - EXIT
  set +e
  snapshot > "$target/runtime-after.txt" || result=1
  diff -u "$target/runtime-before.txt" "$target/runtime-after.txt" || result=1
  echo "Exit status: $result"
  echo "Last phase: $phase"
  echo "New inference, rendering, deployment requested: NONE"
  echo "Evidence: $target"
  exit "$result"
}
trap finish EXIT
files=(
  packages/ai/src/narration-choreography.ts
  packages/ai/src/narration-choreography.test.ts
  apps/worker/src/measured-choreography.ts
  apps/worker/src/measured-choreography.test.ts
  apps/worker/src/production.ts
  packages/storage/src/workflow.ts
  packages/storage/src/automatic-private-export-smoke.ts
)
pnpm exec prettier --write "${files[@]}"
pnpm exec prettier --check "${files[@]}"
git diff --check
git add "${files[@]}"
if ! git diff --cached --quiet; then
  git commit -m "style(fp060): format compact motion and automatic resume corrections"
  git push origin "$branch"
fi
test -z "$(git status --porcelain)"
phase="focused-regression"
pnpm exec vitest run \
  packages/ai/src/narration-choreography.test.ts \
  apps/worker/src/measured-choreography.test.ts \
  apps/worker/src/automatic-narration-recovery.test.ts \
  packages/storage/src/automatic-private-export.test.ts \
  2>&1 | tee "$target/regression.log"
phase="typecheck"
pnpm typecheck 2>&1 | tee "$target/typecheck.log"
phase="lint"
pnpm lint 2>&1 | tee "$target/lint.log"
phase="isolated-database"
pnpm --filter @framepilot/storage exec tsx src/automatic-private-export-smoke.ts \
  2>&1 | tee "$target/database-smoke.log"
git diff --check
test -z "$(git status --porcelain)"
git rev-parse HEAD | tee "$target/qualified-source.txt"
phase="qualified"
echo "FP-060 COMPACT CHOREOGRAPHY AND AUTOMATIC RESUME SOURCE QUALIFIED"
