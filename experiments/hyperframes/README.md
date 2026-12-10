# HyperFrames experiment

Private, reviewed composition benchmark for FP-060. This is not a production renderer or an approved video.

## Run the retained comparison

Prerequisites: macOS or a compatible local environment, Node/npm, Python 3, FFmpeg and ffprobe. The runner installs pinned HyperFrames 0.10.25 and GSAP 3.14.2 into a private directory outside the repository, with Node 22.22.2 when needed. Internet access is required for initial dependencies/browser installation; no hosted model calls are made.

From the repository root, using the retained diagnostic directories:

```bash
bash experiments/hyperframes/run.sh \
  "$PWD/tmp/fp060-editorial-video-diagnostic-candidate-2-landscape-MMZ9ou" \
  "$PWD/tmp/fp060-editorial-video-diagnostic-candidate-2-portrait-UQBuVI"
```

The runner validates both original diagnostic fingerprints, measured narration and captions, renders trusted HTML/GSAP, stream-copies original audio, verifies 708 frames at 30 fps and writes private comparison evidence under `tmp/fp060-hyperframes-benchmark-*`. It never approves or modifies the baseline.

## Scope

- `agent-tool.html`: first authored technical example, responsive to both output orientations.
- `benchmark.py`: fixed historical input validation, composition preparation and media comparison.
- `render_adapter.py`: reusable private render interface, 1080p/30 fps scene bounds, media verification and process-group timeouts.
- `test_render_adapter.py`: offline contract tests for valid and invalid media, external staging, audit failures, audio mismatch and timeout handling.
- `run.sh`: private installation and execution; telemetry opt-out and external staging are committed but require local follow-up qualification.

The first run produced both formats at 23.6 seconds with identical decoded narration and zero hosted model calls. The visual review found clearer explanations but dashboard-like staging, small illustrations and unused portrait space. It is not publication-ready.

The narrow adapter is implemented; qualify it locally with `python3 -m unittest discover -s experiments/hyperframes -p 'test_*.py'` and the retained comparison above. Next, reuse rich artwork across different topics. Do not execute arbitrary model-authored HTML/JS: the current external staging and sanitized environment are not a security sandbox. No production changes, paid requests or publication are authorized.

Third-party software and asset rights remain separate from FramePilot's MIT license. Preserve tool versions, lock fingerprints, media hashes, review findings and asset provenance.
