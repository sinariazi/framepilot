# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first, AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. Its goal is accurate, engaging, channel-consistent content without mandatory paid inference or fabricated technical illustrations.

## Project status

FramePilot has a technically qualified single-user Studio/Worker/Remotion workflow for editable scripts and storyboards, measured Kokoro narration, Whisper captions, durable PostgreSQL jobs, modular long-form assembly and verified MP4 exports. Prior qualification includes a 16-minute technical export.

- **Running release:** accepted compact local Studio/Worker source `35fb48ec0f60`, Gemma 4 12B only for new inference. A recovered automatic project exported a verified 58.33-second video with captions. Fresh unattended production and editorial acceptance remain open. [Current runtime and evidence](todo.md#current-runtime).
- **Next release:** accumulated illustrated and technical continuity, including persistent objects and geometry, measured entrances/exits, route changes and bounded causal recovery. V1–V5 source qualification passed at `626c7f3` (2,031 tests passed, 2 skipped). Consolidated V6 source qualified at `88963fdc`: 2,042 passed, 2 skipped in the full regression, followed by 19/19 corrected spatial tests and all static checks.
- **Delivery priority:** source verification is complete; pass exact resource preflight, then review real automated technical and psychology videos. The [active roadmap](todo.md) is the single source of status and next actions. No further speculative animation versions.
- **Storage and assets:** 30 pinned bundles and 4,489 retained official catalog files. Rights approval remains separate. Latest reported resources: 25 GiB available and zero swap; exact build/render preflight remains required. Blender/Snow/Cycles is retired.

The [maintained technical-video core](packages/video/python/framepilot_video/README.md) supports source-backed graph scenes, measured narration, optional private CLI renderers and FFmpeg verification/mastering. Studio/Worker uses Remotion for the application workflow.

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

| Location                                 | Responsibility                                                                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/studio`                            | Creator Studio and local API                                                                                                            |
| `apps/worker`                            | Durable generation, media and rendering jobs                                                                                            |
| `apps/cli`                               | Existing TypeScript command-line workflows                                                                                              |
| `packages/ai`                            | Model providers and validated creative direction                                                                                        |
| `packages/schemas`                       | Shared Zod contracts                                                                                                                    |
| `packages/runtime`                       | Configuration and diagnostics                                                                                                           |
| `packages/media`                         | Kokoro, captions and media provider adapters                                                                                            |
| `packages/timeline`                      | Measured timing and frozen manifests                                                                                                    |
| `packages/video/src`                     | Existing Remotion visual components                                                                                                     |
| `packages/video/python/framepilot_video` | Maintained local technical video core: source registry, D2/HyperFrames, native Manim graph motion, measured narration, FFmpeg mastering |
| `packages/storage`                       | PostgreSQL, queues, artifacts and approval                                                                                              |
| `experiments/hyperframes`                | Retained research fixtures, compatibility regressions and catalog-constrained AI planner                                                |
| `scripts`, `docs`, `e2e`                 | Stable entry points, guides, qualification and browser tests                                                                            |

## Persistent technical architecture

The existing measured manifest is authoritative. Compatible adjacent standard-artwork diagrams inherit exact object identities, terminal states and stable spatial slots. The deterministic compiler resolves measured caption-anchored entrances, exits, connection draws/disconnections and traffic ordering. Removed identities lose inherited state; unrelated scenes and policy boundaries reset continuity. No model-authored coordinates or arbitrary executable animation.

The current candidate, `adjacent-architecture-causal-v6`, extends those capabilities with limited recovery probes, derived completed-attempt evidence and separately narrated outcomes. Ordinary traffic cannot use blocked/failed endpoints or endpoints in a V6 trial. A completed probe is not proof of success. Historical V1–V5 readers, prompt versions and regeneration semantics remain supported for immutable projects; they are compatibility contracts, not parallel pipelines or active roadmap items.

Technical topology motion is limited to supported standard-artwork diagrams. Caption segments are coarse timing evidence, not word timestamps or factual proof. The source candidate is not the running release. Real browser/media and editorial review must verify the combined visual result; see [the active roadmap](todo.md).

## Visual and AI policy

Technical objects are authentic official vendor artwork or sourced, licensed generic icons. Generate diagram structure, routes, transformations, data displays and valid code, not replacement illustrations for existing technology. Missing or ambiguous source assets block the affected scene. Clearly label simulated examples, illustrative data and mock execution. Source identity, editorial approval and usage rights are separate.

| Tool                                     | Role                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Gemma 4 12B                              | Local narrative, technical direction and future visual review                                       |
| Remotion                                 | Existing qualified application preview/export                                                       |
| HyperFrames 0.10.25 / GSAP 3.14.2        | Trusted HTML composition and seekable animation                                                     |
| D2 v0.11.0 / ELK                         | Automatic bounded technical graph layout                                                            |
| Manim 0.22.1                             | Qualified private native graph rendering; camera, narration, portrait and integration gates pending |
| Kokoro / Whisper / FFmpeg                | Local measured audio, captions, assembly and mastering                                              |
| Official vendor packs, Tabler and Fluent | Source-verified artwork candidates; review required                                                 |

The existing private catalog contains 4,489 candidate files in 1,722 review groups. AWS, Google Cloud, Kubernetes, Anthropic, Git and Kafka are represented, but coverage and exact rights are incomplete; Azure, Docker and OpenAI remain gaps. Curated Tabler and Fluent source bundles are retained with original license text and Git blob fingerprints. No blanket commercial permission is implied.

### Models

| Approved model        | Role                                        |
| --------------------- | ------------------------------------------- |
| `gemma4:12b`          | Only new local generation model             |
| `openai/gpt-oss-120b` | Optional economical structured generation   |
| `openai/gpt-5-mini`   | Optional routine hosted creative generation |
| `openai/gpt-5.2`      | Optional demanding creative direction       |

Hosted requests require exact eligibility, fresh explicit consent, dated rates and a cumulative budget. No silent paid fallback. Qwen identities in historical receipts and pinned old tests are readback-only, not a reason to install or use the retired model. See [AI providers](docs/ai-providers.md).

## Technical-video CLI

Use the maintained entry point rather than adding new standalone pilot scripts:

```bash
pnpm video:local --help
pnpm test:video:python
```

Commands: `verify-catalog`, `stage-catalog`, `render-architecture`, `render-graph-motion`, `render-catalog-graph`. The optional native Manim graph backend consumes a reviewed graph scene and two fingerprint-bound measured narration cues. It produces a silent private preview with per-action frame evidence; its first real native run passed at `17cab2e`. Catalogs and reviewed plans are fingerprint-bound. Rendering requires explicit private-review opt-in, an external pinned renderer environment and a data-only validated plan. Local Kokoro speech synthesis is explicit (`--narrate`); no hosted request is made. See [core usage](packages/video/python/framepilot_video/README.md).

## Automatic private video production (deployed locally)

In the new-project form select **Create a private video automatically (local AI)**, enter a topic and choose a duration of 30–90 seconds. English short drafts are supported initially. Project name and audience have defaults. Creation authorizes the exact generated snapshot for private rendering, not public distribution or editorial acceptance. The existing Worker advances generation, media preparation and rendering through atomic durable queue transitions; the browser is only a progress monitor. No hosted inference or external publishing is used by this path. Failed or cancelled jobs stop progression. Unreviewed charts, attributed quotations, text-only storyboards and measured durations outside the existing tolerance stop automatic advancement while retaining completed work. Download the MP4 and captions in Studio when technical verification completes.

Private activation accepted on 2026-12-12 from qualified source `2c16df5`: 1,917 source tests, 148 container tests, isolated PostgreSQL workflow and migration qualification, verified backup/restore and historical readback. The automatic path itself adds no migration; accumulated migrations 18–23 from the preceding runtime were applied. Existing PostgreSQL volume and 1,224 media files preserved. Hosted generation/recovery disabled, Gateway credential blank in the new containers. See the latest FP-060 activation entry in [container deployment](docs/container-deployment.md). A fixture smoke test and successful activation do not establish real audiovisual quality. In-flight generation is not checkpoint-resumable after Worker loss. The actual professional-quality and repeatability gates remain open.

## Private live UI acceptance test

The existing opt-in `e2e/fp060-production.config.ts` runs one fresh topic through the **already running** Studio and Worker at localhost:3000. It uses the real project form, local generation, measured media and actual MP4/SRT/VTT downloads. It records storyboard, manifest, screenshots, artifact digests and decoded video frames. Set `FP060_LIVE_UI=1`, `FP060_LIVE_AUTO=1` and `FP060_LIVE_TARGET` to a new `tmp/fp060-studio-live-*` directory for the automatic test. `FP060_TOPIC` and `FP060_DURATION` (30–90 seconds) vary the brief. The default `pnpm test:e2e` stays isolated.

Run only after resource, model, idle-queue and exact-runtime preflight. The automatic test permits only the initial project-creation mutation, leaves the production page and observes durable completion. No fixture responses or manual creative intervention. A Git pull alone cannot test or activate new runtime behavior. Use the actual isolated candidate for new-release verification with `FP060_LIVE_ORIGIN=http://127.0.0.1:3100` and automatic mode; the existing live test against the protected runtime requires authorization.

The prior automatic workflow recovered an existing project successfully; this does not establish a fresh unattended run or publication quality. Earlier timeout diagnosis, isolated media review, candidate construction, backup/release and security evidence are preserved in [historical records](todo.md#historical-records).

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

The existing Mac deployment serves [Studio](http://127.0.0.1:3000) on Docker Compose with native Ollama. The health endpoint currently reports a container storage-scope warning. The model check and the eight other dependency checks pass. Use the accepted FP-060 runtime binding in [container deployment](docs/container-deployment.md); the former FP-059 startup command and latest image aliases are not the new deployment. Restart the existing containers rather than recreate them with the older Compose command.

```bash
curl -fsS http://127.0.0.1:3000/api/health
ollama list
df -kP .
```

For source development on a separate local runtime, follow [local operation](docs/local-operation.md) and [container deployment](docs/container-deployment.md) for prerequisite and data-lifecycle instructions. Preserve the existing `.env` and use an isolated database for tests. Stop the corresponding Docker app processes before running native development services on the same host.

```bash
# Terminal 1 — after database and media preparation
pnpm dev:worker

# Terminal 2
pnpm dev
```

Keep local services on loopback. Runtime activation and publication require separate owner approval.

## Roadmap and disk space

The [active implementation tracker](todo.md) is the sole execution queue. Finish the current source candidate once, restore resource headroom, qualify real automatically produced technical and psychology references, finish publication and repeatability, then perform controlled activation. Reuse accepted evidence and existing implementations; fix observable defects instead of expanding a speculative feature list.

The host must retain at least 20 GiB of physical free space after projected peak scratch use; respect higher candidate-specific floors. Use [storage recovery and retention](docs/storage-cleanup.md). Preserve live data, rollback images, backups, approved models and reference media. Historical Blender/Snow cinematic work is retired.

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


## Visual source selection and measured illustrated motion (next release)

Both local short workflows use the same New Project visual-source selector (automatic 30–90 seconds; detailed 5–120 seconds). AI selection saves a topic-aware allowlist; manual selection saves the chosen supported families. Software architecture requires exact standard catalog artwork throughout, with incompatible families disabled visibly. Psychology and human topics use reusable illustrated storytelling, characters, conceptual diagrams and typography. Other topics use the existing supported families according to narration. Automatic defaults exclude primitive whiteboard/comparison symbols and unreviewed charts; nontechnical manual selection remains available. The planner narrows its grammar and validates the result; fast mode also verifies the policy and exact bindings before rendering. Detailed creators can still edit nontechnical scenes after generation. Explicit visual selection remains limited to the local short-draft route; long-form and hosted selection are not newly qualified.

The first fresh isolated automatic reference completed in 416 seconds, 62.27 seconds of exported media, but editorial review rejected primitive symbols, the electrical interpretation and 0/6 standard bindings. The current correction addresses that demonstrated defect. The existing browser suite tests both creation modes and saves selector screenshots; the live acceptance test checks the actual frozen artwork policy. Source `391d3be1` passed 136 focused tests, workspace/E2E static checks and all eight Chromium selector tests. Actual corrected technical and psychology video acceptance remains pending. The automatic selected-source planner constrains standard artwork roles to bindable catalog pairs and automatically repairs invalid scenes while preserving accepted ones and the narration; wholly invalid batches can use bounded single-scene planning. No manual intermediate approval is required for a successful private export. The new recovery path still awaits local source and live-video qualification. See [the active roadmap](todo.md).

Illustrated scenes reuse measured caption-driven motion and adjacent object identities. Technical scenes reuse the existing version-2 artwork resolver and Remotion renderer. Not all retained catalog files are mapped to usable semantic roles; unsupported roles stop instead of substituting misleading artwork. Catalog provenance and publication rights remain separate. No new inference provider, rendering engine or artwork library.
