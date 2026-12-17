#!/usr/bin/env bash
# Engineering-only consolidated source gate; no per-video production use.
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)"
test "$(git branch --show-current)" = main
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
case "${1:-}" in
  "") retained=0 ;;
  --retained-review) retained=1 ;;
  *) echo "Usage: bash scripts/qualify-production-line.sh [--retained-review]" >&2; exit 2 ;;
esac
test "$#" -le 1

echo "=== Shared source qualification ==="
for package in schemas storage ai video worker studio; do
  pnpm --filter "@framepilot/$package" typecheck
done
for package in schemas storage video worker studio; do
  pnpm --filter "@framepilot/$package" lint
done
pnpm exec vitest run \
  packages/schemas/src/authored-motion-v2.test.ts \
  packages/video/src/state-sequence-portability.test.ts \
  packages/video/src/comparison-portability.test.ts \
  packages/video/src/evidence-panel-portability.test.ts \
  packages/video/src/flow-portability.test.ts \
  packages/video/src/routed-flow-portability.test.ts \
  packages/video/src/commit-redelivery-visual.test.ts \
  packages/video/src/retry-timing-visual.test.ts \
  packages/video/src/queue-buffering-visual.test.ts \
  packages/video/src/conceptual-architecture-diagram.test.ts \
  packages/video/src/object-animation-visual.test.ts \
  apps/worker/src/authored-motion.test.ts

if [ "$retained" = 1 ]; then
  echo "=== Read-only first-film retained-media gate ==="
  test "$(docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -At -c "SELECT count(*) FROM jobs WHERE status IN ('queued','running');")" = 0
  candidate="$(mktemp -d "$PWD/tmp/production-line-review-XXXXXXXX")"
  python3 -B - "$candidate" <<'PY'
import json
import sys
from pathlib import Path
base = Path("content/systems-of-tomorrow")
design = json.loads((base / "message-queues-visuals.json").read_text())
assert design["schemaVersion"] == 1
assert design["source"] == "message-queues-authored-v2.json"
film = json.loads((base / design["source"]).read_text())
scenes = film["authoredStoryboard"]["scenes"]
assert len(scenes) == 48
assert design["scenes"]
assert len({item["sceneId"] for item in design["scenes"]}) == len(design["scenes"])
for item in design["scenes"]:
    scene = next(s for s in scenes if s["id"] == item["sceneId"])
    assert "conceptualDetail" not in scene
    assert item["conceptualDetail"]["kind"] in {"state-sequence-v1", "comparison-v1", "comparison-v2", "flow-v1", "flow-v2"}
    scene["conceptualDetail"] = item["conceptualDetail"]
(Path(sys.argv[1]) / "candidate.json").write_text(json.dumps(film, indent=2) + "\n")
PY
  pnpm --filter @framepilot/worker exec tsx src/authored-motion-preflight.ts \
    27d2ff07-2463-40e5-877d-72a9a189c09d \
    "$candidate/candidate.json" --production-line-review \
    | tee "$candidate/receipt.json"
  echo "Retained-media evidence: $candidate"
fi

git diff --check
test -z "$(git status --porcelain)"
echo "SHARED SOURCE GATE PASSED: $(git rev-parse HEAD)"
echo "No deployment, new inference, rendering or production changes."
echo "This gate is not full release or editorial approval."
