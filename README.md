# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first, AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. Its goal is accurate, engaging, channel-consistent content without mandatory paid inference or fabricated technical illustrations.

## Project status

FramePilot has a qualified single-user Studio/Worker/Remotion workflow for editable scripts and storyboards, narration, captions, durable jobs, modular long-form assembly and verified MP4 exports. A technically qualified 16-minute documentary demonstrates duration capability, not publication quality.

The [maintained technical-video core](packages/video/python/framepilot_video/README.md) provides source-backed artwork, reviewed graph scenes, measured narration, D2/HyperFrames composition, native Manim graph motion and FFmpeg verification/mastering. The two private rendering paths are not yet integrated into Studio/Worker.

| Qualification | Latest verified result |
| --- | --- |
| TypeScript unit regression | 1,884 passed, 2 skipped, 176 files; lint, typecheck and formatting passed at `f21416a` |
| Python regression | 137 passed (19 maintained, 118 research) at `790b7cc`, including native catalog bridge |
| Native Manim graph preview | 306 exact frames at 30 FPS, 7/7 action segments, 10.2 s; post-cleanup render 3.856 s and identical original MP4 SHA-256 |
| Source-backed HyperFrames documentary | 165.167 s, 15 scenes, original mastered narration retained |
| Build and existing Remotion visuals | Workspace build passed with two tracing warnings; all 18 platform reference frames matched exactly; five visual comparator tests passed |
| Studio browser fixtures | Standard 52 passed/4 skipped; modular 52 passed/4 skipped; focused 10/10 at `8b8c2b5`. No failures; explicit Gemma test model isolation resolved the prior regression. Four opt-in real-media cases subsequently passed at `8be6b36` (all 56 distinct browser cases passed across runs). The two conditional PostgreSQL cases subsequently passed in the focused 8/8 modular route suite at `522d5e0` |
| Isolated real database integration | At `522d5e0`: modular route 8/8, including both conditional PostgreSQL tests; compiled channel browser 2/2; migrations 1–23 and persisted records verified, zero external inference, zero unintended channel jobs. Existing compiled Studio output reused; disposable database removed |
| AWS v3 private audiovisual baseline | Verified at `0baf5f7`: 89.1 s, 2,673 frames, eight browser passes; three clips/eight speech chunks reused, exact uploaded video/plan/asset receipts, 1080p30, matched audio duration, zero new LLM requests. Visual quality HOLD: 86.07% near-static adjacent samples at 5 fps, 320×180, mean RGB difference below 0.25; repeated cards, small typography and limited semantic motion. |
| Native narrated AWS comparison | Qualified at `790b7cc`: 300 frames, six exact segments, 4.389 s native rendering, matching original 24 kHz narration, nine uploaded fingerprints independently matched. Full-frame near-static intervals: HyperFrames 42/49 (85.7%), Manim 36/49 (73.5%); central crop 42/49 and 30/49 (61.2%). Both visual treatments remain on quality HOLD. |
| External ReelForge hybrid benchmark | Qualified rendering at `72e8846`: 300 frames, 10 s, 37.812 s render, matching narration across all three videos. Near-static intervals 11/49 (22.4%) versus HyperFrames 42/49 and Manim 36/49; creative FAIL due to sparse labels/line, absent visible captions and official artwork, unclear event and processing. Full upstream agent workflow not tested. |
| External OpenMontage Atelier benchmark | Pinned `d56b9ab`; Codex-directed bespoke Atelier workflow, upstream render and frame review, one targeted revision. Reviewed frames show request receipt, route selection, event formation and transfer, and Lambda reading the same fields. Independent uploaded-media review confirms material improvement over the three matched candidates; exact SHA, frame count, decoded audio and motion measurements independently verified. Comparative creative PASS for one scene only. 300 frames, 1080p30, 10.000 s, original narration copied unchanged; zero additional provider spending. |
| Psychology Atelier pilot | Original eight-scene character-driven composition, 171-word research-grounded script, shared measured narration and media verification implemented in `experiments/atelier/psychology` and `scripts/fp060-psychology-atelier.py`. At `8082ff5`, 140 Python tests and syntax passed; measured narration 70.000 s / 2,100 frames, 16 cues, 239-frame opening. Isolated storyboard and opening technically qualified; independent review found unnatural phone motion and quiet narration. Revised opening independently verified and comparatively accepted for private pilot; audio-only mastering smoke passed. Full 70-second film rendered at `f89d64b`: four verified segments, 140 Python tests, exact 2,100 frames, original 16 cues, final -15.31 LUFS/-1.91 dBTP. Independent uploaded-media verification and sampled frame review pass for an authored private educational pilot; premium quality and autonomous generation remain unqualified. |
| Remaining gates | [Active roadmap](todo.md): storage recovery, repeatable automatic video quality, audio/packaging, owner review and controlled activation. Blender experiments retired. |

Seven obsolete one-off HyperFrames study files (1,325 lines) were retired from main; the exact pre-cleanup tree is preserved on [the archive branch](https://github.com/sinariazi/framepilot/tree/archive/fp060-before-external-evaluation). Local post-cleanup regression passed 137/137.

The authored Manim comparison is archived in [Git history](https://github.com/sinariazi/framepilot/tree/17cab2e1a7054fa282fb0e07a4a2df585d1ba554/experiments/hyperframes). The current native graph preview is accepted for private technical review only. **Publication is not approved.** No deployment changed.

## Architecture

```mermaid
flowchart TD
    C["Creator / Studio / CLI"] --> W["Durable orchestration and revisions"]
    W --> DB[("PostgreSQL and local artifacts")]
    W --> AI["Gemma 4 / explicitly authorized hosted AI"]
    AI --> N["Validated script and storyboard"]
    N --> T["Measured narration and captions"]
    T --> V["Reviewed visual direction and trusted assets"]
    V --> R["Existing Remotion route"]
    V -. opt-in local CLI .-> P["Maintained source-backed technical-video core"]
    P --> H["D2 / HyperFrames / GSAP"]
    P --> M["Native Manim graph motion"]
    R --> F["FFmpeg assembly and verification"]
    H --> F
    M --> F
    F --> Q["Full editorial review and approval"]
    Q --> E["MP4 / SRT / VTT"]
```

The Python core is shared source code and has a supported local CLI. The dotted edges do not represent production Studio/Worker activation. Do not execute arbitrary model-authored HTML, JavaScript or Python.

| Location | Responsibility |
| --- | --- |
| `apps/studio` | Creator Studio and local API |
| `apps/worker` | Durable generation, media and rendering jobs |
| `apps/cli` | Existing TypeScript command-line workflows |
| `packages/ai` | Model providers and validated creative direction |
| `packages/schemas` | Shared Zod contracts |
| `packages/runtime` | Configuration and diagnostics |
| `packages/media` | Kokoro, captions and media provider adapters |
| `packages/timeline` | Measured timing and frozen manifests |
| `packages/video/src` | Existing Remotion visual components |
| `packages/video/python/framepilot_video` | Maintained local technical video core: source registry, D2/HyperFrames, native Manim graph motion, measured narration, FFmpeg mastering |
| `packages/storage` | PostgreSQL, queues, artifacts and approval |
| `experiments/hyperframes` | Retained research fixtures, compatibility regressions and catalog-constrained AI planner |
| `scripts`, `docs`, `e2e` | Stable entry points, guides, qualification and browser tests |

## Visual and AI policy

Technical objects are authentic official vendor artwork or sourced, licensed generic icons. Generate diagram structure, routes, transformations, data displays and valid code, not replacement illustrations for existing technology. Missing or ambiguous source assets block the affected scene. Clearly label simulated examples, illustrative data and mock execution. Source identity, editorial approval and usage rights are separate.

| Tool | Role |
| --- | --- |
| Gemma 4 12B | Local narrative, technical direction and future visual review |
| Remotion | Existing qualified application preview/export |
| HyperFrames 0.10.25 / GSAP 3.14.2 | Trusted HTML composition and seekable animation |
| D2 v0.11.0 / ELK | Automatic bounded technical graph layout |
| Manim 0.22.1 | Qualified private native graph rendering; camera, narration, portrait and integration gates pending |
| Kokoro / Whisper / FFmpeg | Local measured audio, captions, assembly and mastering |
| Official vendor packs, Tabler and Fluent | Source-verified artwork candidates; review required |

The existing private catalog contains 4,489 candidate files in 1,722 review groups. AWS, Google Cloud, Kubernetes, Anthropic, Git and Kafka are represented, but coverage and exact rights are incomplete; Azure, Docker and OpenAI remain gaps. Curated Tabler and Fluent source bundles are retained with original license text and Git blob fingerprints. No blanket commercial permission is implied.

### Models

| Approved model | Role |
| --- | --- |
| `gemma4:12b` | Only new local generation model |
| `openai/gpt-oss-120b` | Optional economical structured generation |
| `openai/gpt-5-mini` | Optional routine hosted creative generation |
| `openai/gpt-5.2` | Optional demanding creative direction |

Hosted requests require exact eligibility, fresh explicit consent, dated rates and a cumulative budget. No silent paid fallback. Qwen identities in historical receipts and pinned old tests are readback-only, not a reason to install or use the retired model. See [AI providers](docs/ai-providers.md).

## Technical-video CLI

Use the maintained entry point rather than adding new standalone pilot scripts:

```bash
pnpm video:local --help
pnpm test:video:python
```

Commands: `verify-catalog`, `stage-catalog`, `render-architecture`, `render-graph-motion`, `render-catalog-graph`. The optional native Manim graph backend consumes a reviewed graph scene and two fingerprint-bound measured narration cues. It produces a silent private preview with per-action frame evidence; its first real native run passed at `17cab2e`. Catalogs and reviewed plans are fingerprint-bound. Rendering requires explicit private-review opt-in, an external pinned renderer environment and a data-only validated plan. Local Kokoro speech synthesis is explicit (`--narrate`); no hosted request is made. See [core usage](packages/video/python/framepilot_video/README.md).

## Getting started

### Source development

Use Git, Node.js 22 LTS (at least 22.13 and below 23), pnpm 12.25.1, Docker with Compose, native Ollama, FFmpeg and the media prerequisites in the [local operation guide](docs/local-operation.md).

```bash
git clone https://github.com/sinariazi/framepilot.git
cd framepilot

npm install --global --ignore-scripts pnpm@12.25.1
pnpm install --frozen-lockfile

pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:video:python
pnpm build
```

Browser regression uses the isolated fixture environment:

```bash
pnpm test:e2e:install
pnpm test:e2e
```

Inspect any generated Next.js file changes before committing. Work directly on main, preserve evidence and run the applicable checks.

### Local runtime

Follow [local operation](docs/local-operation.md) and [container deployment](docs/container-deployment.md) for database, migrations, model and media preparation. Never overwrite an existing `.env` or reuse live databases for tests.

```bash
# Terminal 1 — after database and media preparation
pnpm dev:worker

# Terminal 2
pnpm dev
```

Open [Studio](http://127.0.0.1:3000) and check `/api/health`. Do not run native processes alongside their container replacements or expose local services to an untrusted network. A source commit is not deployment authorization.

## Roadmap and disk space

The [active implementation tracker](todo.md) is the sole execution queue. First recover local disk space using [storage cleanup and retention](docs/storage-cleanup.md). Then produce two automatically directed 60–90-second reference videos on fresh topics using existing reusable assets, measured narration and the existing Remotion path (optional maintained technical components only when useful). Finish audio/packaging, prove repeatability and obtain owner approval before activating a new runtime or publishing. Do not introduce new engines or video-generation APIs. Blender/Snow cinematic work is retired; [prior source and evidence](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/docs/cinematic-quality-plan.md) are historical, not instructions. Preserve live data, required rollback and accepted media. No automatic publication.

## Security and licensing

Keep credentials, private media, database backups and runtime artifacts outside Git. Preserve coordinated backups and rollback paths. Never execute arbitrary model-authored code or fetch arbitrary model-supplied assets. The private renderer HOME and external working directory are not a security sandbox.

FramePilot is intended for trusted single-user local operation. Public hosting, untrusted media ingestion, packaged redistribution and blanket commercial licensing clearance are not established.

The repository uses the [MIT License](LICENSE). Third-party software, model weights, voices, fonts, artwork and media retain their own terms. Review [Remotion licensing](https://www.remotion.dev/license), [HyperFrames](https://github.com/heygen-com/hyperframes), [GSAP](https://gsap.com/standard-license/) and actual asset rights before use or distribution.

## Documentation

- [Active implementation tracker](todo.md)
- [Storage cleanup and retention](docs/storage-cleanup.md)
- [Maintained technical-video core](packages/video/python/framepilot_video/README.md)
- [Historical benchmarks (reference only)](experiments/hyperframes/README.md)
- [Local operation](docs/local-operation.md) and [container deployment](docs/container-deployment.md)
- [AI providers](docs/ai-providers.md) and [documentary generation](docs/documentary-generation.md)
- [Existing semantic visual planning](docs/semantic-visual-planning.md)
- [Editorial review](docs/editorial-review.md) and [test strategy](docs/test-strategy.md)
- [Security](docs/security-review.md), [dependency security](docs/dependency-security.md) and [data lifecycle](docs/data-lifecycle.md)
- [Licensing](docs/licensing-review.md) and [distribution compliance](docs/distribution-compliance.md)
