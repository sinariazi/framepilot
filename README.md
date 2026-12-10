# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first, AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. It turns a topic into a structured narrative, measured narration, visual scenes and reviewed video exports.

The goal is high-quality, channel-consistent content without mandatory paid AI or frame-by-frame generative video services. FramePilot coordinates established rendering and animation tools instead of rebuilding a general-purpose animation engine.

## Project status

The trusted, single-user local production workflow is verified: script/storyboard editing, narration, captions, preview, durable jobs, persistence, modular documentary assembly and MP4 export. An independently assembled 16-minute documentary demonstrated technical long-form capability, not publication quality.

- Latest reported core regression baseline: **1,881 tests passed, two skipped, 175 files** at [`8094ee5`](https://github.com/sinariazi/framepilot/commit/8094ee5); formatting, types, lint and offline diagnostic rendering passed.
- HyperFrames is the primary **experimental** visual backend. The existing Remotion workflow remains supported and unchanged in production.
- Editorial quality remains on HOLD. Automatic HyperFrames composition, production integration and publication-ready reference videos are not qualified.

See [todo.md](todo.md) for the active roadmap and links to immutable historical records.

## Capabilities

| Area | Current capability |
| --- | --- |
| Creative workflow | Scripts, storyboards, scene proposals, selective regeneration and review |
| Documentary production | Shared outline, independent chapters, measured assembly and checkpoint recovery |
| Media | Local Kokoro narration, Whisper captions, FFmpeg and reusable assets |
| Branding | Versioned channel profiles, themes, assets and approved revisions |
| Editing | Creator Studio, timeline, caption correction, narration review and explicit approval |
| Rendering | Remotion preview and export; private HyperFrames/GSAP benchmark |
| Output | 1080p landscape and portrait MP4, SRT and VTT |
| Reliability | PostgreSQL jobs, bounded retries, cancellation, immutable artifacts and historical readback |
| Optional illustrations | Opt-in local ComfyUI integration |

## Architecture

```mermaid
flowchart TD
    C["Creator / Studio"] --> W["FramePilot orchestration"]
    W --> DB[("PostgreSQL and local artifacts")]
    W --> AI["Local Ollama / optional authorized AI"]
    AI --> N["Script and modular storyboard"]
    N --> T["Kokoro narration, captions, measured timeline"]
    T --> V["Visual direction and trusted assets"]
    V --> R["Existing Remotion backend"]
    V -. experimental .-> H["HyperFrames / GSAP"]
    R --> F["FFmpeg assembly and media verification"]
    H -. private qualification .-> F
    F --> Q["Editorial review and explicit approval"]
    Q --> E["MP4 / SRT / VTT"]
```

The dashed path is experimental; it does not represent an already integrated production route.

### Design principles

- Audio determines exact frame duration and caption timing.
- Independent documentary episodes share narrative context and preserve accepted work during failures.
- Established animation tools provide composition, motion and rendering. Prefer reviewed reusable artwork and modular scenes over a new proprietary animation language.
- Current production AI output is validated typed data. Arbitrary generated HTML/JavaScript is **not** authorized; future executable composition requires qualified filesystem, network, credential and resource isolation.
- Revisions, model authorizations, usage and approval evidence remain immutable. A render does not imply editorial approval.

## Visual backend strategy

| Component | Role | Status |
| --- | --- | --- |
| Remotion / React / SVG | Existing preview and export | Qualified local workflow |
| HyperFrames 0.10.25 | HTML-based local rendering | Selected experimental backend |
| GSAP 3.14.2 | Seekable animation and choreography | Authored benchmark verified |
| Legacy FramePilot artwork | Historical compatibility and explicit diagnostic use | Retained; not the preferred visual identity |
| Curated Tabler SVGs | Vendor-neutral architecture symbols | 15 pinned MIT icons; technical study passed |
| D2 / ELK | Automatic architecture diagram layout | D2 v0.11.0; both automatic SVG layouts compiled successfully |
| Microsoft Fluent Color | Recognizable full-color object inserts | 15 bundled MIT source assets; offline preparation verified; visual approval pending |
| Private asset registry | Exact source IDs, review-bound selection by concept and style | 30 source assets; private qualification passed |
| Official provider asset acquisition | Complete available SVG/PNG icon packs and technology logos | 42 tests passed; 4,489 files indexed into 1,722 review groups; vendor review pending |
| Structured architecture preview | Bounded data plan, exact candidate icons, D2/ELK and HyperFrames | AWS and Kubernetes private pattern renders verified; shared local director structurally qualified, digest-bound private handoff verified, facts-only proposal rejected on caption validation |
| Official cloud icons | Actual provider-specific architecture | Planned, terms review required |
| New editorial SVG / Lottie assets | Illustrated environments, characters and animation | Planned, asset-specific rights review required |
| Blender / Three.js | Render vetted reusable 3D models | Planned; evaluate creator-sourced CC0 assets |
| FFmpeg / ffprobe | Assembly and media verification | Qualified |

The 23.6-second authored HyperFrames benchmark retained the original narration and captions, rendered both orientations at 30 fps, and required zero hosted AI calls. Observed render command times were 11.12 s landscape and 10.16 s portrait, compared with the prior 41.54 s and 41.09 s diagnostic. Different compositions, worker counts and timing boundaries prevent a controlled speed comparison.

The benchmark improved clarity but remained too presentation-like. The private adapter was qualified at `d31de20` and reproduced both original HyperFrames MP4 hashes. The new visual direction uses recognizable architecture symbols, labeled relationships and system boundaries for technical videos, and new editorial illustration packs for human storytelling. Existing artwork remains available for compatibility, not as the default. The corrected Tabler-based architecture study rendered both orientations with zero lint errors or warnings; visual review found it technically clear but still presentation-like. Next priorities are approved professional asset packs, D2 automatic layout, controlled AI-assisted asset selection and two complete automatically generated reference videos. Use curated standard symbols for architecture and professionally designed objects, characters and environments for editorial storytelling. Do not invent substitute art when a suitable licensed asset is available. Poly Haven, Kenney and Quaternius are free 3D source candidates; no pack has been imported or qualified yet. The initial Fluent Color pack is an illustrative-insert candidate, not an accepted channel art style.

See [HyperFrames experiment](experiments/hyperframes/README.md) for scope and execution. Free local tools do not imply unrestricted asset rights or zero electricity/hardware cost.

## AI model strategy

| Approved model | Intended responsibility |
| --- | --- |
| `qwen3:4b` | Credential-free local operations |
| `gemma4:12b` | Local creative candidate; structured generation verified; 15-shot documentary draft recovered with explicit editorial amendments; first 31.7-second opening rendered and verified; full private documentary implementation pending local execution |
| `openai/gpt-oss-120b` | Optional economical structured generation |
| `openai/gpt-5-mini` | Routine hosted creative generation |
| `openai/gpt-5.2` | Complex narrative and visual direction |

Local Ollama is the default credential-free path. Hosted intelligence uses the existing Vercel AI Gateway adapter and requires exact model eligibility, dated rates, fresh explicit consent and an operator-set cumulative budget. No silent paid fallback or budget reset. Historical model identities remain readable. Intended roles are not guarantees of creative quality.

See [AI providers](docs/ai-providers.md) and [spending policy](todo.md#ai-direction-and-spending-policy).

## Production workflow

1. Choose channel, topic, audience, duration and output format.
2. Generate and review the script and storyboard; use independent bounded episodes for longer documentaries.
3. Prepare narration, measured timing, captions and trusted media.
4. Compile visual scenes and review the exact revision.
5. Render and assemble verified video, preserving continuous narration and caption timing.
6. Review complete playback, factual claims, visual quality, brand consistency and rights before explicitly approving publication.

The accepted modular engine supports English documentary briefs of 15–20 minutes partitioned into eight to ten bounded episodes. Short-video generation supports up to 120 seconds. Requested duration is a target, not a guarantee of measured playback length. See [documentary generation](docs/documentary-generation.md) for exact limits and recovery boundaries.

## Technology and repository

| Location | Responsibility |
| --- | --- |
| `apps/studio` | Next.js, React, Tailwind Creator Studio and API |
| `apps/worker` | Durable generation, media and rendering jobs |
| `apps/cli` | Local command-line workflows |
| `packages/ai` | Ollama and optional Gateway adapters, generation |
| `packages/schemas` | Zod contracts and semantic validation |
| `packages/runtime` | Configuration and diagnostics |
| `packages/media` | Narration, captions, assets and FFmpeg |
| `packages/timeline` | Measured timing and frozen manifests |
| `packages/video` | Existing Remotion visual components |
| `packages/storage` | PostgreSQL repositories and queue persistence |
| `experiments/hyperframes` | Isolated experimental visual backend |
| `docs`, `scripts`, `e2e` | Guides, qualification utilities and browser tests |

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

## Roadmap

The [active implementation tracker](todo.md) is authoritative.

1. Deliver a complete 3–5-minute Systems of Tomorrow pilot and independently edited vertical excerpt, beginning with a narrated cold open that demonstrates a real system-state change.
2. Expand reusable mixed-scene compositions, narration-driven action and licensed music/SFX; prioritize editorial quality over more isolated architecture studies.
3. Connect the reviewed data-only scene plan to the existing Studio/Worker workflow as an opt-in backend; preserve the qualified Remotion route.
4. Complete the thumbnail, metadata, subtitles, source/rights manifest and full-playback review. Obtain explicit owner approval before publication.
5. Qualify automatic generation of a distinct technical and psychology reference without hidden authored substitution, then extend to repeatable long-form production before scaling batch workflows.

The authored quality-first pilot may use a human-reviewed script. The facts-only AI rejection is retained and will be investigated separately; it must not block visual development. See the [immediate delivery target](todo.md#immediate-delivery-target--youtube-pilot-fp-060--fp-041--fp-040).

Multilingual expansion and public packaged distribution are deferred.

## Security and licensing

Keep credentials, private media, database backups and runtime artifacts outside Git. Preserve coordinated backups and rollback paths. Never execute arbitrary model-authored code or fetch arbitrary model-supplied assets. The experimental private HOME and external working directory are not a security sandbox.

FramePilot is intended for trusted single-user local operation. Public hosting, untrusted media ingestion, packaged redistribution and blanket commercial licensing clearance are not established.

The repository uses the [MIT License](LICENSE). Third-party software, model weights, voices, fonts, artwork and media retain their own terms. Review [Remotion licensing](https://www.remotion.dev/license), [HyperFrames](https://github.com/heygen-com/hyperframes), [GSAP](https://gsap.com/standard-license/) and actual asset rights before use or distribution.

## Documentation

- [Active implementation tracker](todo.md)
- [HyperFrames experiment](experiments/hyperframes/README.md)
- [Local operation](docs/local-operation.md) and [container deployment](docs/container-deployment.md)
- [AI providers](docs/ai-providers.md) and [documentary generation](docs/documentary-generation.md)
- [Existing semantic visual planning](docs/semantic-visual-planning.md)
- [Editorial review](docs/editorial-review.md) and [test strategy](docs/test-strategy.md)
- [Security](docs/security-review.md), [dependency security](docs/dependency-security.md) and [data lifecycle](docs/data-lifecycle.md)
- [Licensing](docs/licensing-review.md) and [distribution compliance](docs/distribution-compliance.md)
