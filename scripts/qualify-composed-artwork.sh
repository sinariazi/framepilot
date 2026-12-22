#!/usr/bin/env bash
# Full isolated authored -> measured -> native preview/export qualification.
# Synthetic silent audio and caption timestamps; no DB, models, production images, or hosted jobs.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
source_only=false
fixture_args=()
for arg in "$@"; do
  case "$arg" in
    --source-only) source_only=true ;;
    --layered) fixture_args=(--layered) ;;
    --persistent) fixture_args=(--persistent) ;;
    --guided) fixture_args=(--guided) ;;
    --instructional) fixture_args=(--instructional) ;;
    --integrated) fixture_args=(--integrated) ;;
    --connected) fixture_args=(--connected) ;;
    --open-composition) fixture_args=(--open-composition) ;;
    --adaptive-composition) fixture_args=(--adaptive-composition) ;;
    --contextual-artwork) fixture_args=(--contextual-artwork) ;;
    --foreground-composition) fixture_args=(--foreground-composition) ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done
mkdir -p tmp
# Resume only the media evidence of an interrupted run from unchanged renderer source.
# Source tests and measured props belong to the original run; never regenerate them here.
if [[ -n "${FP_ARTWORK_RESUME_REVIEW:-}" ]]; then
  if $source_only; then echo "Cannot resume with --source-only" >&2; exit 2; fi
  out="$(cd "$FP_ARTWORK_RESUME_REVIEW" && pwd -P)"
  case "$out" in "$root"/tmp/composed-artwork-review-*) ;; *) exit 2 ;; esac
  for orientation in landscape portrait; do
    test -s "$out/$orientation.json"
    test -s "$out/$orientation-review-frames.json"
  done
  test -d "$out/public"
  echo "Resuming media evidence only (original source/props must be unchanged): $out"
else
out="$(mktemp -d "$root/tmp/composed-artwork-review-XXXXXXXX")"
echo "Review evidence: $out"
python3 -B scripts/verify-bundled-artwork-v1.py
python3 -B scripts/verify-contextual-artwork.py
python3 -B scripts/test-composed-review-sampling.py
node_modules/.bin/vitest run packages/video/src/foreground-composition.test.ts packages/video/src/contextual-artwork.test.ts packages/storage/src/channel-authoring-metadata.test.ts packages/video/src/artwork-sequence.test.ts apps/worker/src/composed-artwork.test.ts packages/video/src/composed-artwork.test.ts packages/video/src/authored-presentation.test.ts packages/video/src/layered-presentation.test.ts packages/video/src/persistent-presentation.test.ts packages/video/src/guided-presentation.test.ts packages/video/src/instructional-presentation.test.ts packages/video/src/integrated-presentation.test.ts packages/video/src/connected-mechanism.test.ts packages/video/src/responsive-layout.test.ts packages/media/src/caption-reconciliation.test.ts packages/media/src/caption-phrasing.test.ts
(cd apps/worker; node --import tsx src/composed-artwork-qualification.ts "$out" ${fixture_args[@]+"${fixture_args[@]}"})
if $source_only; then
  printf 'COMPOSED ARTWORK SOURCE AND MEASURED CONTRACT QUALIFIED (NO RENDER)\nEvidence: %s\n' "$out"
  exit 0
fi
fi
browser=()
if [[ -n "${FP_ARTWORK_BROWSER:-}" ]]; then browser=("--browser-executable=$FP_ARTWORK_BROWSER"); fi
for orientation in landscape portrait; do
  # The native renderer is the same composition used by preview and export.
  if [[ ! -s "$out/$orientation.mp4" ]]; then
  (
    cd packages/video
    node_modules/.bin/remotion render src/entry.ts FramePilot "$out/$orientation.mp4" \
      --props="$out/$orientation.json" --public-dir="$out/public" \
      --codec=h264 --pixel-format=yuv420p --concurrency=1 --disallow-parallel-encoding \
      ${browser[@]+"${browser[@]}"} --log=error
  )
  fi
  ffprobe -v error -show_streams -show_format -of json "$out/$orientation.mp4" > "$out/$orientation-probe.json"
  ffmpeg -v error -xerror -i "$out/$orientation.mp4" -f null -
  # Capture the actual video at multiple measured stages, not separate mocked layouts.
  for seconds in 1 4 6 9 11 14 16 19 21; do
    ffmpeg -y -v error -ss "$seconds" -i "$out/$orientation.mp4" -frames:v 1 "$out/$orientation-$seconds.png"
  done
  # Capture exact measured phase boundary/midpoint frames in a single decode
  # pass, at native and phone display width. The JSON maps image order to frame.
  frames="$(python3 -B scripts/composed-review-select.py "$out/$orientation-review-frames.json")"
  ffmpeg -y -v error -i "$out/$orientation.mp4" -vf "select=$frames" -fps_mode vfr "$out/$orientation-event-%03d.png"
  ffmpeg -y -v error -i "$out/$orientation.mp4" -vf "select=$frames,scale=360:-2" -fps_mode vfr "$out/$orientation-phone-%03d.png"
done
python3 -B - "$out" <<'PY'
import json,pathlib,sys
out=pathlib.Path(sys.argv[1])
for name in ("landscape","portrait"):
    manifest=json.loads((out/(name+".json")).read_text())["manifest"]
    report=json.loads((out/(name+"-probe.json")).read_text())
    video=next(s for s in report["streams"] if s["codec_type"]=="video")
    audio=next(s for s in report["streams"] if s["codec_type"]=="audio")
    assert video["codec_name"]=="h264" and audio["codec_name"]=="aac"
    assert (video["width"],video["height"])==(manifest["format"]["width"],manifest["format"]["height"])
    assert int(video["nb_frames"])==manifest["durationInFrames"]
    entries=json.loads((out/(name+"-review-frames.json")).read_text())
    assert all(0 <= entry["frame"] < manifest["durationInFrames"] for entry in entries)
    for kind in ("event", "phone"):
        expected={f"{name}-{kind}-{i:03d}.png" for i in range(1,len(entries)+1)}
        actual={p.name for p in out.glob(f"{name}-{kind}-*.png") if p.stat().st_size>0}
        assert actual==expected, f"{name} {kind}: incomplete or unexpected sampled frames"
    assert abs(float(report["format"]["duration"])-manifest["durationInFrames"]/30)<0.15
print("MP4 STREAM, DECODE AND FRAME CHECKS PASSED. NO EDITORIAL APPROVAL.")
PY
python3 -B scripts/report-composed-review.py "$out" | tee "$out/visual-review.json"
printf 'Evidence: %s\n' "$out"
