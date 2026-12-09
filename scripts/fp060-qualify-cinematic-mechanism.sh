#!/usr/bin/env bash
# Private offline qualification. Run from the repository root.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"

echo "=== Qualify cinematic mechanism renderer ==="
files=(
  docs/fp060-visual-coverage-review.md
  packages/video/src/CinematicMechanismWorld.tsx
  packages/video/src/cinematic-mechanism-world.test.ts
  packages/video/src/SystemWorkspace.tsx
  packages/video/src/channel-semantic-preview-entry.tsx
  examples/qualification/fp060-mechanism-fixture.json
)
pnpm exec prettier --write "${files[@]}"
pnpm format:check
pnpm --filter @framepilot/video typecheck
pnpm --filter @framepilot/video lint
pnpm exec vitest run \
  packages/video/src/cinematic-mechanism-world.test.ts \
  packages/video/src/mechanism-world.test.ts \
  packages/video/src/cinematic-props.test.ts \
  packages/video/src/channel-cinematic.test.ts \
  packages/video/src/channel-semantic-visual-frame.test.ts \
  packages/video/src/channel-editorial-benchmark-frame.test.ts
git diff --check
if ! git diff --quiet; then
  git add "${files[@]}"
  git commit -m "style(fp060): qualify persistent cinematic mechanism preview"
  git push origin main
fi
test -z "$(git status --porcelain)"

mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/fp060-cinematic-mechanism-preview-XXXXXX")"
export target
python3 <<'PY'
import os
import json
import hashlib
from pathlib import Path

root = Path.cwd()
target = Path(os.environ["target"])

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

profile = json.loads(
    (root / "examples/channel-systems-of-tomorrow-cinematic.json").read_text()
)
fixture = json.loads(
    (root / "examples/qualification/fp060-mechanism-fixture.json").read_text()
)
fixture.update({
    "profile": profile,
    "reference": {
        "presetId": profile["theme"]["id"],
        "presetVersion": profile["revision"],
    },
    "format": {"width": 1920, "height": 1080, "fps": 30},
    "captionMode": "burned-in",
})
(target / "fixture-props.json").write_text(json.dumps(fixture, indent=2) + "\n")
fixture["format"] = {"width": 1080, "height": 1920, "fps": 30}
(target / "fixture-portrait-props.json").write_text(json.dumps(fixture, indent=2) + "\n")

pilot = root / "tmp/fp060-editorial-video-ZCxqgNNU-gpt-5-mini-pilot"
candidates = list(pilot.rglob("*.json"))
candidates.append(root / "tmp/fp060-gpt-5-mini-pilot-ZCxqgNNU-props.json")
hashes = [
    "ba26ec8d22748d0daf4225c01fbab5223192db25553bac5a6e288d2223007201",
    "5354e1d73fcec76baa6e9b528337d4486e4eb8b6a8a87d9bcb2b4fd91e8b9879",
]
required = {"profile", "reference", "source", "plan", "format"}
selected = next((
    path for digest in hashes for path in candidates
    if path.is_file() and sha(path) == digest
    and required.issubset(json.loads(path.read_text()))
), None)
assert selected is not None, "Exact retained GPT-5 mini properties not found."
(target / "retained-props.json").write_bytes(selected.read_bytes())

original_dir = root / "tmp/fp060-state-directed-preview-ZCxqgNNU"
expected = "34ecad7e22e715d3beba84545b4f8f08e7f77da8ff0b789d9563b982aa5f24bc"
original = next((
    path for path in original_dir.rglob("*.mp4") if sha(path) == expected
), None)
assert original is not None, "Verified comparison video not found."
(target / "original-video-path.txt").write_text(str(original))
print("Retained properties:", selected)
print("Retained SHA-256:", sha(selected))
baseline = root / "tmp/fp060-mechanism-preview-JCVDfX"
for name, expected_hash in [
    ("mechanism-fixture.mp4", "4afefb8af027bb4f436c8618f89dffb857cef165a47cfb22e8910e4ea6b9b2a4"),
    ("retained-with-narration.mp4", "d1c025e838471ee09fd76a55014c8be2b3aac74b84d70fa6879e4cfb3903b417"),
]:
    assert sha(baseline / name) == expected_hash, "Prior prototype evidence changed."
print("Original cinematic and prototype videos: VERIFIED")
print("Evidence directory:", target)
PY

render() {
  pnpm --filter @framepilot/video exec remotion render \
    src/channel-semantic-preview-entry.tsx \
    FramePilotChannelCinematicMechanismPreview "$target/$1" \
    --props="$target/$2" --codec=h264 --pixel-format=yuv420p \
    --concurrency=1 --disallow-parallel-encoding --muted
}
echo "=== Render authored multi-participant fixture ==="
render mechanism-fixture.mp4 fixture-props.json
echo "=== Render portrait fixture ==="
render mechanism-fixture-portrait.mp4 fixture-portrait-props.json
echo "=== Render retained GPT-5 mini plan ==="
render retained-silent.mp4 retained-props.json

original="$(cat "$target/original-video-path.txt")"
ffmpeg -v error -n -i "$target/retained-silent.mp4" -i "$original" \
  -map 0:v:0 -map 1:a:0 -c copy -movflags +faststart \
  "$target/retained-with-narration.mp4"
audio_hash() {
  ffmpeg -v error -i "$1" -map 0:a:0 -c copy -f hash -hash sha256 -
}
test "$(audio_hash "$original")" = "$(audio_hash "$target/retained-with-narration.mp4")"
echo "Original audio stream: IDENTICAL"

python3 <<'PY'
import os
import json
import hashlib
import subprocess
from pathlib import Path

target = Path(os.environ["target"])

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def inspect(name, expected_frames, audio, width=1920, height=1080):
    path = target / name
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_streams", "-of", "json", str(path),
    ]))
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    assert video["width"] == width and video["height"] == height
    assert video["avg_frame_rate"] == "30/1"
    assert int(video["nb_frames"]) == expected_frames
    assert any(s["codec_type"] == "audio" for s in probe["streams"]) == audio
    return {
        "file": name, "sha256": sha(path), "frames": expected_frames,
        "durationSec": expected_frames / 30, "hasAudio": audio, "probe": probe,
    }

report = {
    "status": "private-preview-review-required",
    "renderer": "cinematic-mechanism-world-v1",
    "commit": subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
    "retainedPropsSha256": sha(target / "retained-props.json"),
    "fixture": inspect("mechanism-fixture.mp4", 720, False),
    "portraitFixture": inspect("mechanism-fixture-portrait.mp4", 720, False, 1080, 1920),
    "retainedPilot": inspect("retained-with-narration.mp4", 708, True),
    "retainedAudioIdentical": True,
    "newHostedRequests": 0,
    "newInferenceCostUsd": 0,
    "productionChanges": False,
    "editorialApproval": False,
}
assert report["fixture"]["sha256"] != "4afefb8af027bb4f436c8618f89dffb857cef165a47cfb22e8910e4ea6b9b2a4"
assert report["retainedPilot"]["sha256"] not in {
    "d1c025e838471ee09fd76a55014c8be2b3aac74b84d70fa6879e4cfb3903b417",
    "34ecad7e22e715d3beba84545b4f8f08e7f77da8ff0b789d9563b982aa5f24bc",
}
with (target / "verification.json").open("x") as f:
    json.dump(report, f, indent=2)
    f.write("\n")
print(json.dumps(report, indent=2))
PY

git diff --check
test -z "$(git status --porcelain)"
printf '\nFP-060 CINEMATIC MULTI-PARTICIPANT PREVIEW RENDERED\n'
printf 'Formatting, typecheck, lint and focused regression: PASSED\n'
printf 'Original narration: IDENTICAL\n'
printf 'Original AI plan: PRESERVED\n'
printf 'New inference cost: USD 0.00\n'
printf 'Production changes: NONE\n'
printf 'Evidence: %s\n' "$target"
printf 'Next: EDITORIAL VISUAL REVIEW\n'
if command -v open >/dev/null 2>&1; then
  open "$target"
fi
