# Local speech synthesis (FP-011)

Kokoro ONNX is the initial provider: Kokoro v1.0 82M model (Apache-2.0), kokoro-onnx wrapper (MIT), pinned wrapper version 0.6.1. Sources: https://github.com/thewh1teagle/kokoro-onnx and https://huggingface.co/hexgrad/Kokoro-82M (including VOICES.md). Review dependency and voice licensing before distribution; no voice cloning. Initial adapter supports en/en-US, af_sarah and af_heart, speed 0.75–1.25. Other languages/voices and Piper are deferred. CPU inference is deliberately selected for predictable local operation; Apple Silicon performance must be measured. Python is a separate environment, not a Node dependency.

## Setup on macOS

From repository root, install native Python 3.12 and espeak-ng if missing, then create the isolated environment:

```bash
brew install python@3.12 espeak-ng
mkdir -p models/kokoro
"$(brew --prefix python@3.12)/bin/python3.12" -m venv models/kokoro/.venv
models/kokoro/.venv/bin/python -m pip install -r packages/media/python/requirements.txt
curl --fail --location --output models/kokoro/kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx
curl --fail --location --output models/kokoro/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin
models/kokoro/.venv/bin/python -c 'import kokoro_onnx; print("Kokoro import OK")'
shasum -a 256 models/kokoro/kokoro-v1.0.onnx models/kokoro/voices-v1.0.bin
```

Downloads are explicit upstream release assets. On 2026-12-01 the installed Kokoro model and voices SHA-256 values matched the named assets in the [upstream model-files-v1.1 release metadata](https://github.com/thewh1teagle/kokoro-onnx/releases/expanded_assets/model-files-v1.1). From the repository root, run `shasum -a 256 -c docs/model-checksums.sha256` once all three media models are installed; stop on any mismatch. This compares publisher-hosted metadata, not an independent signature or proof that the publisher is uncompromised. Python direct dependency is pinned; transitive dependencies are not yet lockfile-pinned. Model files and virtual environment stay in ignored models/. Do not commit them. Synthesis does not download model files or send narration to a service. Initial installation requires internet. If a dependency tries to download other resources, resolve that setup requirement before claiming offline operation.

## Per-scene narration

Reuse the reviewed habits-demo CLI run from FP-009. The current editable storyboard is authoritative, and brief.json supplies the language. Stop Remotion Studio and leave Ollama unloaded.

```bash
pnpm --filter @framepilot/media speech:scene habits-demo habit1 af_sarah 1
pnpm --filter @framepilot/media speech:scene habits-demo habit2 af_sarah 1
```

Each command generates one scene, measures PCM sample count, stores an immutable WAV through LocalAssetStore, and atomically publishes data/cli/habits-demo/speech/<scene-id>.json. It prints the actual WAV path, measured duration, voice, speed and elapsed time. The record includes a narration SHA-256, not raw narration. Durations are conservatively rounded up to milliseconds. Use ffprobe and listen to each file. Expected mono pcm_s16le at 24000 Hz, nonzero duration; exact length varies with narration.

To test editing/regeneration, record the second scene ID, edit only the first scene's narration in storyboard.json, then regenerate habit1 with af_heart and speed 1.1. Verify habit1 references a new audio asset and narration hash, and habit2's record is unchanged. Old assets remain immutable, not deleted; garbage collection is later. Restore the narration if desired and regenerate to make the current speech record match. The silent MP4 already rendered by FP-009 is not changed by this command.

The provider invokes a trusted Python adapter without shell interpolation. Private temporary JSON and WAV are cleaned on normal completion or handled failure. AbortSignal and SIGINT cancel synthesis; timeout is 120 seconds by default. One model load per scene, no persistent server. Per-scene lock prevents competing commands for the same scene; on abrupt kill confirm process is stopped before removing stale lock. This proof of concept is not a hardened multi-user boundary, has no global scheduler, does not guarantee offline third-party behavior until tested, and does not yet normalize, align captions or integrate narration into Remotion. FP-012–015 handle those stages.

Status: FP-011 verified. All 157 tests and workspace checks passed. Kokoro wrapper 0.4.9 failed due to int32/float model input mismatch; upgrading to 0.6.1 resolved it, and pip check passed. Two actual Sarah scenes generated 11.635 s and 9.002 s in 3.027 s and 2.807 s respectively. Independent ffprobe confirmed mono 24 kHz PCM. Regenerated first scene with edited narration, Heart voice and 1.1x speed in 2.726 s (9.024 s audio); second scene record checksum unchanged. Playback confirmed. Offline operation and transitive dependency lock remain unverified.
