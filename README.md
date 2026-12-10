# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first, AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. Its goal is accurate, engaging, channel-consistent content without mandatory paid inference or fabricated technical illustrations.

## Project status

The existing single-user Studio/Worker/Remotion workflow supports editable scripts and storyboards, narration, captions, durable jobs, modular long-form assembly and verified MP4 exports. A technically qualified 16-minute documentary demonstrates duration capability, not publication quality. The last reported full core regression was 1,881 passed, two skipped in 175 files at `8094ee5`.

The new technical-video core lives in [packages/video/python/framepilot_video](packages/video/python/framepilot_video/README.md). Previously qualified private artwork selection, architecture rendering, narration timing, source-backed scene composition and audio mastering have been consolidated there. Historical study scripts delegate to the same implementations; there is no second maintained copy.

- Existing source-backed Kubernetes reference: 15 scenes, 165.167 seconds, original mastered audio preserved, 106 Python tests passed at the recorded reference gate.
- Last pre-refactor experimental baseline: 111 Python tests passed, with one subsequent Gemma proposal rejected before rendering. The new constrained proposal schema and package relocation passed 124 Python regression tests and formatting at `5463407`; the revised reference at `0be35b1` passed 126 Python tests, 1,884 Vitest tests (two skipped), formatting, lint and typecheck. Workspace build and browser E2E remain pending.
- HyperFrames/GSAP is a supported **private-review backend in source**, not yet an activated Studio/Worker replacement. Manim has passed a 951-frame private motion benchmark (27 exact segments, 21.439 s render, identical comparison audio); selected provisionally for technical choreography, not for production activation. The production deployment remains unchanged.
- `gemma4:12b` is the sole approved local model for new inference. Core source migration committed; actual installed-model retirement, full regression and deployed runtime cutover require local verification.
- **Publication quality remains unapproved.** First solve purposeful motion, visual continuity and automated review; then scale long-form and multi-channel production.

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
    P -. qualification only .-> M["Manim reference comparison"]
    R --> F["FFmpeg assembly and verification"]
    H --> F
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
| `packages/video/python/framepilot_video` | Maintained local technical video core: source registry, D2/HyperFrames composition, measured narration, FFmpeg mastering |
| `packages/storage` | PostgreSQL, queues, artifacts and approval |
| `experiments/hyperframes` | Historical fixtures, private qualification runners, new renderer comparison and unqualified AI planner |
| `scripts`, `docs`, `e2e` | Stable entry points, guides, qualification and browser tests |

## Visual and AI policy

Technical objects are authentic official vendor artwork or sourced, licensed generic icons. Generate diagram structure, routes, transformations, data displays and valid code, not replacement illustrations for existing technology. Missing or ambiguous source assets block the affected scene. Clearly label simulated examples, illustrative data and mock execution. Source identity, editorial approval and usage rights are separate.

| Tool | Role |
| --- | --- |
| Gemma 4 12B | Local narrative, technical direction and future visual review |
| Remotion | Existing qualified application preview/export |
| HyperFrames 0.10.25 / GSAP 3.14.2 | Trusted HTML composition and seekable animation |
| D2 v0.11.0 / ELK | Automatic bounded technical graph layout |
| Manim 0.22.1 | Technically qualified moving-camera reference; visual and integration gates pending |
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

Commands: `verify-catalog`, `stage-catalog`, `render-architecture`, `render-graph-motion`. The optional native Manim graph backend consumes a reviewed graph scene and two fingerprint-bound measured narration cues. It produces a silent private preview with per-action frame evidence; its first real native run is pending. Catalogs and reviewed plans are fingerprint-bound. Rendering requires explicit private-review opt-in, an external pinned renderer environment and a data-only validated plan. Local Kokoro speech synthesis is explicit (`--narrate`); no hosted request is made. See [core usage](packages/video/python/framepilot_video/README.md).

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

## Roadmap

The [active implementation tracker](todo.md) is authoritative. Stop repeated full-documentary experiments until the 30–45-second quality gate is met. The first matched Manim/HyperFrames benchmark passed; Manim reduced near-static content samples from 84.81% to 41.77%. The revised reference passed exact media checks and improved sampled typography and framing. Qualify the new reusable graph-motion backend, extend its bounded scene modes and visual review, and deliver an accepted 3–5-minute technical pilot with an independently edited vertical excerpt, audio finishing, thumbnail and source/rights package. Then connect the qualified path to the existing durable Studio/Worker workflow and qualify distinct automatically generated topics. No automatic publication.

## Security and licensing

Keep credentials, private media, database backups and runtime artifacts outside Git. Preserve coordinated backups and rollback paths. Never execute arbitrary model-authored code or fetch arbitrary model-supplied assets. The private renderer HOME and external working directory are not a security sandbox.

FramePilot is intended for trusted single-user local operation. Public hosting, untrusted media ingestion, packaged redistribution and blanket commercial licensing clearance are not established.

The repository uses the [MIT License](LICENSE). Third-party software, model weights, voices, fonts, artwork and media retain their own terms. Review [Remotion licensing](https://www.remotion.dev/license), [HyperFrames](https://github.com/heygen-com/hyperframes), [GSAP](https://gsap.com/standard-license/) and actual asset rights before use or distribution.

## Documentation

- [Active implementation tracker](todo.md)
- [Maintained technical-video core](packages/video/python/framepilot_video/README.md)
- [Historical benchmarks and new experiments](experiments/hyperframes/README.md)
- [Local operation](docs/local-operation.md) and [container deployment](docs/container-deployment.md)
- [AI providers](docs/ai-providers.md) and [documentary generation](docs/documentary-generation.md)
- [Existing semantic visual planning](docs/semantic-visual-planning.md)
- [Editorial review](docs/editorial-review.md) and [test strategy](docs/test-strategy.md)
- [Security](docs/security-review.md), [dependency security](docs/dependency-security.md) and [data lifecycle](docs/data-lifecycle.md)
- [Licensing](docs/licensing-review.md) and [distribution compliance](docs/distribution-compliance.md)
