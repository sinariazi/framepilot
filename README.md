# FramePilot

**From idea to motion.**

[![Status: MVP verified](https://img.shields.io/badge/status-MVP%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Architecture: Local-first](https://img.shields.io/badge/architecture-local--first-0f766e)
![TypeScript](https://img.shields.io/badge/TypeScript-implemented-3178c6)

FramePilot is a local-first, AI-assisted video production engine designed to turn ideas, scripts, and educational content into animated videos using **Ollama, React, and Remotion**.

Rather than generating every frame with an expensive video diffusion model, FramePilot aims to combine language-model reasoning with reusable animation components, structured storyboards, local voice synthesis, and deterministic programmatic rendering.

The creator remains in control of the narrative, visual identity, and final output.

## Project status

**MVP verified — M4 gate passed on 2026-12-01.** FramePilot supports a real local-first topic-to-video workflow: schema-validated Ollama generation, storyboard editing and selective AI proposals, immutable approval, Kokoro narration, Whisper captions, measured Remotion preview and verified MP4/SRT/VTT export in 1080p landscape and portrait. PostgreSQL persistence, durable jobs, retries, cancellation, restart recovery, asset reuse and historical exports are verified. Docker Studio and worker deployment is verified with native Ollama on macOS ARM64.

The formal MVP acceptance gate passed 415/415 Vitest tests across 49 files, 24/24 Chromium browser tests, workspace lint/typecheck/build and all API smoke checks. Three real exports passed independent HTTP byte verification (9/9 MP4/SRT/VTT hashes and sizes), FFprobe checks and full decoding. The maintainer confirmed complete narrated playback and subtitle synchronization in both orientations. Unchanged scenes retained their audio IDs and captions across revisions. See [MVP acceptance evidence](docs/mvp-acceptance.md) and [todo.md](todo.md).

**M5 quality and release readiness — FP-031 through FP-034 review acceptance complete on 2026-12-02.** Clean-checkout and visual regression, security controls, native/container workflows and a prepared 8m35s long-form project are verified (540 Vitest and 34 Playwright at the earlier FP-054 baseline). See [test strategy](docs/test-strategy.md), [security review](docs/security-review.md) and [performance benchmarks](docs/performance-benchmark.md). On the tested Apple M4 with 16 GiB unified memory, native render concurrency four is an opt-in: the 15458-frame fixture rendered in 251.982s versus the historical concurrency-one 822.771s; Docker concurrency one rendered it in 1086.213s. Different host states and execution paths limit comparison. Universal default remains one; retain one heavy workload at a time. A usable trusted single-user local MVP, not a release-certified product or public/untrusted-media service. Duration targeting and factual accuracy remain best-effort. FP-034 completed scoped license inventory, keyboard/contrast tests and eleven maintainer-reported manual accessibility checks; the maintainer adopted the [editorial publication review](docs/editorial-review.md) and confirmed repository icon/fixture rights. See [accessibility review](docs/accessibility-review.md) and [licensing review](docs/licensing-review.md). FP-053 and FP-054 are complete within the bounded trusted-local deployment scope; see [dependency security](docs/dependency-security.md) and [container deployment](docs/container-deployment.md). The maintainer has deferred public packaged distribution and accepted continued personal local use of Remotion 4.0.547 within applicable terms. [FP-055 distribution compliance](docs/distribution-compliance.md) remains unresolved and mandatory before public packaged-distribution qualification. FP-035 private local qualification accepted on 2026-12-02: fresh-clone installation, eleven fresh database migrations, five integration suites, isolated database and 807-file media recovery, operational guide and three successful CI runs. See [local operation](docs/local-operation.md). FP-051 source acceptance complete: two local Qwen3 and two Granite benchmark runs, unchanged Qwen3 default, explicit failure guidance, 550 Vitest and 35 browser checks. See [narration correction benchmark](docs/narration-correction-benchmark.md). FP-052 source acceptance complete: narrow deterministic compound-interest arithmetic checks, unverified numerical hints and independent proposal advisories, with 559 Vitest and 37 Chromium checks at fc86898. See [editorial review](docs/editorial-review.md). FP-051/FP-052 consolidated Studio deployment verified on 2026-12-03: 406 API/export checks, 36 feature checks (four browser tests), 198 deployment checks; original Worker, PostgreSQL and production data preserved. See [container deployment](docs/container-deployment.md). M6 FP-036 is in progress; optional [local ComfyUI integration](docs/comfyui-provider.md) is not yet implemented. No publication or release tag authorized. No blanket commercial-use or accessibility certification, public installer/image release or hosted-service approval. No mandatory paid cloud AI API is required for the verified workflow.

## Contents

- [Vision](#vision)
- [Planned capabilities](#planned-capabilities)
- [System architecture](#system-architecture)
- [Production pipeline](#production-pipeline)
- [Scene specification](#scene-specification)
- [Technology stack](#technology-stack)
- [Proposed repository structure](#proposed-repository-structure)
- [Reliability, security and privacy](#reliability-security-and-privacy)
- [Development roadmap](#development-roadmap)
- [Getting started](#getting-started)
- [License](#license)

## Vision

Producing engaging educational videos involves research, writing, illustration, animation, narration, editing, and rendering. Many of these steps are repetitive, yet creative judgment cannot be replaced by automation alone.

FramePilot is designed to:

- Reduce repetitive production work without sacrificing editorial control.
- Make animated storytelling accessible to individual creators and developers.
- Keep the core workflow local and independent of mandatory cloud AI subscriptions.
- Produce consistent visual styles through reusable, composable animation templates.
- Separate creative AI generation from reliable, testable video rendering.
- Support incremental editing: regenerate a scene rather than rebuilding an entire video.

### Intended use cases

Educational explainers, technical tutorials, philosophical and psychological visual essays, minimalist stick-figure storytelling, animated infographics, whiteboard-style animations, and short-form social content.

## Planned capabilities

| Capability | Target |
| --- | --- |
| Script generation | Topic, audience, tone, duration and narrative structure |
| Storyboard generation | Schema-constrained scene planning with Ollama |
| Animation library | Typography, SVG characters, charts, diagrams and transitions |
| Scene editor | Review, reorder, customize and selectively regenerate scenes |
| Voice narration | Local text-to-speech through a replaceable provider |
| Audio synchronization | Measured audio duration and timestamped captions |
| Video preview | Interactive preview with Remotion Player |
| Video export | Local MP4 rendering through Remotion |
| Multiple formats | Landscape 16:9 and portrait 9:16 with responsive layouts |
| Project persistence | Local project versions, assets and render history |
| Optional visual generation | Local image generation through ComfyUI |

## System architecture

### High-level design

FramePilot starts as a **modular monolith with a separate local background worker**. This keeps deployment simple while isolating long-running inference, synthesis and render tasks from interactive HTTP requests. Docker Compose provides verified local PostgreSQL, Studio and an opt-in production worker with containerized narration, caption alignment and rendering; Ollama can run natively on the host. See [container deployment](docs/container-deployment.md). No Kubernetes, distributed broker, or cloud storage is required for the initial single-user application.

```mermaid
flowchart TB
    User["Creator"] --> UI["Next.js Studio<br/>Project editor · Storyboard · Timeline"]
    UI --> API["Node.js application API"]
    UI --> Player["Remotion Player"]

    subgraph Core["Application layer"]
        API --> Projects["Project and revision service"]
        API --> Orchestrator["Workflow orchestrator"]
        Orchestrator --> Validator["Scene schema validation<br/>Zod + semantic checks"]
        Validator --> Compiler["Timeline compiler"]
        Orchestrator --> Jobs["Durable job queue"]
    end

    subgraph Persistence["Local persistence"]
        DB[("PostgreSQL<br/>Projects · Revisions · Jobs")]
        Assets[("Local filesystem<br/>Assets · Audio · Exports")]
    end

    Projects --> DB
    Jobs --> DB
    Jobs --> Worker["Local background worker"]
    Worker --> Orchestrator
    Worker --> LLM["Ollama<br/>Script and storyboard"]
    Worker --> TTS["TTS adapter<br/>Kokoro / Piper"]
    Worker -.-> ImageGen["Optional ComfyUI<br/>Image generation"]
    Worker --> Align["Alignment / transcription<br/>Whisper or TTS timings"]
    Worker --> Renderer["Remotion Renderer<br/>Headless Chromium"]
    Worker --> Assets

    Compiler --> Manifest["Versioned video manifest"]
    Manifest --> Player
    Manifest --> Renderer
    Registry["Trusted React / SVG<br/>Animation component registry"] --> Player
    Registry --> Renderer
    Assets --> Player
    Assets --> Renderer
    Renderer --> Media["FFmpeg / ffprobe<br/>Media inspection and post-processing"]
    Media --> Assets
    Assets --> Output["MP4 · Captions · Project assets"]
```

### Component responsibilities

| Component | Responsibility |
| --- | --- |
| Studio | Capture the creative brief, edit the storyboard, preview and approve revisions |
| Application API | Validate requests, manage projects, enqueue jobs and report progress |
| Workflow orchestrator | Coordinate stages, dependencies, retries, approvals and artifact reuse |
| Ollama adapter | Generate narrative and structured scene proposals via the local API |
| Scene validator | Validate schemas, supported scene types, asset references and practical limits |
| Timeline compiler | Resolve measured audio lengths, frame ranges, transitions and caption timing |
| Component registry | Map approved scene types to developer-authored React components |
| Media adapters | Generate speech, optional images, and aligned caption timestamps |
| Render worker | Render a frozen video manifest into a media file outside the request lifecycle |
| Persistence | Store revision metadata and job state in PostgreSQL; store media files on disk |

### Key architectural decisions

**AI generates data, not executable code.** The language model selects scene types and proposes typed properties. A trusted component registry interprets them. Arbitrary generated JSX, JavaScript, shell commands and file paths are not executed.

**One composition model for preview and export.** Remotion Player and the renderer consume the same manifest and component registry, minimizing discrepancies between the editor and final video.

**Audio-first timeline compilation.** The storyboard contains estimated durations, but actual voice audio determines the final scene lengths. Timestamps are converted to frame boundaries consistently to avoid accumulated drift.

**Provider abstraction.** LLM, TTS, image generation and transcription services sit behind typed interfaces. Ollama is the initial LLM provider; replacing a model or provider should not require rewriting the video engine.

**Local-first persistence.** PostgreSQL runs in Docker Compose with a persistent named volume; media remain on the local filesystem. The local worker uses PostgreSQL transactions for durable job claims. Redis and object storage are deferred until justified by measured workload.

## Production pipeline

```mermaid
sequenceDiagram
    actor C as Creator
    participant S as Studio / API
    participant W as Workflow worker
    participant O as Ollama
    participant M as Media providers
    participant T as Timeline compiler
    participant R as Remotion

    C->>S: Submit topic, audience, style and target duration
    S->>W: Enqueue generation job
    W->>O: Generate script and structured storyboard
    O-->>W: Candidate scene specification
    W->>W: Validate schema and semantic constraints
    W-->>S: Save draft revision
    S-->>C: Review and edit script and scenes
    C->>S: Approve revision
    S->>W: Enqueue media preparation
    W->>M: Synthesize narration and resolve assets
    M-->>W: Audio, assets, caption timings
    W->>T: Compile validated scenes and measured durations
    T-->>W: Frozen video manifest
    W-->>S: Manifest and preview readiness
    S-->>C: Interactive preview
    C->>S: Request export
    S->>W: Enqueue render job for exact revision
    W->>R: Render manifest using trusted components
    R-->>W: Rendered video
    W->>W: Verify media and record output metadata
    W-->>S: Export path and completion status
    S-->>C: Download video
```

Each stage produces a versioned artifact. Edits invalidate dependent artifacts only: changing one scene's narration, for example, invalidates that scene's audio, affected timeline offsets and the final export, but not unrelated illustrations.

### Workflow states

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Generating
    Generating --> Review
    Review --> Draft: Edit or regenerate
    Review --> Preparing: Approve revision
    Preparing --> Ready
    Ready --> Rendering
    Rendering --> Completed
    Generating --> Failed
    Preparing --> Failed
    Rendering --> Failed
    Failed --> Generating: Retry generation
    Failed --> Preparing: Retry media preparation
    Failed --> Rendering: Retry render
    Completed --> [*]
```

Retries resume the appropriate failed stage using its persisted inputs. Cancellation is supported at stage boundaries and for interruptible subprocesses; a cancelled job must not be marked completed.

## Scene specification

The central contract is a typed, versioned storyboard. The shared package `@framepilot/schemas` defines version 1 contracts, structural JSON Schema export and semantic validation. See [domain contracts](docs/schema-contracts.md) and [example storyboard](examples/storyboard.json). These contracts passed local verification (FP-003). Ollama can propose structured output using a JSON Schema; the application validates it with Zod and rejects unsupported scene types or malformed properties.

Example **proposed** storyboard (durations are estimates, not final frame counts):

```json
{
  "schemaVersion": 1,
  "title": "The Power of Consistency",
  "format": {
    "width": 1920,
    "height": 1080,
    "fps": 30
  },
  "themeId": "minimal-ink",
  "scenes": [
    {
      "id": "intro",
      "type": "typography",
      "estimatedDurationSec": 5,
      "narration": "Small actions repeated over time can create remarkable results.",
      "props": {
        "headline": "The Power of Consistency",
        "animation": "fade-up"
      }
    },
    {
      "id": "growth",
      "type": "line-chart",
      "estimatedDurationSec": 8,
      "narration": "Progress is rarely linear. Consistent effort makes improvement possible.",
      "props": {
        "title": "Illustrative progress over time",
        "xLabel": "Time",
        "yLabel": "Progress",
        "values": [1, 2, 2, 4, 5, 8, 13],
        "animation": "draw-line"
      }
    }
  ]
}
```

The timeline compiler adds resolved asset IDs, audio durations, start frames, duration in frames, caption cues and transition parameters to generate the render manifest. The renderer receives only validated, resolved data.

### Animation registry

| Scene type | Visual treatment |
| --- | --- |
| Typography | Kinetic text, word highlights and animated titles |
| Stick figure | Reusable SVG characters, poses, expressions and simple motion |
| Diagram | Animated nodes, connections and process flows |
| Line / bar chart | Data-driven chart drawing and comparisons |
| Whiteboard | SVG stroke reveal and progressive annotations |
| Illustration | Framed images, camera pans, zoom and parallax |
| Quote | Editorial text layout and emphasis |
| Comparison | Split-screen contrast and before/after storytelling |

For the MVP, implement typography, stick figures, diagrams and a simple chart before expanding the library.

## Technology stack

| Layer | Proposed technology |
| --- | --- |
| Frontend | [Next.js](https://nextjs.org/), React, TypeScript |
| UI | Tailwind CSS, shadcn/ui |
| Application runtime | Node.js |
| Local language models | [Ollama](https://ollama.com/) |
| Structured output validation | [Zod](https://zod.dev/) |
| Video preview | [Remotion Player](https://www.remotion.dev/docs/player/) |
| Video rendering | [Remotion](https://www.remotion.dev/), Chromium |
| Animation | React, SVG, CSS, Remotion interpolation and springs |
| Speech synthesis | Kokoro or Piper, behind a provider interface |
| Caption alignment | TTS timing metadata or [Whisper](https://github.com/openai/whisper) |
| Optional image generation | [ComfyUI](https://github.com/Comfy-Org/ComfyUI) |
| Media tooling | [FFmpeg](https://ffmpeg.org/) and ffprobe |
| Persistence | PostgreSQL 16 in Docker Compose, local filesystem |
| Local infrastructure | Docker Desktop / Engine, Docker Compose |
| Testing | Vitest, Playwright, fixture-based rendering tests |

The exact models, package versions and TTS runtime will be selected during implementation according to hardware performance, output quality and licensing.

## Proposed repository structure

```text
framepilot/
├── apps/
│   ├── studio/                 # Next.js editor and application API
│   └── worker/                 # Local background jobs and rendering
├── packages/
│   ├── core/                   # Domain types and workflow orchestration
│   ├── schemas/                # Zod schemas and JSON Schema contracts
│   ├── runtime/                # Local configuration and diagnostics
│   ├── ai/                     # Ollama adapter and versioned prompts
│   ├── media/                  # TTS, captions, assets, FFmpeg adapters
│   ├── timeline/               # Frame calculation and manifest compiler
│   ├── video/                  # Remotion compositions and registry
│   │   ├── scenes/
│   │   ├── themes/
│   │   └── transitions/
│   └── storage/                # PostgreSQL repositories and job persistence
├── tests/                      # Integration and render fixtures
├── docs/                       # Architecture decisions and guides
├── examples/                   # Sample storyboard and video manifests
├── data/                       # Local runtime data (gitignored)
├── compose.yaml               # Local infrastructure
├── .env.example               # Local configuration template
├── .dockerignore              # Container build exclusions
├── todo.md                    # Implementation tracker
├── README.md
└── LICENSE
```

A lightweight workspace monorepo is the proposed organization; package boundaries are logical modules, not independent network services.

## Reliability, security and privacy

- **Validation:** Check model output with schema and semantic rules; use bounded repair attempts and surface errors for editorial review.
- **Durable jobs:** Persist job state, stage, attempts, progress and revision ID. Use atomic job claims, leases and recovery after worker restarts. Retry transient failures with bounded backoff.
- **Artifact caching:** Hash normalized inputs, provider/model versions and relevant settings. Use atomic writes and verify artifacts before reuse.
- **Reproducibility:** Freeze manifests, asset hashes, component versions, FPS and random seeds. Rendering should be repeatable in a pinned runtime; AI generation itself is not guaranteed deterministic.
- **Resource management:** Limit concurrent model inference and rendering according to available memory, disk space and GPU/CPU capacity. Apply process timeouts and allow cancellation.
- **Security:** Bind local services to loopback by default, restrict asset paths to the workspace, validate uploaded media, avoid shell interpolation and disable unapproved remote asset access. Treat all model outputs as untrusted data.
- **Privacy:** Keep scripts, narration and media on the local machine by default. Optional external providers must be explicitly configured.
- **Quality:** Test schema failures, timeline rounding, scene boundaries, caption overlap, render dimensions, audio duration and output integrity. Use representative visual regression fixtures.
- **Editorial and licensing review:** Verify factual claims, respect copyright and voice consent, track asset provenance, and review third-party model, voice, font, media and software licenses before commercial use.

### Trade-offs

| Decision | Benefit | Limitation |
| --- | --- | --- |
| Template-driven rendering | Reliable, editable, consistent output | Requires a strong component library for visual variety |
| Local AI inference | Privacy and no mandatory per-request API fees | Quality, speed and model size depend on hardware |
| Audio-first timing | More natural narration synchronization | Audio edits may shift downstream scene timing |
| PostgreSQL and local worker | Durable transactions and portable local setup | Requires a running database container; application remains single-user |
| Human approval before export | Better quality and factual control | Not fully hands-off production |

## Development roadmap

This section is a high-level roadmap; [todo.md](todo.md) is the authoritative task tracker.

### Phase 1 — Proof of concept

- [ ] Initialize TypeScript workspace and Remotion composition.
- [ ] Connect to Ollama and validate structured storyboard output.
- [ ] Build four reusable scene types.
- [ ] Render a 30–60 second silent or manually narrated test video.
- [ ] Add schema and timeline unit tests.

### Phase 2 — Narration and orchestration

- [ ] Implement a local TTS adapter and measure audio durations.
- [ ] Compile the frame-accurate timeline and caption cues.
- [ ] Add PostgreSQL project revisions, asset storage and persistent jobs.
- [ ] Introduce worker progress, cancellation, bounded retries and artifact caching.
- [ ] Produce a complete narrated educational video locally.

### Phase 3 — Creator studio

- [ ] Create the Next.js project dashboard and storyboard editor.
- [ ] Implement scene-level editing, regeneration and approval.
- [ ] Embed Remotion Player for preview.
- [ ] Export 1080p landscape and portrait videos with responsive templates.
- [ ] Add end-to-end and representative visual regression tests.

### Phase 4 — Advanced production

- [ ] Expand character animation, infographics and visual themes.
- [ ] Integrate optional ComfyUI image generation.
- [ ] Add multilingual narration and caption export.
- [ ] Support thumbnails, short-form adaptations and reusable brand presets.
- [x] Benchmark a real prepared 8–12 minute video on native and container runtimes (FP-033; see measured scope and limitations).

### MVP acceptance criteria

A creator can enter a topic, generate and edit a valid storyboard, synthesize narration locally, preview the resulting timeline and export a playable 1080p MP4 with synchronized captions. A failed generation or render is recoverable without regenerating unrelated assets. No mandatory paid cloud AI API is required.

## Getting started

The PostgreSQL Compose configuration, TypeScript workspace, runtime health dashboard, creator UI and Studio/worker container deployment are implemented and verified. Start with the [local operation guide](docs/local-operation.md) for private local setup, model prerequisites, verified deployment, backup/recovery and troubleshooting. Clean-checkout and empty-schema database acceptance, isolated database/media recovery and initial Linux source CI are verified; fresh-machine setup, new-image qualification and public distribution are not established. See [container deployment](docs/container-deployment.md) for detailed historical evidence. The PostgreSQL container, authenticated SQL connection and persistent volume have been verified on macOS with Docker 29.7.2 / Compose v5.5.0; see [todo.md](todo.md) (FP-045).

For early experimentation with the underlying tools:

```bash
git clone https://github.com/sinariazi/framepilot.git
cd framepilot
```

Install Docker Desktop or Docker Engine with the Compose plugin, a supported Node.js LTS release, Git, Ollama and FFmpeg on your development machine. A separate Remotion sandbox can be created using its official [getting started guide](https://www.remotion.dev/docs/).

To verify that a local Ollama installation is reachable, with its service running:

```bash
curl http://localhost:11434/api/tags
```

### Workspace setup (FP-001 verified)

Use Node.js 22 LTS (minimum 22.13) and pnpm 12.25.1. The initial workspace and lockfile were verified on macOS ARM64. FP-002 runtime dependencies and diagnostics are verified. FP-003 Zod contracts are verified. FP-004 local provider tests and real model integration passed. FP-005 creative draft generation passed local verification. FP-006 introduces Remotion preview and fixture rendering.

```bash
npm install -g --ignore-scripts pnpm@12.25.1
pnpm install
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm dev:worker
pnpm dev
```

Run the Studio and worker commands in separate terminals after preparing the database, migrations and local models. The worker is a persistent job processor. Do not start a native worker or Studio alongside its Docker replacement. Open http://127.0.0.1:3000 to see the Studio and runtime diagnostics; stop native processes with Ctrl+C. See [container deployment](docs/container-deployment.md) and [todo.md](todo.md) for prerequisites and verification.

### Local database in Docker

Install Docker Desktop (macOS/Windows) or Docker Engine and Compose (Linux). From the repository root:

```bash
cp .env.example .env
openssl rand -hex 24
```

Replace both example passwords in .env with the same generated value. If changing POSTGRES_PORT, also update DATABASE_URL. Never commit .env.

```bash
docker compose config --quiet
docker compose up -d db
docker compose ps
docker compose exec db sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U framepilot -d framepilot -c "SELECT 1;"'
```

| Connection | Address |
| --- | --- |
| Host development | 127.0.0.1:5433 (default) |
| Studio / worker containers | db:5432 |
| Database / role | framepilot / framepilot |
| Storage | postgres_data named volume |

Stop with `docker compose down`; the volume persists. **Do not use `docker compose down -v` unless you intend to delete database data.** PostgreSQL initialization variables apply only when the volume is first initialized; changing the environment password later does not rotate an existing role password.

### Verified container topology

```mermaid
flowchart LR
    Browser["Creator browser"] --> Studio["Studio container"]
    subgraph Compose["Docker Compose network"]
        Studio --> DB[("PostgreSQL db:5432")]
        Worker["Worker container"] --> DB
        Studio --> Media[("Shared local media directory")]
        Worker --> Media
        Worker --> Renderer["Remotion / Chromium / FFmpeg"]
    end
    Worker --> Ollama["Native Ollama on host"]
```

Studio and worker services are opt-in Compose profiles, use service DNS and share local media storage. The worker includes Chromium, FFmpeg, Kokoro and Whisper runtimes. Real production rendering in both orientations has passed on the maintainer environment. See [container deployment](docs/container-deployment.md) for startup and model setup.

On macOS, prefer native Ollama for Metal acceleration. Host applications use http://127.0.0.1:11434; container applications can use http://host.docker.internal:11434 when reachable. Linux may require host-gateway configuration and a suitable bind address. Do not expose Ollama to an untrusted network. A containerized Ollama option is deferred.

### Local database backup

```bash
(
  set -e
  umask 077
  mkdir -p backups
  backup_dir=$(mktemp -d backups/framepilot-XXXXXXXX)
  docker compose exec -T db pg_dump -Fc -U framepilot -d framepilot \
    > "$backup_dir/framepilot.dump.partial"
  mv "$backup_dir/framepilot.dump.partial" "$backup_dir/framepilot.dump"
  printf 'Database backup: %s\n' "$backup_dir/framepilot.dump"
)
```

Use a private, trusted backup location. Pause workflow activity for a coordinated database and media backup, retain the associated media separately, and verify restoration to an isolated environment before relying on a backup. A failed dump can leave a partial file, not a completed backup. Do not commit backups or private media. See [local data lifecycle and privacy](docs/data-lifecycle.md).

### Runtime diagnostics (FP-002 verified)

The shared runtime package loads the repository root .env file (process environment variables take precedence). Existing database credentials remain unchanged; optional runtime settings default to the values in .env.example. The health dashboard and GET /api/health run actual PostgreSQL authentication, Ollama model discovery, FFmpeg/FFprobe executable checks, a local storage write probe and system memory reporting. Diagnostic results do not contain connection strings or raw driver exceptions.

Run the database with Docker Compose, start native Ollama, install FFmpeg and the selected model, then start the studio:

```bash
docker compose up -d --wait db
ollama list
pnpm dev
```

From a separate terminal:

```bash
curl -sS http://127.0.0.1:3000/api/health | python3 -m json.tool
```

The report is ready when all checks pass, degraded when an optional or required service is unavailable or a check reports a warning, and invalid (HTTP 503) when settings fail validation. Individual failures do not stop unrelated checks. The worker uses configured concurrency limits; memory figures are OS readings, not a forecast of model or rendering capacity.

### Ollama provider (FP-004 verified)

See [provider documentation](docs/ollama-provider.md). Run `pnpm --filter @framepilot/ai smoke` with native Ollama and the configured model installed. The command validates a real script response and prints inference metrics. No cloud fallback is used.

### Creative generation (FP-005 verified)

Run `pnpm --filter @framepilot/ai draft:smoke` to generate a script and validated multi-scene storyboard for editorial review. See [creative generation](docs/creative-generation.md) for initial duration limits, repair policy and CLI details.

### Remotion foundation (FP-006 verified)

Run `pnpm --filter @framepilot/video preview` to open the fixture composition, or `pnpm --filter @framepilot/video render:fixture` after creating the root data directory. See [Remotion foundation](docs/remotion-foundation.md) for metadata verification, memory settings and the initial fixture capability boundary.

### Animation registry (FP-007 verified)

Run `pnpm --filter @framepilot/video render:registry` for five independent short MP4 fixtures. See [animation registry](docs/animation-registry.md) for supported visuals, limitations and verification.

### Silent timeline (FP-008 verified)

The pure timeline package compiles storyboard estimates into contiguous integer frame ranges. Select `FramePilotTimeline` in Remotion Studio, or run `pnpm --filter @framepilot/video render:timeline` after creating the root data directory. See [silent timeline](docs/silent-timeline.md) for the rounding policy and verification.

### End-to-end CLI (FP-009 verified)

Run `pnpm framepilot generate habits-demo`, review `data/cli/habits-demo/storyboard.json`, run `pnpm framepilot validate habits-demo`, and then `pnpm framepilot render habits-demo --approve`. See [end-to-end CLI](docs/end-to-end-cli.md) for custom briefs, approval, artifact storage and verification. Output is silent until the media milestone.

### Media storage (FP-010 verified)

Run `pnpm --filter @framepilot/media smoke` to persist and verify a local WAV fixture. See [media storage](docs/media-storage.md) for provider interfaces, asset integrity and storage boundaries.

### Local speech (FP-011 verified)

See [local speech](docs/local-speech.md) for isolated Kokoro Python setup and per-scene narration commands. This initial English provider uses local model files; audio is stored separately until narrated rendering is implemented.

### FFmpeg utilities (FP-012 verified)

See [FFmpeg media utilities](docs/ffmpeg-media.md) for bounded local media probing, 24 kHz mono PCM normalization, concatenation and verification.

### Caption timing (FP-013 verified)

See [caption alignment](docs/caption-alignment.md) for local Whisper setup, editable scene cues and SRT/VTT export.

### Audio-first timeline (FP-014 verified)

See [audio timeline](docs/audio-timeline.md) for measured scene durations, pause policy, verified narration/caption snapshots and frame conversion.

### Narrated rendering (FP-015 verified)

See [narrated rendering](docs/narrated-render.md) for reviewed snapshot rendering, local narration, burned-in captions and sidecar exports. The M2 gate passed on 2026-11-28.

### PostgreSQL persistence (FP-016 verified)

See [database persistence](docs/database-persistence.md) for migrations, repositories and separate test database verification.

### Project revision lifecycle (FP-017 verified)

See [revision lifecycle](docs/revision-lifecycle.md) for optimistic draft edits, approval and frozen render snapshots.

### Durable queue and worker (FP-018 verified)

See [durable queue](docs/durable-queue.md) for lease ownership, retries, worker verification and limitations.

### Workflow orchestration (FP-019 verified)

See [workflow orchestration](docs/workflow-orchestration.md) for the staged production workflow and local verification.

### Artifact caching (FP-020 verified)

See [artifact caching](docs/artifact-caching.md) for cache keys, revision forks and selective invalidation.

### Job reliability (FP-021 verified)

See [job reliability](docs/job-reliability.md) for durable cancellation, process supervision, registered attempt cleanup, verified exports and model release. Real macOS render cancellation, worker SIGKILL/restart, model release and database regressions passed. The local application API (FP-022) is next.

## Contributing

Architecture feedback, animation ideas, and implementation discussions are welcome through [GitHub Issues](https://github.com/sinariazi/framepilot/issues). Keep new scene proposals focused on reusable typed components, local-first operation and accessible visual storytelling.

## License

FramePilot's repository code and documentation are licensed under the [MIT License](LICENSE).

Third-party dependencies, AI models, voices, and generated or imported assets retain their own licensing conditions. In particular, review [Remotion's licensing terms](https://www.remotion.dev/license) for your intended usage before commercial deployment. An MIT license for FramePilot does not override those conditions. See the [licensing review](docs/licensing-review.md) for the scoped component inventory, creator-use considerations and unresolved redistribution/attribution requirements.

---

**FramePilot** — From idea to motion.
