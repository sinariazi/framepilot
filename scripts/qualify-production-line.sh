#!/usr/bin/env bash
# Engineering-only consolidated source gate; no per-video production use.
set -euo pipefail
cd "$(dirname "$0")/.."
test -z "$(git status --porcelain)"
test "$(git branch --show-current)" = main
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
# Reuse an existing private review without re-rendering the picture.
if [ "${1:-}" = "--audio-mastering-review" ]; then
  test "$#" -eq 2
  review="$(cd "$2" && pwd -P)"
  test -f "$review/review.mp4"
  test -f "$review/render-props.json"
  test -f "$review/review-source.json"
  for package in schemas cli worker; do
    pnpm --filter "@framepilot/$package" typecheck
    pnpm --filter "@framepilot/$package" lint
  done
  pnpm exec vitest run \
    packages/schemas/src/render-limits.test.ts \
    apps/cli/src/audio-mastering.test.ts \
    apps/cli/src/narrated-render.test.ts \
    apps/worker/src/process-supervisor.test.ts
  python3 -B -m unittest discover -s packages/video/python/tests -p 'test_audio_mastering.py'
  target="$(mktemp -d "$PWD/tmp/production-line-audio-XXXXXXXX")"
  echo "=== Master existing private video via canonical export adapter ==="
  REVIEW_DIR="$review" MASTER_DIR="$target" pnpm --filter @framepilot/cli exec tsx -e '
    import { readFileSync, writeFileSync } from "node:fs";
    import { createHash } from "node:crypto";
    import { resolve } from "node:path";
    import { findWorkspaceRoot, loadRuntimeConfig } from "@framepilot/runtime";
    import { VideoManifestSchema } from "@framepilot/schemas";
    import { masterNarratedExport } from "./src/audio-mastering.ts";
    const review=process.env.REVIEW_DIR!, target=process.env.MASTER_DIR!;
    const source=resolve(review,"review.mp4");
    const sha=(path:string)=>createHash("sha256").update(readFileSync(path)).digest("hex");
    const props=resolve(review,"render-props.json");
    const evidence=JSON.parse(readFileSync(resolve(review,"review-source.json"),"utf8"));
    if(evidence.scope!=="private-retained-production-line-review" || evidence.propsSha256!==sha(props) ||
      evidence.editorialApproval!==false || evidence.publicationAllowed!==false)
      throw Error("Private review evidence mismatch.");
    const manifest=VideoManifestSchema.parse(JSON.parse(readFileSync(props,"utf8")).manifest);
    const original=sha(source);
    const output=resolve(target,"review-mastered.mp4");
    const receipt=masterNarratedExport(findWorkspaceRoot(),source,output,manifest,loadRuntimeConfig());
    if(sha(source)!==original || sha(output)!==receipt.videoSha256)
      throw Error("Mastered or source file fingerprint mismatch.");
    const result={...receipt,sourceSha256:original,productionChanges:false,editorialApproval:false,publicationAllowed:false};
    writeFileSync(resolve(target,"mastering-receipt.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
    console.log(JSON.stringify(result,null,2));
  '
  ffmpeg -nostdin -v error -xerror -i "$target/review-mastered.mp4" -f null -
  git diff --check
  test -z "$(git status --porcelain)"
  echo "AUDIO MASTERING PRIVATE GATE PASSED: $(git rev-parse HEAD)"
  echo "Evidence: $target"
  echo "No new picture rendering, inference, production writes or deployment."
  open "$target"
  exit 0
fi
# Actual worker lifecycle on a disposable DB, not production.
if [ "${1:-}" = "--worker-mastering-review" ] || [ "${1:-}" = "--modular-mastering-review" ]; then
  worker_mode=standard
  if [ "$1" = "--modular-mastering-review" ]; then
    test "$#" -eq 1
    worker_mode=modular
    # Reuse the previously qualified short synthetic 64-scene fixture.
    # No automatic fallback to the 16-minute real-measured fixture.
    fixture="$PWD/data/cli/45e9f0f6-3aa5-412c-a8ef-c02468267978"
    if [ ! -f "$fixture/audio-manifests/4fc3610f4e12f4393a19d02486c33bd32dc6aac0c1499fc6fd14fd020acdd0a2.json" ] || [ ! -d "$fixture/fixture-assets/assets" ]; then
      echo "HOLD: retained short modular fixture unavailable; no rendering or test database started." >&2
      exit 2
    fi
  else
    test "$#" -eq 2
    review="$(cd "$2" && pwd -P)"
    test -f "$review/render-props.json"
    test -f "$review/review-source.json"
  fi
  python3 -B <<'PY'
import os, re, subprocess, tempfile
for path in [".", tempfile.gettempdir()]:
    disk = os.statvfs(path)
    free = disk.f_bavail * disk.f_frsize / 2**30
    print(f"{path}: {free:.2f} GiB free")
    assert free >= 30, "Worker qualification requires 20 GiB floor + 10 GiB scratch reserve."
swap = subprocess.check_output(["sysctl", "-n", "vm.swapusage"], text=True)
m = re.search(r"used\s*=\s*([\d.]+)([KMG])", swap)
assert m
used = float(m.group(1)) * {"K":1/1024, "M":1, "G":1024}[m.group(2)]
print(f"Swap used: {used:.2f} MiB")
assert used < 1024, "Memory pressure HOLD"
PY
  test "$(docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -At -c "SELECT count(*) FROM jobs WHERE status IN ('queued','running');")" = 0
  for package in schemas cli worker; do
    pnpm --filter "@framepilot/$package" typecheck
    pnpm --filter "@framepilot/$package" lint
  done
  browser="${REMOTION_BROWSER_EXECUTABLE:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
  test -x "$browser"
  if [ "$worker_mode" = modular ]; then
    target="$(mktemp -d "$PWD/tmp/fp059-modular-export-XXXXXXXX")"
  else
    target="$(mktemp -d "$PWD/tmp/production-line-worker-XXXXXXXX")"
  fi
  # Use only the already-installed exact database image. A fresh container,
  # anonymous volume and random loopback port cannot touch the live DB.
  image="$(docker inspect --format '{{.Image}}' framepilot-db-1)"
  docker image inspect "$image" >/dev/null
  name="framepilot-mastering-test-$(python3 -B -c 'import secrets; print(secrets.token_hex(8))')"
  password="$(python3 -B -c 'import secrets; print(secrets.token_hex(24))')"
  test_container=""
  cleanup() {
    if [ -n "$test_container" ]; then
      docker stop -t 5 "$test_container" >/dev/null 2>&1 || true
    fi
  }
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  test_container="$(docker run --detach --rm --pull=never --name "$name" \
    -p 127.0.0.1::5432 -e POSTGRES_USER=framepilot -e POSTGRES_DB=framepilot_test \
    -e POSTGRES_PASSWORD="$password" "$image")"
  ready=0
  for i in $(seq 1 60); do
    if docker exec "$test_container" pg_isready -h 127.0.0.1 -U framepilot -d framepilot_test >/dev/null 2>&1; then
      ready=1
      break
    fi
    sleep 1
  done
  test "$ready" = 1
  binding="$(docker port "$test_container" 5432/tcp)"
  port="${binding##*:}"
  case "$port" in ''|*[!0-9]*) exit 2 ;; esac
  test "$port" -gt 1024
  test "$port" -ne 5432
  test "$port" -ne 5433
  echo "=== Real $worker_mode worker mastering acceptance ==="
  if [ "$worker_mode" = modular ]; then
    FRAMEPILOT_MODULAR_EXPORT_TEST_DATABASE_URL="postgresql://framepilot:$password@127.0.0.1:$port/framepilot" \
      FRAMEPILOT_MODULAR_EXPORT_TARGET="$target" \
      REMOTION_BROWSER_EXECUTABLE="$browser" \
      caffeinate -i pnpm --filter @framepilot/worker exec tsx src/modular-render-export-smoke.ts
  else
    FRAMEPILOT_MASTERED_EXPORT_TEST_DATABASE_URL="postgresql://framepilot:$password@127.0.0.1:$port/framepilot" \
      REMOTION_BROWSER_EXECUTABLE="$browser" \
      caffeinate -i pnpm --filter @framepilot/worker exec tsx src/mastered-export-smoke.ts "$review" "$target"
  fi
  docker stop -t 5 "$test_container" >/dev/null
  test -z "$(docker ps -aq --filter "id=$test_container")"
  test_container=""
  git diff --check
  test -z "$(git status --porcelain)"
  echo "$(printf '%s' "$worker_mode" | tr '[:lower:]' '[:upper:]') WORKER MASTERING GATE PASSED: $(git rev-parse HEAD)"
  echo "Evidence: $target"
  echo "Disposable DB removed. No production data changes or new inference."
  open "$target"
  exit 0
fi
case "${1:-}" in
  "") retained=0; combined=0 ;;
  --retained-review) retained=1; combined=0 ;;
  --combined-visual-review) retained=1; combined=1 ;;
  *) echo "Usage: bash scripts/qualify-production-line.sh [--retained-review|--combined-visual-review|--audio-mastering-review <review-dir>|--worker-mastering-review <review-dir>|--modular-mastering-review]" >&2; exit 2 ;;
esac
test "$#" -le 1

if [ "$combined" = 1 ]; then
  echo "=== Qualify changed staging implementation ==="
  pnpm --filter @framepilot/worker typecheck
  pnpm --filter @framepilot/worker lint
else
  echo "=== Shared source qualification ==="
for package in schemas storage ai video cli worker studio; do
  pnpm --filter "@framepilot/$package" typecheck
done
for package in schemas storage video cli worker studio; do
  pnpm --filter "@framepilot/$package" lint
done
pnpm exec vitest run \
  packages/schemas/src/authored-motion-v2.test.ts \
  packages/schemas/src/authored-storyboard.test.ts \
  apps/worker/src/documentary-pacing.test.ts \
  apps/worker/src/regenerated-scene.test.ts \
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
  apps/worker/src/authored-motion.test.ts \
  packages/schemas/src/render-limits.test.ts \
  apps/cli/src/audio-mastering.test.ts \
  apps/cli/src/narrated-render.test.ts \
  apps/worker/src/process-supervisor.test.ts
python3 -B -m unittest discover -s packages/video/python/tests -p 'test_audio_mastering.py'
fi

if [ "$retained" = 1 ]; then
  echo "=== Read-only first-film retained-media gate ==="
  test "$(docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -At -c "SELECT count(*) FROM jobs WHERE status IN ('queued','running');")" = 0
  if [ "$combined" = 1 ]; then
    python3 -B <<'PY'
import os
import re
import subprocess
import tempfile
for path in [".", tempfile.gettempdir()]:
    disk = os.statvfs(path)
    free = disk.f_bavail * disk.f_frsize / 2**30
    print(f"{path}: {free:.2f} GiB free")
    assert free >= 30, "Combined review requires 20 GiB floor + 10 GiB scratch reserve."
swap = subprocess.check_output(["sysctl", "-n", "vm.swapusage"], text=True)
m = re.search(r"used\s*=\s*([\d.]+)([KMG])", swap)
assert m
used = float(m.group(1)) * {"K":1/1024, "M":1, "G":1024}[m.group(2)]
print(f"Swap used: {used:.2f} MiB")
assert used < 1024, "Memory pressure HOLD"
PY
  fi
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
  stage=()
  if [ "$combined" = 1 ]; then stage=(--stage-visual-review); fi
  pnpm --filter @framepilot/worker exec tsx src/authored-motion-preflight.ts \
    27d2ff07-2463-40e5-877d-72a9a189c09d \
    "$candidate/candidate.json" --production-line-review ${stage[@]+"${stage[@]}"} \
    | tee "$candidate/receipt.json"
  echo "Retained-media evidence: $candidate"

  if [ "$combined" = 1 ]; then
    target="$(python3 -B -c 'import json,sys; print(json.load(open(sys.argv[1]))["reviewDirectory"])' "$candidate/receipt.json")"
    python3 -B - "$target" <<'PY'
import hashlib
import json
import sys
from pathlib import Path
root = Path(sys.argv[1])
receipt = json.loads((root / "review-source.json").read_text())
props = root / "render-props.json"
manifest = json.loads(props.read_text())["manifest"]
assert receipt["scope"] == "private-retained-production-line-review"
assert receipt["sourceRevisionId"] == "27d2ff07-2463-40e5-877d-72a9a189c09d"
assert receipt["modelRequests"] == 0 and not receipt["productionChanges"]
assert not receipt["editorialApproval"] and not receipt["publicationAllowed"]
assert hashlib.sha256(props.read_bytes()).hexdigest() == receipt["propsSha256"]
assert len(manifest["scenes"]) == len(receipt["scenes"]) == 6
assert [e["scene"]["id"] for e in manifest["scenes"]] == ["authored-05","authored-17","authored-27","authored-31","authored-38","authored-47"]
assert manifest["durationInFrames"] == receipt["frames"] == 3885
for entry, scene in zip(manifest["scenes"], receipt["scenes"]):
    assert entry["scene"]["id"] == scene["sceneId"]
    assert entry["startFrame"] == scene["reviewStartFrame"]
    assert entry["durationInFrames"] == scene["frames"]
    assert entry["audioAssetId"] == scene["audioAssetId"]
    wav = root / "public/narration" / (scene["audioAssetId"] + ".wav")
    assert hashlib.sha256(wav.read_bytes()).hexdigest() == scene["audioSha256"]
print("Combined props, six original WAV bindings and exact scene order verified.")
PY
    test "$(docker exec framepilot-db-1 psql -X -U framepilot -d framepilot -At -c "SELECT count(*) FROM jobs WHERE status IN ('queued','running');")" = 0
    browser="${REMOTION_BROWSER_EXECUTABLE:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
    test -x "$browser"
    test ! -e "$target/review.mp4"
    echo "=== Render six-scene private review ==="
    caffeinate -i pnpm --filter @framepilot/video exec remotion render \
      src/entry.ts FramePilot "$target/review.mp4" \
      --props="$target/render-props.json" --public-dir="$target/public" \
      --browser-executable="$browser" --codec=h264 --audio-codec=aac \
      --pixel-format=yuv420p --concurrency=1 --disallow-parallel-encoding
    ffprobe -v error -show_streams -show_format -of json "$target/review.mp4" > "$target/ffprobe.json"
    REVIEW_DIR="$target" pnpm --filter @framepilot/cli exec tsx -e '
      import { readFileSync } from "node:fs";
      import { resolve } from "node:path";
      import { verifyNarratedProbe } from "./src/narrated-render.ts";
      const root=process.env.REVIEW_DIR!;
      const manifest=JSON.parse(readFileSync(resolve(root,"render-props.json"),"utf8")).manifest;
      const probe=JSON.parse(readFileSync(resolve(root,"ffprobe.json"),"utf8"));
      console.log(JSON.stringify(verifyNarratedProbe(probe,manifest),null,2));
    ' | tee "$target/media-verification.json"
    ffmpeg -nostdin -v error -xerror -i "$target/review.mp4" -f null -
    ffmpeg -nostdin -hide_banner -i "$target/review.mp4" -vn \
      -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null - \
      > "$target/loudness.log" 2>&1
    echo "=== Combined private review ==="
    echo "Evidence: $target"
    echo "Video: $target/review.mp4"
    echo "Loudness: $target/loudness.log (measurement only, original export unchanged)"
    df -h .
    sysctl vm.swapusage
    open "$target"
  fi
fi

git diff --check
test -z "$(git status --porcelain)"
if [ "$combined" = 1 ]; then
  echo "COMBINED PRIVATE RENDER GATE PASSED: $(git rev-parse HEAD)"
  echo "No deployment, new inference or production changes. Editorial review pending."
else
  echo "SHARED SOURCE GATE PASSED: $(git rev-parse HEAD)"
  echo "No deployment, new inference, rendering or production changes."
fi
echo "This gate is not full release or editorial approval."
