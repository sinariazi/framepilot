# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![Architecture: Local-first](https://img.shields.io/badge/architecture-local--first-0f766e)

FramePilot is a local-first, AI-assisted video production engine for animated
educational explainers, technical documentaries, and illustrated storytelling.
It combines structured narrative and visual planning with reusable artwork,
animation, local narration, and deterministic video rendering.

The goal is high-quality, channel-consistent content without generating every
video frame through an external AI video service. Creators retain control over
the script, visual identity, revisions, and final publication.

## Project status

The core topic-to-video workflow is verified for trusted, single-user local
operation. The current source supports editing, narration, captions, preview,
rendering, persistence, and recovery. The modular documentary engine has
demonstrated an independently assembled 16-minute film. The reusable visual
director and renderer have passed offline tests across distinct topics.

The latest restored baseline passed **1,841 Vitest tests (172 files, two
existing skips)**, workspace and E2E lint/type checks, browser regression,
visual metric checks, and workspace build. See
[CI run #859](https://github.com/sinariazi/framepilot/actions/runs/48400216228)
and the [implementation tracker](todo.md).

**Current priority:** improve visual storytelling to publishable quality
(FP-060), while migrating the existing generation engines to the approved
model roster without losing any functionality. The integrated hosted
director's production quality with the new roster is not yet qualified.
Technical success is not editorial approval. The latest source is not an
authorization to rebuild or activate production containers, publish videos,
or distribute public installers.

## Capabilities

| Area | Capability |
| --- | --- |
| Creative generation | Structured scripts, storyboards, scene proposals and selective regeneration |
| Documentary production | Shared outline, independent chapters, validated checkpoints, measured assembly |
| Visual direction | Reusable semantic visual beats, contextual assets, character actions, connected mechanisms and narration-aligned motion |
| Branding | Versioned channel profiles, consistent assets, characters, themes and approved revisions |
| Editing | Creator Studio, storyboard and timeline, caption correction, narration review and explicit approval |
| Media | Local Kokoro narration, Whisper caption alignment, FFmpeg processing and reusable assets |
| Rendering | Shared Remotion components for interactive preview and verified MP4/SRT/VTT export |
| Formats | Responsive 1080p landscape and portrait |
| Reliability | Durable PostgreSQL jobs, bounded retries, cancellation, checkpoint recovery, artifact caching and historical export verification |
| Optional illustrations | Existing opt-in local ComfyUI integration; not a prerequisite for the core video workflow |

Some advanced paths are opt-in, private qualification features or retain
legacy provider bindings. Consult the current tracker for per-operation
availability and deployment boundaries.

## AI model strategy

The approved roster for new work is:

| Model | Intended responsibility |
| --- | --- |
| Qwen3 4B (`qwen3:4b`) | Local, simple and offline operations |
| GPT-OSS 120B (`openai/gpt-oss-120b`) | Economical structured generation where qualified |
| GPT-5 mini (`openai/gpt-5-mini`) | Routine hosted creative generation where qualified |
| GPT-5.2 (`openai/gpt-5.2`) | Complex narrative, visual direction and demanding documentaries |

Ollama supplies the credential-free local path. Hosted intelligence uses the
existing Vercel AI Gateway adapter. There is one shared generation,
validation, recovery and rendering architecture, not separate engines for
individual models.

This is the migration target, not a claim that every hosted operation is
already qualified with the three hosted models. Preserve existing
capabilities and tests when changing provider bindings; migrate on a separate
branch and merge only after feature parity. Historical identities and
accounting remain readable, but obsolete routes must not be used for new
work. Hosted execution requires verified access, explicit model selection,
dated rates, fresh consent and bounded budgets. No automatic paid fallback
or silent model substitution. See
[AI providers](docs/ai-providers.md) and
[the authoritative model policy](todo.md#ai-direction-and-spending-policy).

## Architecture

FramePilot uses a TypeScript modular application and a separate local
background worker. PostgreSQL handles durable jobs, project state and
immutable revision metadata; local storage holds media and exports.

```mermaid
flowchart TB
    C["Creator"] --> S["Next.js Studio"]
    S --> A["Application API and workflow"]
    A --> DB[("PostgreSQL: projects, revisions, jobs")]
    DB --> W["Background worker"]
    W --> L["Shared AI provider interface"]
    L --> O["Local Ollama"]
    L --> G["Optional authorized AI Gateway"]
    W --> P["Script, storyboard and modular plan"]
    P --> V["Validated semantic visual direction"]
    W --> M["Local narration, assets and captions"]
    V --> T["Measured timeline and frozen manifest"]
    M --> T
    B["Versioned visual assets, animation and brand profiles"] --> T
    T --> R["Remotion preview and render"]
    R --> F["FFmpeg / ffprobe verification"]
    F --> E[("Local MP4, SRT, VTT and evidence")]
    E --> S
```

### Architectural principles

- **AI generates typed data, not executable code.** Schema validation,
  semantic checks and renderer-owned components constrain output.
- **Visual storytelling is reusable.** The director selects registered
  actors, environments, actions, shot intents and timed visual beats rather
  than generating a custom renderer for every topic.
- **Audio determines the timeline.** Measured speech and caption boundaries
  determine frame durations; the renderer compiles exact timing.
- **Long-form production is modular.** Independent episodes share a bounded
  outline and continuity context. Accepted stages survive local failures.
- **Preview and export share trusted rendering components.** Responsive
  compositions support both formats with immutable artifact provenance.
- **Revision isolation is mandatory.** Editing or regenerating one scene
  must not destroy unrelated approved assets or historical exports.

## Production workflow

1. Select the channel, topic, audience, tone, duration and output format.
2. Generate a structured script and storyboard. For long-form documentaries,
   use a shared outline and independent, approximately two-minute episodes.
3. Review factual claims, narration, visual intent and scene content; edit or
   selectively regenerate as necessary.
4. Prepare local narration, measured timing, captions and trusted media.
   The channel editorial path binds visual direction to the exact measured
   narration and profile.
5. Compile and preview the validated visual sequence with the shared
   renderer. Approve the required revision and exact render inputs.
6. Render scenes or episodes and assemble the final video with continuous
   audio and captions. Verify media, hashes and artifact metadata.
7. Review the exact exported video for factual accuracy, purposeful visual
   storytelling, sound, synchronization, brand consistency and rights
   before publication.

The accepted modular engine supports English documentary briefs of 15–20
minutes, partitioned into eight to ten bounded episodes. Short-video
generation remains available up to 120 seconds. Requested duration is a
target, not a guarantee of measured playback length. Recovery is scoped to
compatible identities, preserved checkpoints and original authorizations.
See [documentary generation](docs/documentary-generation.md) for precise
limits and recovery boundaries.

## Technology stack

| Layer | Technology |
| --- | --- |
| Studio and API | Next.js, React, TypeScript, Tailwind CSS |
| Runtime | Node.js 22, pnpm workspaces |
| Intelligence | Ollama, optional Vercel AI Gateway |
| Contracts | Zod, JSON Schema and semantic validators |
| Visuals | Remotion, React, SVG, trusted asset and animation registry |
| Narration and captions | Kokoro, Whisper |
| Optional illustration generation | ComfyUI |
| Media | FFmpeg, ffprobe, Chromium |
| Persistence | PostgreSQL 16, local filesystem |
| Infrastructure | Docker Compose, native local services |
| Qualification | Vitest, Playwright, visual and media verification |

## Repository structure

```text
framepilot/
├── apps/
│   ├── studio/        # Creator Studio and application API
│   ├── worker/        # Durable generation, media and rendering jobs
│   └── cli/           # Local command-line workflows
├── packages/
│   ├── ai/            # Provider adapters, prompts and generation engines
│   ├── schemas/       # Versioned domain and visual contracts
│   ├── runtime/       # Configuration and diagnostics
│   ├── media/         # Speech, captions, assets and media tools
│   ├── timeline/      # Measured frame and manifest compilation
│   ├── video/         # Remotion compositions, artwork and animations
│   └── storage/       # PostgreSQL repositories and queue persistence
├── docs/              # Architecture and operational guides
├── examples/          # Sample inputs and qualification fixtures
├── e2e/               # Browser regression tests
├── scripts/           # Operational and qualification utilities
├── compose.yaml
├── .env.example
└── todo.md            # Authoritative current roadmap
```

## Getting started

### Source development

Use Git, Node.js 22 LTS (at least 22.13 and below 23), pnpm 12.25.1,
Docker with Compose, native Ollama, FFmpeg and the media prerequisites
described in the [local operation guide](docs/local-operation.md).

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

For browser regression, use the isolated fixture environment:

```bash
pnpm test:e2e:install
pnpm test:e2e
```

Next.js may regenerate `apps/studio/next-env.d.ts` during development/build.
Inspect and restore only the known generated change before committing.

### Local runtime

For a fresh, isolated installation, follow
[local operation](docs/local-operation.md) and
[container deployment](docs/container-deployment.md). Never overwrite an
existing `.env` or reuse live databases for tests. Configure credentials
privately, prepare the local model and verified media assets, and apply the
appropriate database migrations in the isolated environment.

The native development processes are:

```bash
# Terminal 1 — after database and media preparation
pnpm dev:worker

# Terminal 2
pnpm dev
```

Open [Studio](http://127.0.0.1:3000). Verify runtime health at
`/api/health`. Do not run native Studio/Worker alongside their container
replacements or expose local services to an untrusted network.

Existing installations should retain their separately qualified images
and data. A new source commit is not permission to rebuild, migrate or
activate the live stack.

## Security, reliability and licensing

Keep credentials, database dumps, private media and usage journals outside
Git. Use explicit authorization before any hosted transmission. Preserve
original budget reservations, including unknown outcomes; enforce
cancellation, lease and checkpoint identity at the execution boundary.
Never execute model-generated code or fetch arbitrary model-supplied assets.

Maintain coordinated database and media backups and verify restoration.
Do not delete database volumes or alter historical approved artifacts to
resolve a runtime failure.

FramePilot is intended for trusted single-user local use. Public hosting,
untrusted media ingestion, packaged distribution and blanket commercial
licensing clearance are not established. Review
[security](docs/security-review.md),
[dependency security](docs/dependency-security.md),
[data lifecycle](docs/data-lifecycle.md),
[licensing](docs/licensing-review.md), and
[distribution compliance](docs/distribution-compliance.md).

## Current roadmap

Use [todo.md](todo.md) as the sole authoritative task tracker. The current
priorities are:

- Migrate the approved model roster without losing qualified generation,
  independent episode recovery, accounting or regression coverage.
- Improve visual direction, illustration and motion through two distinct
  automatically generated reference videos and full editorial review.
- Complete narration-first music/SFX, thumbnails and short-form adaptation.
- Qualify the current modular production release under its separate
  activation gate, then demonstrate publishable long-form videos and
  cross-video channel consistency.
- Scale batch production only after actual quality and cost are verified.
  Multilingual expansion is deferred.

Do not repeat completed infrastructure milestones or obsolete model trials.
Historical acceptance records remain available through the tracker and Git
history; they are not current execution instructions.

## Documentation

- [Current implementation tracker](todo.md)
- [Provider architecture and model policy](docs/ai-providers.md)
- [Modular documentary generation](docs/documentary-generation.md)
- [Semantic visual planning](docs/semantic-visual-planning.md)
- [Local operation](docs/local-operation.md)
- [Editorial publication review](docs/editorial-review.md)
- [Test strategy](docs/test-strategy.md)

## License

FramePilot's repository code and documentation are licensed under the
[MIT License](LICENSE). Third-party software, model weights, voices,
artwork and media retain their own licensing terms. Review
[Remotion's licensing terms](https://www.remotion.dev/license) and
the rights associated with the actual production assets before commercial
use or distribution.

**FramePilot — From idea to motion.**
