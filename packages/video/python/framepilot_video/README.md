# FramePilot local technical-video core

Maintained Python package for reviewed, source-backed video components. Extracted from technically qualified private studies; the native graph CLI and package boundary passed local private qualification at `17cab2e`; post-cleanup unit and native regression passed at `f21416a` (129 Python tests and identical raw/silent MP4 hashes). It does not import historical experimental code or run a model on import. The existing Studio/Worker/Remotion deployment remains unchanged.

## Modules

| Module | Responsibility |
| --- | --- |
| `runtime.py` | Bounded subprocess execution, strict JSON, file fingerprints, media verification, exact-frame CFR normalization and HyperFrames adapter |
| `official_import.py`, `official_index.py` | Passive official artwork ingestion and exact candidate resolution |
| `tabler.py`, `bundled_objects.py`, `registry.py` | Original bundled SVGs, licenses, fingerprints and review-bound selection |
| `fetch_sources.py` | Explicit operator source acquisition, never model-provided URLs |
| `artwork.py` | Known technical concepts and exact staged source assets |
| `architecture.py` | Validated data-only graph, D2/ELK layout and trusted GSAP composition |
| `technical_scenes.py` | Qualified three-shot source-backed scene compiler, including illustrative EndpointSlice table |
| `narration.py` | Local measured Kokoro chunks, exact frame/sample timing and captions |
| `audio_mastering.py` | Shared local-only loudness measurement, measured pass filter and versioned final narration mastering; canonical CLI adapter source integration pending qualification |
| `mastering.py` | Legacy private chapter assembly, -14 LUFS mono policy and bounded correction; reuses shared measurement/filter |
| `motion.py` | Reviewed graph-to-motion compilation with exact measured cue intervals and bounded action budgets |
| `manim_backend.py`, `manim_graph_scene.py` | Optional native private graph rendering, exact artwork and per-action frame verification; first real native run qualified |
| `cli.py` | Stable local review-only entry point |

All original bundled source data was moved by Git blob identity, not rewritten. Existing qualification entry points delegate to these modules. Private imported packs and media remain outside Git. HOLD assets are not publication-approved.

## Commands

From the repository root:

```bash
pnpm video:local --help
pnpm test:video:python
```

Verify the retained catalog (no render or synthesis):

```bash
assets="$PWD/tmp/fp060-official-assets-3ck8o2xe"
manifest=bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd

pnpm video:local verify-catalog \
  --import-dir "$assets" \
  --manifest-sha256 "$manifest"

pnpm video:local stage-catalog \
  --import-dir "$assets" \
  --manifest-sha256 "$manifest" \
  --concept generic:client \
  --concept kubernetes:service \
  --concept kubernetes:pod \
  --private-review-preview
```

The `render-architecture` command consumes an exact validated version-1 or version-2 plan, reviewed SHA-256, catalog and manifest SHA-256, external pinned tools, and explicit private-review opt-in. Use `--editorial-plan` with `--editorial-sha256` for validated editorial choices. Add `--narrate` only when new local Kokoro synthesis is wanted. The existing tool environment must have HyperFrames 0.10.25, GSAP 3.14.2, D2 v0.11.0, FFmpeg and the isolated HOME. It does not execute arbitrary model code, access live cloud services, mutate application databases or authorize publication.

`render-graph-motion` uses the pinned Manim/CairoSVG virtual environment (invoke `scripts/framepilot-video.py` with its Python executable), an exact reviewed graph JSON matching `technical_scenes.validate_scene`, and an exact JSON array of two contiguous measured cues. Supply `--scene`, `--scene-sha256`, `--cues`, `--cues-sha256`, `--import-dir`, `--manifest-sha256` and `--private-review-preview`. The trusted compiler generates data-only actions; the backend stages official assets and emits a silent MP4 plus provenance and per-action qualification evidence. No new speech, model calls, publication or deployment. Graph mode only; camera focus, portrait, other scene modes and narrated output are not yet supported on this path.

The first data-driven native graph preview passed at `17cab2e` (306 frames, 7 action segments, 10.2 seconds, 3.684 seconds render). Its sampled visual review is acceptable for private technical use. The post-cleanup run at `f21416a` rendered the exact same video and motion/asset receipts in 3.856 seconds. The superseded authored Manim comparison and its dedicated tests were retired to [Git history](https://github.com/sinariazi/framepilot/tree/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes); timing and coordinate regressions now target the maintained scene. Autonomous AI direction, additional scene modes, cinematic quality, narrated and portrait motion, broader provider coverage and Studio/Worker activation remain open. Exact timestamp normalization rejects a raw frame-count mismatch; it is not a frame-padding or missing-animation recovery mechanism. See [active tracker](../../../../todo.md).

## Retained catalog graph comparison

`render-catalog-graph` binds a completed private catalog render summary, selected shot report, speech report and browser audit by SHA-256. It maps the selected graph-only edge to the native scene contract, verifies exact source asset receipts, uses the retained measured cues, and copies original 24 kHz shot audio without re-encoding. A focused edge is a comparison treatment, not a reconstruction of the original overview or a substitute for code/payload scenes. The AWS 89.1-second baseline is verified at `0baf5f7`; the new bridge requires local qualification before broader use. No new inference, speech synthesis, deployment or publication.
