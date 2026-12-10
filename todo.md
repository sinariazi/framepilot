# FramePilot — Active implementation tracker

> Updated: 2026-12-10 · Branch: main · Current milestone: M6 / FP-060
>
> [Architecture and setup](README.md) · [Complete pre-consolidation tracker and qualification evidence](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md) · [Earlier frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md)

This is the active execution queue. The immutable earlier tracker retains all previous tests, receipts, failed candidates, acceptance criteria, deployment history and task dependencies. Do not rerun superseded commands or rewrite history. New work belongs in the maintained packages and focused test/evidence documents, not in another duplicate implementation.

## Current focus — FP-060

**Deliver high-quality, authentic, automatically producible technical video.** The current blocker is motion design and editorial variety, not long-form assembly or video encoding. Preserve the existing Remotion route and private evidence. Consolidate only qualified reusable capabilities, then qualify the new package boundary and the better motion engine before activating any new Studio/Worker backend.

### Verified baseline and open blockers

| Item | Status |
| --- | --- |
| Existing Studio/Worker/Remotion and modular assembly | Previously qualified under recorded release scope; deployment unchanged |
| Source-backed architecture and both orientations | Prior AWS and Kubernetes technical qualification |
| Full Kubernetes source-backed documentary | 165.167 s, 4,955 frames, 15 shots, five chapter renders, identical mastered audio; 106 tests in recorded run |
| Visual quality | HOLD; qualified Manim opening substantially improves motion over HyperFrames (central content near-static 41.77% vs 84.81%). Revised reference at `0be35b1` improves typography, caption spacing and sampled safe framing (42.41% central near-static, 2.6 s maximum; 16.925 s render). Final actions are still compressed; neither output is publication-ready. |
| Last pre-refactor regression | 111/111 Python tests and formatting, before Gemma migration and extraction |
| Latest real catalog proposal | Rejected after 63.719 s: identical treatments and missing endpoint focus; retained raw report, no new speech/render |
| Manim 0.22.1 / CairoSVG 2.9.1 | Installed; first real benchmark at `c00e614` failed in shot 2 after nine partial animations (2D/3D coordinate mismatch). All six invalid literal positions corrected in `678e86d`; offline AST regression added in `486a7d6`. Owner rerun at `8d0ee2c`: coordinate regression passed, all 122 Python tests and formatting passed; Manim rendered 27 animations and created a silent MP4, but strict `verify_video` rejected 948/951 decoded frames and non-exact average frame rate. Owner diagnostic: pauses 5, 12 and 20 each lost one frame (5/6); other 24 segments matched. `232dc2d` separates frozen wait quantization from animated timing; `12f179a` and `d4d4571` check all 27 phase counts before exact CFR timestamp assignment, without padding a deficient render. `e7b27f7` adds offline timing/phase tests. Owner run at `5463407`: 124/124 Python tests, 27/27 exact partials, 951 frames, 31.7 s at 30 FPS, Manim render 21.439 s, exact encoded and same-decoder audio identity. Uploaded artifact hashes independently matched the summary. Manim is the preferred technical motion candidate, not an activated backend. Revised reference at `0be35b1` passed 27/27 partials, 951 frames, strict CFR and identical comparison audio; visual sample review supports moving forward to reusable choreography. Original and revised references remain private, editorial/rights HOLD. |
| Local model | Gemma-only source policy committed. Local inventory at `c00e614` confirms Gemma 4 12B and historical Qwen 3 4B both installed; Qwen removal and deployed configuration not confirmed. No new Qwen inference authorized. |
| Package consolidation and new schema | CI confirmed 8 maintained + 113 historical Python tests, format, lint and typecheck. Initial full Vitest found 118 failures in six stale Qwen-active mock files; migrated to Gemma, rerun pending. |
| Publication | Not approved; authentic artwork rights still HOLD. |

### Consolidation — actual implementation

| Stage | Status | Maintained implementation |
| --- | --- | --- |
| C1. Verified catalog, original assets and rendering runtime | Source moved | `ce107e5`: `packages/video/python/framepilot_video/{runtime,official_import,official_index,tabler,bundled_objects,registry,fetch_sources}.py`, five source bundles moved without changing Git blob bytes; historical imports are compatibility shims |
| C2. Architecture, measured speech and mastering | Source moved | `e99ace5`: `artwork.py`, `architecture.py`, `technical_scenes.py`, `narration.py`, `mastering.py`; exact historical plans/fixtures stay in studies; strict browser validation for maintained architecture rendering |
| C3. Supported local CLI and core regression | Implemented | `80c7518`: `pnpm video:local`, `pnpm test:video:python`, explicit reviewed catalog/plan fingerprints, opt-in TTS; eight package tests added |
| C4. Catalog director schema v2 | Implemented, experimental | `3957ce2`: one treatment enum per shot, compiler-derived required graph endpoints and opening/recap context, source-backed code/payload demos, stricter security wording; old v1 request/validation remains readable; one additional offline regression |
| C5. Re-qualify current source | Pending | Python core + historical suite (121/121 confirmed in CI), format, lint and typecheck passed at `3e8dc35`; full Vitest initially blocked by stale Qwen-active mocks. Requalify Vitest, browser and workspace build after migration. Owner run at `c00e614` passed 8 maintained + 113 historical Python tests and formatting; CLI verified 4,489 catalog assets against pinned manifest. Owner run at `5463407` passed 124/124 Python tests and format. Owner run at `0be35b1`: 126/126 Python tests, 1,884 Vitest passes, 2 skips, 176 test files, formatting, workspace/E2E typecheck and lint passed. Browser E2E and workspace build remain pending. |
| C5a. Exact CFR media normalization | Source moved | `1d9e48b` and `9fdcc5b`: previously qualified timestamp normalization promoted into `runtime.py`, strict source count and immutable destination guard, benchmark delegates; two regression tests added at `cea02eb`. Owner run at `0be35b1` requalified both tests and actual revised reference. |
| C5b. Reusable measured graph motion | Implemented, native qualification pending | `2a879d2`, `5fe474b`, `3dcc186`, `6846e3b`: maintained `motion.py`, trusted `manim_graph_scene.py`, private `manim_backend.py` and `render-graph-motion` CLI. Existing reviewed graph schema, exact measured cue boundaries, stable IDs, bounded actions, per-hop duration guard, original asset staging, exact partials and CFR validation. Five new offline tests; real native graph render pending. No new inference, speech synthesis or deployment. |
| C6. Integrate with durable Worker | Pending | Versioned data-only scene manifest, separate native backend adapter, resource limits/cancellation, immutable measured artifacts and opt-in Studio selection; no database or deployment changes until isolation qualification. |

No new production code imports an experimental module. Historical runners may use the maintained package via compatibility imports; leave their old pinned evidence paths intact. Do not move unqualified Manim, model planner or authored pilot scene rosters into the general production pipeline.

### Immediate quality gate — next execution order

1. **Synchronize and qualify the consolidated package.** Verify Gemma-only inventory and local environment without printing secrets. Run `pnpm test:video:python`, `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm test` and later isolated browser/build gates. Existing deployed images remain unchanged.
2. **Reference benchmark complete.** The original and revised matched comparisons passed; Manim is the preferred technical motion candidate, not an activated backend. Preserve both exact outputs and stop iterating on authored pilot scenes.
3. **Qualify reusable graph motion.** Use the maintained `render-graph-motion` CLI and optional Manim venv. Compile a reviewed source-backed graph and two retained measured cues (no AI or TTS); verify every action frame count, exact video, stable state/route semantics and mobile-safe captions. The first implementation covers object/edge reveal, packet route, state transition and hold. It deliberately omits camera moves, other scene modes, audio mux, portrait, and arbitrary freeform code; add those only after independent real-runtime qualification. Next use a distinct source-backed AWS graph and AI-directed reviewed graph data, then add additional bounded scene modes and camera focus.
4. **Qualify independent Gemma direction and visual review.** New catalog proposal v2 uses exact canonical graph facts, real asset IDs and allowed treatments. Run one local AWS proposal after schema qualification; inspect factual claims and visual intent before rendering. Add bounded Gemma vision review of actual rendered frames, distinct failure reasons, and targeted scene correction. No hidden authored substitute and no automatic paid fallback.
5. **Produce one accepted YouTube pilot.** Proposed topic: Why Kubernetes Services exist — what happens when a Pod disappears? Use 3–5 minutes in 16:9, starting with the 30–45-second reviewed cold open. Realistic mechanism/failure/recovery, meaningful visual variety, valid illustrative data/code, natural narration and licensed audio. Target a separately edited 30–60-second portrait cut, not a crop.
6. **Integrate and qualify production handoff.** Connect the selected renderer to reviewed measured timelines and existing Studio/Worker jobs, immutable artifacts, cancellation/retry, preview/export and exact approval. Preserve existing Remotion routes and prior export readback. Test real isolated native/container workflows and rollback before any controlled activation.
7. **Qualify repeatability.** Automatically generate a distinct technical reference and a human psychology reference without hidden authored substitution, landscape and portrait. Complete six-video brand/quality acceptance, modular 15–20-minute assembly, resumable scene/episode recovery and measured throughput before batch/channel scale.

### Mandatory visual sourcing and safety

- Use real official vendor/project artwork for technology resources; generic objects from established licensed sources or real photographs/screenshots. Generate diagram structure, labels, code, illustrative data and motion, not invented technology substitutes. Explicitly label examples, simulated records and non-live demonstrations.
- Exact source identity, original bytes and SHA-256, attribution, editorial selection and usage-rights review are distinct. Missing, ambiguous, tampered or unapproved assets block public use. HOLD is private-only. Coverage gaps remain for Azure, Docker, OpenAI and richer physical assets.
- AI output must remain typed, validated data. Never execute arbitrary model code; private HOME and environment filtering are not security isolation. Enforce resource bounds, no credentials in renders, and no arbitrary URL fetching. Keep private media, DB snapshots and credentials out of Git.
- Work directly on main, preserve immutable evidence and historic model identities. No source commit authorizes deployment, production migration, paid inference or publication. Record unexecuted tests and failures explicitly.

### Retained evidence paths (local, ignored)

| Purpose | Evidence |
| --- | --- |
| Official import | `tmp/fp060-official-assets-3ck8o2xe`, manifest `bfa787e8cad9f5605057e331b387044dc29e2c5654776e5b7ca589a6ecd767cd` |
| Authored/reviewed documentary revision | `tmp/fp060-documentary-revision-9bntnoyk` |
| Measured cold open | `tmp/fp060-documentary-cold-open-6sk2jmz9` |
| Qualified finalized baseline | `tmp/fp060-full-documentary-5o3c_6q0` |
| Source-backed full comparison | `tmp/fp060-source-backed-documentary-w11961s4`, video `607627dbe609d0cf64da72d3610ed4cf3affc2d215dfbce4222af01dac6ef6ee` |
| Rejected Gemma v1 catalog story | `tmp/fp060-catalog-story-a5fre1yx`, raw response `a9e9ef1ea98a62ace8ed702325bd31a01d685bf8d3fd8307f7864428232fa15e` |
| Qualified revised motion comparison | `tmp/fp060-manim-motion-sr9gv_u7`, commit `0be35b1`, Manim `fddfccf0dece10bf10def9dee9bf6b83b60619a56532bdfbe47e5b887959bae4`, original HyperFrames unchanged. Nine uploaded artifacts checked independently against summary; final video 951 decoded frames and identical comparison PCM in independent decoder. Raw MP4 and partials only verified by owner receipt. |
| Qualified original motion comparison | `tmp/fp060-manim-motion-4epnn6nw`, Manim `a48f5a4a3f94ccf3955e15c286cc54d5078e89b5a0410aea2e9291beb528c129`, HyperFrames `c0c66f8920d4a41abc36c87bfa6faf8d0f9d69bc3ebd66b8700d393b812e881d`, identical encoded audio `0fcb976757d9add036f6a78d822dd48131a2e90bf309e6c45b4981852fe41525`. Independent decoder PCM hashes match each other but differ from the original macOS receipt; do not treat cross-decoder PCM as byte portable. |
| Manim rerun (render complete, media validation failed) | `tmp/fp060-manim-motion-0ut4c7pi` |
| Failed Manim benchmark (preserve partial evidence) | `tmp/fp060-manim-motion-txbvf7ro` |
| Manim environment | `$HOME/.local/share/framepilot/manim-0.22.1` |
| HyperFrames environment | `$HOME/.local/share/framepilot/hyperframes-0.10.25` |

Gemma 4 12B installed digest from prior run: `c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6`. Preserve historical Qwen evidence and do not re-pull the retired model. No new paid requests authorized.

## TODO

| Task | Priority and acceptance |
| --- | --- |
| FP-041 — Background music and sound effects | High, before publication: licensed music/effects, ducking, full voice listening, pronunciation, pacing, verified peaks/loudness |
| FP-040 — Thumbnails and short-form adaptations | High: editable thumbnail, truthful title/description, source/attribution, SRT/VTT, independent portrait reflow and full review |
| FP-043 — Batch/extensible production | After accepted references: two channels, bounded queue, measured cost and review throughput; explicit publication approval |
| FP-042 — Advanced timeline/keyframe editing | Deferred until demonstrated editing need; preserve validated timing and undo/redo |
| FP-062 — Provider management and usage reporting | Optional after FP-060: exact active models, capability-aware routing, cost/usage distinction; no automatic paid fallback |
| FP-064 — Recovery and selective episode regeneration | When actual interrupted/correction workload requires it; immutable original caps, lease fencing, exact changed-episode isolation |
| FP-039 — Multilingual production | Deferred: verified scripts, voices, layout and synchronization in at least two languages |

Exact original task dependencies, extended criteria and prior evidence are in the [pre-consolidation tracker](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md#todo).

## Blocked

- **FP-063 — Controlled private activation.** Separate authorization; exact release/images, security disposition, backup/restore and rollback, isolated browser/Worker/runtime qualification. No deployment from this tracker.
- **FP-055 — Public packaged distribution.** Personal local use only; no public installer, hosting or OCI distribution approved. Review third-party artwork/model/voice/font/codec terms, SBOM, notices and source obligations.

## AI direction and spending policy

`gemma4:12b` is the sole approved model for new local inference. Optional hosted roster remains `openai/gpt-oss-120b`, `openai/gpt-5-mini`, `openai/gpt-5.2`. Exact eligibility, current dated rates, fresh explicit consent, immutable cumulative budget, reservations and recorded usage are mandatory. No silent paid fallback, budget reset or replay of ambiguous outcomes. See [provider guide](docs/ai-providers.md) and [historical policy](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md#ai-direction-and-spending-policy).

## Implemented

The following stable task IDs are closed under their original recorded scope, not necessarily every future enhancement. Full completion records and criteria are preserved in the [frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#implemented).

- [x] FP-061 — Selectable AI providers, model capabilities and reliable generation
- [x] FP-059 — Improve long-form documentary generation
- [x] FP-058 — Implement narration-synchronized choreography
- [x] FP-057 — Implement object-level animations
- [x] FP-056 — Extend the visual object library
- [x] FP-038 — Themes and reusable brand presets
- [x] FP-037 — Character animation and scene library expansion
- [x] FP-036 — Optional ComfyUI illustration provider
- [x] FP-052 — Strengthen factual and editorial review
- [x] FP-051 — Benchmark narration correction models and improve failure guidance
- [x] FP-035 — Setup, CI and release documentation
- [x] FP-054 — Clarify container storage and memory diagnostics
- [x] FP-053 — Residual dependency security and release risk disposition
- [x] FP-034 — Licensing, accessibility and editorial review
- [x] FP-033 — Performance and hardware benchmarking
- [x] FP-032 — Security and privacy review
- [x] FP-031 — Expand automated test coverage
- [x] FP-030 — Validate MVP end to end
- [x] FP-049 — Measured-duration-assisted narration correction
- [x] FP-050 — Consolidate the Creator Studio workspace
- [x] FP-048 — Improve semantic visual planning and chart provenance
- [x] FP-029 — Build export and render history UI
- [x] FP-047 — Tighten narration duration targeting
- [x] FP-027 — Embed Remotion Player and timeline preview
- [x] FP-028 — Support landscape and portrait layouts
- [x] FP-046 — Containerize studio and render worker
- [x] FP-026 — Build media preparation and caption editing UI
- [x] FP-000 — Establish repository and architecture documentation
- [x] FP-044 — Add initial Docker Compose infrastructure configuration
- [x] FP-045 — Verify local PostgreSQL in Docker Compose
- [x] FP-001 — Initialize the workspace
- [x] FP-002 — Local configuration and runtime diagnostics
- [x] FP-003 — Define storyboard and domain contracts
- [x] FP-004 — Implement the Ollama provider
- [x] FP-005 — Generate scripts and storyboards
- [x] FP-006 — Initialize Remotion compositions
- [x] FP-007 — Build the initial animation registry
- [x] FP-008 — Compile a silent timeline
- [x] FP-009 — Build the first end-to-end CLI
- [x] FP-010 — Define media provider interfaces and asset storage
- [x] FP-011 — Integrate local text-to-speech
- [x] FP-012 — Implement FFmpeg / ffprobe media utilities
- [x] FP-013 — Add caption timing and alignment
- [x] FP-014 — Compile the audio-first timeline
- [x] FP-015 — Render a narrated video
- [x] FP-016 — Implement PostgreSQL persistence
- [x] FP-017 — Implement project revision lifecycle
- [x] FP-018 — Build durable job queue and worker
- [x] FP-019 — Implement workflow orchestration
- [x] FP-020 — Add artifact caching and invalidation
- [x] FP-021 — Harden rendering jobs and cancellation
- [x] FP-022 — Implement the local application API
- [x] FP-023 — Build the Next.js studio shell
- [x] FP-024 — Build the creative brief and generation UI
- [x] FP-025 — Build the storyboard editor

## Publication gate

Accurate claims, coherent visual storytelling, meaningful motion, mobile/desktop readability, natural synchronized narration, audio mastering, exact artwork rights and full-playback review. Obtain explicit owner approval of the exact final export and publication package. Technical tests and sampled-frame inspection alone do not authorize publication.

## Historical records

All earlier requirements, evidence fingerprints and superseded commands are preserved at [3957ce2](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md) and the [original frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md).
