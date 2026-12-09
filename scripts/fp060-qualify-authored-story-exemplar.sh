#!/usr/bin/env bash
# Private authored reference only; no provider calls, TTS, master or deployment.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"

files=(
  examples/qualification/fp060-authored-story-exemplar.json
  packages/video/src/StoryExemplar.tsx
  packages/video/src/story-exemplar.test.ts
  packages/video/src/CinematicMechanismWorld.tsx
  packages/video/src/channel-semantic-preview-entry.tsx
)
pnpm exec prettier --write "${files[@]}"
pnpm format:check
pnpm --filter @framepilot/video typecheck
pnpm --filter @framepilot/video lint
pnpm exec vitest run \
  packages/video/src/story-exemplar.test.ts \
  packages/video/src/cinematic-mechanism-world.test.ts \
  packages/video/src/mechanism-world.test.ts \
  packages/video/src/cinematic-props.test.ts \
  packages/video/src/channel-cinematic.test.ts \
  packages/video/src/channel-semantic-visual-frame.test.ts \
  packages/video/src/channel-editorial-benchmark-frame.test.ts
git diff --check
if ! git diff --quiet; then
  git add "${files[@]}"
  git commit -m "style(fp060): qualify authored storytelling exemplar"
  git push origin main
fi
test -z "$(git status --porcelain)"

mkdir -p tmp
target="$(mktemp -d "$PWD/tmp/fp060-authored-story-exemplar-XXXXXX")"
export target
python3 <<'PY'
import os
import hashlib
import json
from pathlib import Path

root = Path.cwd()
target = Path(os.environ["target"])
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

reference = root / "examples/qualification/fp060-authored-story-exemplar.json"
authored = json.loads(reference.read_text())
assert authored["provenance"] == "separately-authored-reference-not-model-output"
retained = root / "tmp/fp060-gpt-5-mini-pilot-ZCxqgNNU-props.json"
assert sha(retained) == authored["retainedPropsSha256"]
(target / "retained-props.json").write_bytes(retained.read_bytes())
original_props = json.loads(retained.read_text())
source = original_props["source"]
assert all(source[k] == v for k,v in authored["sourceIdentity"].items())
assert source["captions"] == [
    {"id": b["captionId"], "startMs": b["startMs"], "endMs": b["endMs"], "text": b["text"]}
    for b in authored["beats"]
]
assert original_props["plan"] != authored["plan"]
(target / "authored-plan.json").write_text(json.dumps(authored["plan"], indent=2) + "\n")
(target / "authored-track.json").write_bytes(reference.read_bytes())
for name, width, height in [("landscape",1920,1080),("portrait",1080,1920)]:
    props = {
        "profile": original_props["profile"],
        "reference": original_props["reference"],
        "source": source,
        "plan": authored["plan"],
        "format": {"width": width, "height": height, "fps": 30},
        "captionMode": "burned-in",
    }
    (target / (name + "-props.json")).write_text(json.dumps(props, indent=2) + "\n")
    assert json.loads((target / (name + "-props.json")).read_text())["source"] == source

baseline = root / "tmp/fp060-cinematic-mechanism-preview-sbQImA"
for name, digest in [
    ("mechanism-fixture.mp4", "88de9da78af7127492f3eaf3e2e23986a74ba5ca305d12e1697389dbcbf15920"),
    ("mechanism-fixture-portrait.mp4", "e8d6f07a4b8bbcbf772952c4d3088f6c4aabffe13b51adfc1d7040c22fd9ee3b"),
    ("retained-with-narration.mp4", "1f13810842c7e7c3fc5d86f2cc5fd8172e41085a22d84f67980546a713993d0e"),
]:
    assert sha(baseline / name) == digest, "Qualified baseline mismatch"
(target / "original-video-path.txt").write_text(str(baseline / "retained-with-narration.mp4"))
print("Original AI plan, narration source and cinematic baseline: VERIFIED")
print("Separate authored plan:", sha(target / "authored-plan.json"))
print("Evidence directory:", target)
PY

original="$(cat "$target/original-video-path.txt")"
audio_hash() {
  ffmpeg -v error -i "$1" -map 0:a:0 -c copy -f hash -hash sha256 -
}
for orientation in landscape portrait; do
  pnpm --filter @framepilot/video exec remotion render \
    src/channel-semantic-preview-entry.tsx \
    FramePilotChannelStoryExemplarPreview "$target/$orientation-silent.mp4" \
    --props="$target/$orientation-props.json" --codec=h264 --pixel-format=yuv420p \
    --concurrency=1 --disallow-parallel-encoding --muted
  ffmpeg -v error -n -i "$target/$orientation-silent.mp4" -i "$original" \
    -map 0:v:0 -map 1:a:0 -c copy -movflags +faststart "$target/$orientation.mp4"
  test "$(audio_hash "$original")" = "$(audio_hash "$target/$orientation.mp4")"
done

python3 <<'PY'
import os
import hashlib
import json
import subprocess
from pathlib import Path

target = Path(os.environ["target"])
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def stream_hash(path, stream):
    return subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(path), "-map", stream,
        "-c", "copy", "-f", "hash", "-hash", "sha256", "-"
    ], text=True).strip()
original = Path((target / "original-video-path.txt").read_text())
assert sha(original) == "1f13810842c7e7c3fc5d86f2cc5fd8172e41085a22d84f67980546a713993d0e"
audio = stream_hash(original,"0:a:0")
report = {
    "status": "private-authored-reference-review-required",
    "composition": "FramePilotChannelStoryExemplarPreview",
    "provenance": "separately-authored-reference-not-model-output",
    "commit": subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),
    "retainedPropsSha256": sha(target / "retained-props.json"),
    "authoredPlanSha256": sha(target / "authored-plan.json"),
    "authoredTrackSha256": sha(target / "authored-track.json"),
    "originalAudioStreamHash": audio,
    "originalAudioIdentical": True,
    "newHostedRequests": 0,
    "newInferenceCostUsd": 0,
    "productionChanges": False,
    "editorialApproval": False,
}
retained = json.loads((target / "retained-props.json").read_text())
for name, width, height in [("landscape",1920,1080),("portrait",1080,1920)]:
    path = target / (name + ".mp4")
    props_path = target / (name + "-props.json")
    props = json.loads(props_path.read_text())
    assert props["source"] == retained["source"]
    assert props["plan"] != retained["plan"]
    assert props["plan"] == json.loads((target / "authored-plan.json").read_text())
    probe = json.loads(subprocess.check_output([
        "ffprobe","-v","error","-show_streams","-of","json",str(path)
    ]))
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    sound = next(s for s in probe["streams"] if s["codec_type"] == "audio")
    assert (video["width"],video["height"]) == (width,height)
    assert video["avg_frame_rate"] == "30/1" and int(video["nb_frames"]) == 708
    assert abs(float(sound["duration"])-23.6) < 0.05
    assert stream_hash(path,"0:a:0") == audio
    assert stream_hash(path,"0:v:0") == stream_hash(target/(name+"-silent.mp4"),"0:v:0")
    assert sha(path) != sha(original)
    report[name] = {"file": path.name, "sha256": sha(path), "propsSha256": sha(props_path), "frames":708,"durationSec":23.6,"probe":probe}
with (target / "verification.json").open("x") as f:
    json.dump(report,f,indent=2)
    f.write("\n")
print(json.dumps(report,indent=2))
PY

git diff --check
test -z "$(git status --porcelain)"
printf '\nFP-060 AUTHORED STORY EXEMPLAR RENDERED\n'
printf 'Original model plan: PRESERVED\n'
printf 'Both narration streams: IDENTICAL\n'
printf 'Additional inference cost: USD 0.00\n'
printf 'Editorial approval: PENDING\n'
printf 'Evidence: %s\n' "$target"
if command -v open >/dev/null 2>&1; then
  open "$target"
fi
