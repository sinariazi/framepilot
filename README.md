# FramePilot

**From idea to motion.**

[![Status: Private local workflow verified](https://img.shields.io/badge/status-private%20workflow%20verified-0f766e)](#project-status)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

FramePilot is a local-first, AI-assisted video production orchestrator for educational explainers, illustrated storytelling and long-form documentaries. Its goal is accurate, engaging, channel-consistent content without mandatory paid inference or fabricated technical illustrations.

## Project status

FramePilot has a qualified single-user Studio/Worker/Remotion workflow for editable scripts and storyboards, measured Kokoro narration, Whisper captions, durable PostgreSQL jobs, modular long-form assembly and verified MP4 exports. Prior qualification includes a 16-minute technical export. [Historical qualification results](https://github.com/sinariazi/framepilot/blob/2793ad275b65f49b742116d5c6fec759344473ae/README.md#project-status)

- **Current runtime.** The owner-approved configuration change set `OLLAMA_MODEL=gemma4:12b` in the local `.env` and recreated Studio and Worker with their existing verified images. Studio's model check passed, Worker reported ready, and PostgreSQL, project media, backups and rollback images passed the before-and-after checks. [Exact runtime and local evidence](todo.md#current-runtime)
- **Circuit-breaker pilot.** The deployed application generated a seven-scene Gemma storyboard and measured narration with captions. The production cue-level choreography call timed out. The existing Remotion CLI reused the generated storyboard and measured media to produce the **68.10-second** private master. Publication is on HOLD: the primitive diagrams were visually rejected. [Pilot results and files](todo.md#circuit-breaker-pilot)
- **Storage and roadmap.** Storage recovery is complete. Blender/Snow/Cycles is retired. All 30 pinned bundled sources and 4,489 official catalog files survived cleanup; no operator-approved IDs recovered. The representative Remotion rejection scene reused measured narration/captions and completed compact Gemma planning in 9.306 s, but the owner rejected the internal router and Tabler outline artwork treatment. Version-2 source bindings now stage exact retained vendor/general artwork through the existing catalog resolver into Remotion; the rejected version-1 binding remains readable for historical exports. Version-2 source staging passed the representative private render (109 focused tests; exact SVGs and retained cues). Playback remains visually insufficient; the next revision improves caption-bound state reveal and local rejection motion. Studio preview, full reference and deployment configuration remain pending. [Active roadmap](todo.md)

The [maintained technical-video core](packages/video/python/framepilot_video/README.md) supports source-backed graph scenes, measured narration, optional private CLI renderers and FFmpeg verification and mastering. Studio/Worker uses Remotion for the application workflow.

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

## Persistent technical architecture (source candidate)

The `adjacent-architecture-v1` binding derives state from the ordered measured manifest. Consecutive diagrams with the same ordered graph, layout and version-2 artwork inherit node status; changed graphs or unmarked scenes reset. Ordinary delivered traffic cannot use blocked or failed endpoints. A separately narrated trial probe does not imply a successful response or recovery. The standard and branded Remotion paths use the same derived state. Regression coverage for manifest binding, Gemma prompt/repair, caption edits, and landscape/portrait frame evaluation is committed; local qualification and actual editorial playback are pending. Dynamic topology and richer causal animation are not yet supported by this policy. The running images are unchanged.

Topology-aware state candidate: `adjacent-architecture-topology-v2` extends the qualified V1 state model to compatible adjacent roster and edge changes. Newly introduced or removed objects do not inherit stale state. Historical V1 bindings retain exact-graph semantics; regeneration preserves the stored policy version. Shared screen geometry across changed rosters and animated topology transitions remain pending. V1 passed 385/385 focused tests at `b74201d`; V2 local qualification is pending.

Persistent spatial layout candidate: compatible adjacent V2 bindings derive a fixed slot template from the peak concurrent roster. Surviving nodes keep their slot and scale; removed nodes release slots for new identities. Reserved slots are routing obstacles but not visible components. Shared routes retain deterministic geometry, with a fixed title region to avoid framing shifts. Legacy and incompatible scenes retain their original layout. V2 state qualification passed at `584f2ff` (1,982 passed, 2 skipped, 180 suites). Spatial source qualification and actual rendered review remain pending; animated topology changes are not yet implemented.

Measured topology entrance candidate: `adjacent-architecture-entrance-v3` requires one caption-anchored entrance per newly introduced node in compatible adjacent standard-artwork diagrams. The existing deterministic engine fades new nodes into their reserved slots and prevents packets or other actions involving them before entrance completion. Surviving nodes retain their positions and state. Old V1/V2 policies remain supported, and targeted regeneration keeps the original policy. Spatial V2 source qualification passed at `6721e7c` (1,990 passed, 2 skipped, 181 suites). V3 is a source candidate, not an activated release. Removal animation, route-only transitions, semantic narration alignment and real editorial playback remain pending.

Measured technical lifecycle candidate: `adjacent-architecture-lifecycle-v4` permits narrated exits of departing nodes and narrated draws of newly introduced directed connections, using existing measured animation events. New-node entrances remain required; unrelated exits/redraws and actions during or after departure are rejected. Surviving geometry remains fixed, incident routes fade with the departing node, and optional motions are not fabricated solely from graph changes. Existing V1–V3 behavior is preserved. V3 passed source qualification at `33994fe` (2,001 passed, 2 skipped, 181 suites). V4 local qualification is pending. Standalone route disconnection, semantic alignment and actual audiovisual acceptance remain open.

Measured directed disconnection candidate: `adjacent-architecture-disconnect-v5` extends V4 for optional caption-anchored route retraction between surviving endpoints, where the compatible next graph omits that directed route. Traffic must complete before disconnection begins; no redraw or reuse within the scene. The opposite direction remains independent. V5 measured topology motion is limited to spatially supported ungrouped diagrams; grouped diagrams retain state/traffic choreography. Historical measured policies retain their existing wire and semantics. Studio exposes the explicit frame action and V5 caption action. V4 passed twice at `4ce5110` (2,013 passed, 2 skipped). V5 local and audiovisual qualification remain pending.

Causal V6 candidate: `adjacent-architecture-causal-v6` preserves the qualified topology machinery while distinguishing trial, limited probe and explicit narrated outcome. A completed probe is derived attempt evidence, not success; ordinary traffic through trial endpoints is rejected and a trial-to-ready/succeeded transition needs a completed attempt. Compatible adjacent scenes inherit evidence without relying on playback history. Direct narrated restart remains valid; historical V1–V5 semantics are unchanged. V5 passed at `626c7f3` (2,031 passed, 2 skipped). V6 remains a source candidate; real playback and semantic accuracy are not yet qualified. Resource pressure blocks heavy work until preflight passes.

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

The opt-in `e2e/fp060-production.config.ts` runs one fresh topic through the already running Studio and Worker on localhost:3000. It uses the real project form, local generation, unchanged private-test draft approval, media preparation, preview and export. It saves the generated storyboard, measured manifest, screenshots, downloaded MP4/SRT/VTT and export evidence for human review. No fixture responses, automatic deployment or publication. The default `pnpm test:e2e` stays isolated. Set `FP060_LIVE_UI=1` and `FP060_LIVE_TARGET` to a new `tmp/fp060-studio-live-*` directory before running the live config; preflight the local model, idle queue and storage first. Use `FP060_TOPIC` and `FP060_DURATION` (30–90 seconds) to vary the brief. The currently running images determine the code tested; a Git pull alone does not activate a new runtime. For automatic production, additionally set `FP060_LIVE_AUTO=1`. The real browser test permits only the initial project-creation mutation, leaves the production page, waits for durable completion, and checks original downloads, artifact digests and decoded video frames. Automatic production is deployed locally; a Git pull alone still cannot change the running images. First real technical run completed local storyboard and all six narration/caption checkpoints, then stopped at choreography. The original measured timeline is 42.9 seconds against a 60-second target. Artwork alias/preflight and provisional automatic short narration budgeting passed offline replay and 157 focused tests at `e2c2d62`. Bounded measured narration recovery is implemented in source: synthesize and verify speech before private approval, selectively rewrite and remeasure only changed scenes (at most one rewrite operation per scene, two model requests per operation), accept only measured improvements with protected visual fields and lexical anchors, persist final speech caches atomically, and retain an unapproved draft if the measured duration remains out of tolerance. Focused source qualification passed at `f95e157`: 166 tests, workspace/E2E typecheck and lint, isolated `framepilot_test` measured speech-cache handoff and duration hold, no real inference or rendering. Full regression passed (1,933 passed, 2 skipped); exact source-only derived Studio and Worker candidates qualified with 166 tests each and unchanged selected dependency inventories. Corrected candidates activated successfully on 2026-12-12 from source `f95e157` after explicit local-use risk acceptance, fresh verified backup and isolated runtime readback. Seven previously documented high CVEs remain; zero critical or fixable high/critical reported. No new migrations; original database and media preserved. Second real automatic run measured 1,750 frames (58.33 seconds), reused all six speech assets, completed caption checkpoints, but failed in the old choreography request path. The exact saved scenes passed compact local Gemma 4 12B motion planning (two requests, about 35 seconds combined). Compact motion and same-settings automatic media retry passed focused qualification at `89d7901` (69/69 tests, typecheck, lint, isolated fixture DB including automatic resume); subsequently deployed as described below, no model replacement. Isolated private render at `tmp/fp060-private-motion-review-32ntk_09` exited unsuccessfully; original project and runtime preserved, retained `render.log` confirms original storyboard, six WAVs, captions and both motion plans matched, but staging failed because the old image expects `/app/tmp/fp060-official-assets-3ck8o2xe/manifest.json` and Docker excludes `tmp/`. The source now uses a pinned local catalog at `local-assets/standard-architecture-v1`, provisioned from the exact retained import by `scripts/framepilot-provision-standard-architecture.py --provision-private` (no network, rights/approval unchanged). Vendor bytes excluded from Git and Docker build context; the worker Compose source mounts the stable catalog read-only. The isolated review script provisions and verifies the stable catalog, checks source staging and mounts it read-only at the legacy path for the exact deployed image. Private review PASSED at `35fb48e`: `tmp/fp060-private-motion-review-hqhcapcy`, 4489 catalog assets verified, stable staging passed, 1750 frames/58.33 seconds, 1920×1080 at 30 fps, H.264/AAC, six original WAVs and two compiled motion plans reused, 129797 ms render, MP4 SHA-256 `85a4743cd2c78779fd9806bef8f764d22093e02f44a5051b4f65d4a7a203e094`. Uploaded file independently matched hash and decoded successfully. Technical render accepted; visual/editorial quality not accepted (static title/takeaway, inconsistent diagrams, insufficient failure/recovery motion, overconfident reliability claims). This is an isolated review, not automatic Studio acceptance. Next `python3 -B scripts/fp060-compact-release-candidates.py --build-only` derives exact new images using already-qualified parents, checks full regression, focused tests and stable catalog staging in Worker. Full regression passed (1937 passed, 2 skipped, 179 files) at `13364c6`; candidate creation stopped before build at 21.0 GiB free versus 25 GiB minimum, 66% free memory and 5147.31 MiB swap. Docker restored and resume PASSED at `b68e184` (`tmp/fp060-compact-release-candidates-q2ryrl_h`): both exact images qualified, 69 tests per container, ten runtime overlay files and three host config files verified, unchanged selected dependency inventories, actual new Worker stable catalog staging passed. Next `python3 -B scripts/fp060-compact-predeploy.py --qualify-only` for exact-image security scans, fresh current DB/media/catalog backup and verified restoration, isolated compiled Studio and idle Worker readback. Compact predeployment PASSED at `5c23b1d`: `backups/fp060-compact-predeploy-xb0xmkki`, 20 projects/36 revisions/15 exports, 1248 media files and 4489 catalog assets verified, isolated restore and readback passed, same seven residual high CVEs, zero critical or fixable high/critical. Compact activation PASSED at `250de88` (`tmp/fp060-compact-activation-h97jrejc`) after explicit exact-image risk acceptance: active Studio and Worker, original DB and volume, unchanged ledger 1–23, historical DB/media, 120 file and 120 range checks, read-only catalog mount and real staging verified. No new migrations or inference. Retain Gemma only. Recovered automatic Studio export completed on 2026-12-13 (maintainer screenshots 00:57:36, 00:58:21, 01:00:32 Vienna): same second project `1cef8f78-ff48-4b36-8d36-93cf501cdf0f`, revision 1, media 6/6 checkpoints on attempt 1/1, frozen 1750 frames/58.33s, automatic-path render attempt 1/3 and verified export 100%, 1920×1080 H.264/AAC, 3.72 MiB MP4 with SRT/VTT download controls. UI recovery/export acceptance passed; exact job input/event chain, export bytes and actual recovered-video editorial review pending. This is a resumed project, not a fresh unattended run. Preserve the active runtime and reference output. Next assess recovered MP4/manifest and implement continuous architecture identity, meaningful causal state changes, consistent standard artwork and narration-grounded motion in a targeted visual development slice before another runtime release. See the latest compact activation entry in [container deployment](docs/container-deployment.md). No factual/rights/editorial approval.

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

The [active implementation tracker](todo.md) is the sole execution queue. Build two automatically directed 60–90-second references with the existing Studio/Worker/Remotion pipeline. Systems of Tomorrow uses a mechanism walkthrough with typed diagrams and reusable illustrations. The Human Paradox uses an everyday scenario with a recurring character, familiar props and a visible choice and consequence. Next, qualify the technical pilot's visible state changes with its retained measured narration. Then produce the first automated psychology reference, finish packaging and prove repeatability.

The host must retain at least 20 GiB of physical free space after projected peak scratch use. Use [storage recovery and retention](docs/storage-cleanup.md) for measurement and retention. Keep live data, rollback images, backups and reference media. [Blender/Snow cinematic records](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/docs/cinematic-quality-plan.md) are historical. The roadmap uses the existing animation stack and local generation models.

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

New Project has a shared visual-source selector for automatic (30–90 seconds) and detailed (5–120 seconds) local short videos. AI selection is the backward-compatible default; manual multi-select saves the optional `brief.visualSources` allowlist. The initial storyboard planner uses the selected families and rejects unselected or unresolved required artwork, with bounded repair. Captions, theme and production mode remain independent. Creators can edit individual scenes afterward. Existing chart-value/text-only automatic review gates remain in force.

Enabled in source: standard technical artwork, characters and supported everyday props, reusable illustrated storytelling, programmatic diagrams, charts, whiteboard/comparisons, typography/takeaways. The seventh family uses the existing version-1 person/brain/clock/browser/server artwork and three layouts (character-story, comparison, cause-effect), with detailed editing of objects, labels, expressions, poses and states. Default model grammar remains unchanged without explicit illustrated opt-in. The persistent 4,489-file technical catalog retains its existing private provenance and rights gates.

Source qualification: first selector 81/81 tests at `9bc5609`; illustrated scene integration 146/146 focused tests and all workspace/E2E type checks at `9990c67`. The measured-motion and structural continuity slice passed the consolidated qualification on 2026-12-13 at `fb9bc52` after local Prettier formatting: 1,958 passed/2 skipped across 179 test files, workspace/E2E type checks and lint, four isolated Chromium tests (both creation modes and landscape/portrait expanded-registry previews). Gemma 4 12B plans bounded caption-anchored appearance and emphasis/motion cues after measured audio. The existing compiler determines frames. Frozen manifests bind the plan to exact narration, revision, scene, composition, WAV fingerprint, captions, FPS and duration. Standard, narrated-illustrated and branded rendering paths consume the binding. Timing-only caption edits revalidate the existing plan; text/ID changes require replanning, and media regeneration replans the affected scene. Explicit initial visual plans now check recurring IDs/kinds and stable order/layout for consecutive equal-roster illustrated or standard-artwork scenes. A new versioned illustrated carryover slice (through `60d5c85`) is committed but not yet locally qualified. New frozen motion bindings opt into `adjacent-identical-roster-v1`; matching consecutive illustrated scenes inherit final expressions, poses, states and accumulated clock phase unless the next scene explicitly specifies an appearance. Rendering derives the state deterministically from the measured manifest; legacy unmarked bindings and changed rosters reset. The original storyboard and independent scene cues are unchanged. Standard, narrated-illustrated and branded rendering share the projection. This is limited to identical illustrated rosters; technical state continuity, shared motion-envelope/scale across cuts and richer causal animation remain pending.

Browser fixture tests for both creation modes and persisted selection passed in `e2e/studio-visual-sources.spec.ts`. Remaining: qualify the new state carryover tests and static checks, then actual private technical and psychology reference renders and review. Extended object library, full technical and mixed-roster continuity, generated illustration synthesis (currently disabled in New Project; existing capability-gated manual PNG attachment is separate), long-form explicit selection and channel presets remain pending. No new models, migrations, production deployment or paid inference. The accepted compact runtime remains active until the next cohesive release is qualified and explicitly activated.
