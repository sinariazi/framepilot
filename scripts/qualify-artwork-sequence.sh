#!/usr/bin/env bash
# Isolated actual native render qualification. No DB, models, production images, or paid jobs.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
mkdir -p tmp
out="$(mktemp -d "$root/tmp/artwork-sequence-review-XXXXXXXX")"
mkdir -p "$out/public/narration"
ffmpeg -v error -f lavfi -i anullsrc=r=24000:cl=mono -t 8 -c:a pcm_s16le "$out/public/narration/artwork-fixture.wav"
python3 -B - "$out" <<'PY'
import hashlib, json, pathlib, sys
out = pathlib.Path(sys.argv[1])
catalog = json.loads(pathlib.Path("packages/schemas/src/bundled-artwork-v1.json").read_text())
assets = {a["id"]: a for a in catalog["assets"]}
def art(id, label):
    return {"id": id, "sha256": assets[id]["sha256"], "label": label}
wav = (out / "public/narration/artwork-fixture.wav").read_bytes()
for orientation, width, height in [("landscape",1920,1080),("portrait",1080,1920)]:
    props=json.loads(pathlib.Path("examples/registry/typography.json").read_text())
    manifest=props["manifest"]
    manifest.update(format={"width":width,"height":height,"fps":30},durationInFrames=240,title="Pinned artwork qualification")
    manifest["theme"].update(background="#111e2c",foreground="#e9f4f8",accent="#73c9d2")
    manifest["assets"]=[{"schemaVersion":1,"id":"artwork-fixture","kind":"audio","mimeType":"audio/wav","durationMs":8000,"sizeBytes":len(wav),"sha256":hashlib.sha256(wav).hexdigest(),"createdAt":"2026-12-19T00:00:00Z","provenance":{"source":"built-in"}}]
    manifest["scenes"]=[{
      "scene":{"id":"artwork","type":"artwork-sequence","estimatedDurationSec":8,
      "narration":"The client sends a request. The server reads a database.",
      "props":{"version":1,"title":"Request and data","introduction":"Follow a request","phases":[
          {"phrase":"client sends a request","summary":"Client request","detail":"An application sends a request","assets":[art("fluent:desktop-computer","Client")]},
          {"phrase":"server reads a database","summary":"Read stored data","detail":"Server reads data through its database connection","relationship":"Server reads stored data","assets":[art("tabler:server","Server"),art("tabler:database","Database")]}
      ]}},
      "startFrame":0,"durationInFrames":240,"assetIds":[],"audioAssetId":"artwork-fixture","audioDurationMs":8000,
      "captions":[{"id":"c1","text":"The client sends a request.","startMs":1000,"endMs":4000},{"id":"c2","text":"The server reads a database.","startMs":4000,"endMs":8000}],"transition":{"type":"cut"}}]
    props["captionMode"]="burned-in"
    (out / (orientation+".json")).write_text(json.dumps(props))
PY
echo "Review evidence: $out"
set --
if [[ -n "${FP_ARTWORK_BROWSER:-}" ]]; then set -- "--browser-executable=$FP_ARTWORK_BROWSER"; fi
for orientation in landscape portrait; do
  for frame in 60 150; do
    (cd packages/video
      node_modules/.bin/remotion still src/entry.ts FramePilot "$out/$orientation-$frame.png" \
      --props="$out/$orientation.json" --frame="$frame" --public-dir="$out/public" \
      "$@" --log=error)
  done
done
printf 'ARTWORK SEQUENCE NATIVE STILL QUALIFICATION PASSED\nEvidence: %s\n' "$out"
