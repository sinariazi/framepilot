# FramePilot capability catalog and current operating boundary

Source inventory: 2026-12-15, reviewed at `b6fee134a696d7fce35889cb4da81d7dcdd609a1`. This is the current feature discovery index. Read it before proposing or implementing a feature. [README](../README.md) is the quick start, [todo](../todo.md) is the open work queue, [AGENTS](../AGENTS.md) is the contributor policy, and [frozen foundation](frozen-creator-foundation.md) is the exact qualification/evidence record. Do not copy their responsibilities into a second tracker.

## Readiness legend

- **Qualified (Q):** engineering evidence for the stated scope exists. Not necessarily enabled on the running Mac, nor a blanket editorial or publication approval.
- **Opt-in (O):** implemented with explicit feature, provider, provenance or eligibility gates. See exact historical qualification scope before use.
- **Internal (I):** maintained operator, research, replay, fixture or benchmark capability; not a normal creator workflow. Historical receipts may be qualified for a narrower purpose.
- **Gap (G):** missing integration, unqualified operation or deferred feature. Do not build a duplicate engine to fill it.

The original technical direction was owner-accepted at `fp060-technical-accepted-2026-12-14` (`467cd3e1`). The creator foundation was verified and tagged at `fp060-creator-foundation-2026-12-15` (`0ee9e5b1`); the original brand short and candidate images were verified on the Mac. The actual running Studio/Worker image IDs, migration level and flags were inspected on the Mac; see the [observed runtime receipt](frozen-creator-foundation.md#observed-local-runtime--2026-12-15-1104-utc). Latest candidate activation and unmarked technical AV compatibility remain open. No source audit can certify runtime installation or publication readiness.

## 1. Canonical architecture and entry points

| Workspace | Responsibility | Main source / entry |
| --- | --- | --- |
| Studio | Creator UI, diagnostics, local HTTP API, shared project stages | [apps/studio](../apps/studio), [local-api.ts](../apps/studio/lib/local-api.ts) |
| Worker | Durable generation, media, animation, rendering and publication jobs | [index.ts](../apps/worker/src/index.ts), [production.ts](../apps/worker/src/production.ts) |
| CLI | Native generation/preview/export utilities, workflow operator tools | [main.ts](../apps/cli/src/main.ts), [workflow-cli.ts](../apps/worker/src/workflow-cli.ts) |
| AI | Provider adapters, validated script/visual planning, documentary orchestration, semantic directors | [packages/ai](../packages/ai/src) |
| Schemas | Versioned briefs, scenes, themes, manifests, APIs, rights/eligibility and timing contracts | [packages/schemas](../packages/schemas/src) |
| Storage | PostgreSQL, migrations, jobs, immutable revisions, caches, brand/channel bindings | [packages/storage](../packages/storage/src), [migrations](../packages/storage/migrations) |
| Media | Local assets, Kokoro speech, Whisper, caption correction, FFmpeg and optional illustration attachment | [packages/media](../packages/media/src) |
| Timeline | Deterministic silent/measured audio timelines and branded render plans | [packages/timeline](../packages/timeline/src) |
| Video | Remotion registry, shared preview/export and visual components; optional native technical tool | [packages/video](../packages/video/src), [Python tool](../packages/video/python/framepilot_video) |
| Runtime | Configuration, workspace paths, local/remote provider boundaries | [config.ts](../packages/runtime/src/config.ts) |

Normal project lifecycle: Studio/CLI -> WorkflowService -> durable Worker generation -> approved storyboard -> verified speech/captions and measured timeline -> choreography and frozen manifest -> supervised Remotion render -> verified original files -> human editorial review. The schema and storage boundaries are not optional. A theme is a versioned visual contract; a channel is a grouping of projects and theme references; neither is a second production engine.

## 2. Creator workspace and lifecycle

| ID / capability | State and limits | Canonical implementation / evidence |
| --- | --- | --- |
| C01 Project library, creation and revisions | Q; English/en-us, landscape or portrait, title/topic/audience/tone/instructions, 5–120s or 900–1200s | [new-project-form](../apps/studio/app/projects/new/new-project-form.tsx), [project form](../apps/studio/lib/project-form.ts), [revision lifecycle](revision-lifecycle.md) |
| C02 Fast private automatic production | Q, scoped 30–90s; local Gemma; automatic approval/media/export only after gates, no public upload | [automatic-private-export](../packages/storage/src/automatic-private-export.ts), [production](../apps/worker/src/production.ts), [live browser gate](../e2e/fp060-automatic-production.live.ts) |
| C03 Manual/Detailed generation and review | Q for tested shorts; explicit stage actions and editable draft, approval and fork | [generation](../packages/ai/src/generation.ts), [studio generation](studio-generation.md), [workflow](workflow-orchestration.md) |
| C04 Channels, ordered reusable themes, default theme, membership and standalone library | Q in isolated DB/API/browser; O in deployment; standalone reuse never creates membership | [creator-channels](../packages/storage/src/creator-channels.ts), [creator-channel contract](../packages/schemas/src/creator-channel.ts), [creator browser test](../e2e/studio-creator-real.channel.ts) |
| C05 Native production theme versioning and exact digest binding | Q in isolated DB/API/browser; O in deployment; no implicit upgrade | [native theme contract](../packages/schemas/src/creator-native-theme.ts), [storage](../packages/storage/src/creator-native-themes.ts), [creator workflow](creator-workflow.md) |
| C06 Legacy brand presets and full branded production | Q in historical real branded export/browser scope; exact version, palette/fonts, supported character selection, intro/outro, transitions and caption styling; separate existing brand plan | [brand preset](../packages/schemas/src/brand-preset.ts), [brand render plan](../packages/timeline/src/brand-render-plan.ts), [brand history](brand-presets.md) |
| C07 Native theme brand presentation phase 1 | Q: actual Fast 58.645s export, visible captions/fade; 5–120s Manual creation and 30–90s Fast, full Manual export not yet live-qualified. Only exact caption colors/font/size and cut/fade inheritance; separate palette copy | [brand-presentation](../packages/schemas/src/brand-presentation.ts), [BrandCaption](../packages/video/src/BrandCaption.tsx), [frozen foundation](frozen-creator-foundation.md) |
| C08 Authoring-only channel profiles | O/I; separate stored kind and locked reference workflow, not native automatic video | [channel-profile](../packages/schemas/src/channel-profile.ts), [channel-profiles](../packages/storage/src/channel-profiles.ts), [channel director workflow](../apps/worker/src/channel-director-workflow.ts) |
| C09 Script/storyboard editing and scene proposals | Q; edit narration/properties, order/add/duplicate/remove, version conflict rejection, isolated AI proposal review and acceptance, fork approved revision. Source now supports explicit authored technical storyboard import through native creation; local qualification pending, no generation job or automatic approval | [storyboard editor](storyboard-editor.md), [scene proposal](../packages/ai/src/scene-proposal.ts), [UI](../apps/studio/app/projects/%5Bid%5D/storyboard-editor.tsx) |
| C10 Shared workspace stages and preview | Q; Script/Media/Preview/Export, measured timeline/playhead, revision switching, audio/playback coordination and responsive layouts | [creator workspace](creator-workspace.md), [workspace timeline tests](../apps/studio/lib/workspace-timeline.test.ts), [preview state tests](../apps/studio/lib/preview-state.test.ts) |
| C11 Job monitoring, cancellation, retry, history, diagnostics | Q in tested scope; durable jobs, reconciled uncertain mutations, persisted progress, readiness and export history | [durable queue](durable-queue.md), [job reliability](job-reliability.md), [local API](local-api.md), [workflow-cli](../apps/worker/src/workflow-cli.ts) |
| C12 Unified management and automatic theme recommendation | G; existing manual compatible theme selection and AI visual-source choice are not an unrestricted cross-channel theme generator. Native full intro/outro/character replacement and long-form native brand presentation also remain open | [creator workflow](creator-workflow.md), [roadmap](../todo.md) |

## 3. Generation and video direction

| ID / capability | State and limits | Canonical implementation / evidence |
| --- | --- | --- |
| A01 Local structured script and storyboard generation | Q in tested scope; schema-validated output, bounded repair, model identity; current approved local model Gemma 4:12b | [generation](../packages/ai/src/generation.ts), [prompts](../packages/ai/src/prompts.ts), [Ollama](../packages/ai/src/ollama.ts), [generation tests](../packages/ai/src/generation.test.ts) |
| A02 Visual-source eligibility and scene registry | Q; nine registered scene types: typography, stick-figure, diagram, line-chart, bar-chart, comparison, whiteboard, quote, illustrated-composition. Explicit short source selection, chart provenance and validated visual properties | [storyboard schema](../packages/schemas/src/storyboard.ts), [registry](../packages/video/src/registry.tsx), [semantic planning](semantic-visual-planning.md) |
| A03 Standard technical architecture artwork | Q, owner-accepted direction for tested shorts; exact supported role/asset catalog, no generic substitute when mandatory. Local catalog availability/rights required | [diagram-objects](../packages/schemas/src/diagram-objects.ts), [StandardArchitectureArtwork](../packages/video/src/StandardArchitectureArtwork.tsx), [technical checkpoint](frozen-creator-foundation.md) |
| A04 Typed diagrams, semantic object editing, layout and animation | Q in tested scope; node/edge/group identities, object states and manual animation editor, deterministic engine | [diagram objects](diagram-objects.md), [object animations](object-animations.md), [engine](../packages/video/src/object-animation-engine.ts) |
| A05 Technical execution and continuity | Q for accepted tested mechanisms; semantic route/state lifecycle, measured caption anchors, numeric protection, cache and queue examples, no fabricated events | [execution director](../packages/ai/src/execution-director.ts), [execution plan](../packages/schemas/src/channel-execution-plan.ts), [technical continuity](../packages/schemas/src/technical-continuity.ts), [stage](../packages/video/src/ChannelExecutionStage.tsx), [frozen foundation](frozen-creator-foundation.md) |
| A06 Narration-synchronized choreography | Q for tested short paths; scene-level measured bindings and exact manifests, manual object controls remain distinct | [measured choreography](../apps/worker/src/measured-choreography.ts), [narration choreography](narration-choreography.md) |
| A07 Original psychology illustrated story worlds and storybook | Q engineering, O profile, editorial HOLD; v1/v2 and storybook v1 retained. Latest original 6-scene branded Fast output had one repeated composition. Do not equate render success with storytelling acceptance | [PsychologyStorybookV1](../packages/video/src/PsychologyStorybookV1.tsx), [illustrated motion](../packages/ai/src/illustrated-motion.ts), [frozen foundation](frozen-creator-foundation.md) |
| A08 Reusable character/prop/scene components, camera and motion experiments | I with tested subcontracts; character rig, walk cycle, illustrated assets, cinematic mechanism worlds, semantic beat stages; no general automatic physical staging guarantee | [character rig](../packages/video/src/character-rig.ts), [illustration camera](../packages/video/src/illustration-camera.ts), [cinematic plan](cinematic-quality-plan.md), [visual review](fp060-visual-coverage-review.md) |
| A09 Optional local illustration editing / ComfyUI | O; explicit flag and provider readiness, verified PNG/receipt/attachment contracts; not mandatory for technical videos, no AI-generated final artwork in current channel policy | [ComfyUI](comfyui-provider.md), [illustration attachment](../packages/media/src/illustration-attachment.ts), [illustration edit browser tests](../e2e/studio-illustration-edit.spec.ts) |
| A10 Hosted inference and usage accounting | O; existing allowlist, provider identity, exact operation grant, dated rates, durable spending cap and recovery. No authorized paid request from this audit | [AI providers](ai-providers.md), [gateway](../packages/ai/src/gateway.ts), [gateway tests](../packages/ai/src/gateway.test.ts) |
| A11 Section-based documentary authoring | Q engineering in historical scope; 900–1200s, existing `generateDocumentaryDraft` splits into 8–10 sections, calls short generator, carries context, persists checkpoints; no technical-long-form editorial approval | [documentary.ts](../packages/ai/src/documentary.ts), [documentary tests](../packages/ai/src/documentary.test.ts), [documentary generation](documentary-generation.md) |
| A12 Micro/modular documentary and independent resume | Q engineering/hosted scoped and local journal tests; O on integrated hosted route; bounded attempts, independent checkpoints, immutable plan, recovery ledger and transactional publication. Local journal is not a qualified normal modular local job | [modular store](../packages/ai/src/documentary-modular-store.ts), [modular tests](../packages/ai/src/documentary-modular.test.ts), [closure](fp059-fp061-closure.md) |
| A13 Long-form accepted technical policy | O, P0 staged: same-revision settled hybrid recovery implemented in source; qualification pending.  explicit technical-documentary-v1 brief connects existing section authoring, artwork validation, calibrated media and standard rendering. Local static and 288 focused tests passed at 8a9c92bb; local 40-scene draft editorial HOLD. GPT-5 adapter live probe passed; narrow hosted technical route staged, actual authoring/export pending; not enabled on earlier running image. Do not recreate authoring/rendering. | [technical launch source audit](technical-channel-launch.md) |
| A14 Private channel director, semantic references, quality and premium reference review | I/O; scoped receipt-bound per-scene planning, separate approval and reference assembly; not the ordinary creator engine or a required long-form integration | [channel director workflow](../apps/worker/src/channel-director-workflow.ts), [channel video assembly](../apps/worker/src/channel-video-assembly.ts), [semantic director](../packages/ai/src/channel-semantic-director.ts) |

## 4. Speech, timing, media, render and delivery

| ID / capability | State and limits | Canonical implementation / evidence |
| --- | --- | --- |
| M01 Local speech and voice settings/preview | Q for tested English voices/settings; local Kokoro and fingerprinted asset/cache, calibrated documentary speech uses exact approved profile | [local speech](local-speech.md), [Kokoro](../packages/media/src/kokoro.ts), [documentary pacing](../apps/worker/src/documentary-pacing.ts) |
| M02 Speech measurement, bounded duration correction and narration rewrite proposals | Q scoped; measured duration compared to target, approved edits/rewrite proposal, no silent timing fiction | [duration correction](duration-correction.md), [narration rewrite](../packages/ai/src/narration-rewrite.ts), [automatic preparation](../apps/worker/src/automatic-narration-preparation.ts) |
| M03 Whisper captions, source binding and editing | Q; raw transcription and derived corrections separate, edit cues/split/merge where eligible, stable timing and selective regeneration; not guaranteed word-perfect output | [caption alignment](caption-alignment.md), [caption reconciliation](../packages/media/src/caption-reconciliation.ts), [studio media](studio-media.md), [caption operations tests](../apps/studio/lib/caption-operations.test.ts) |
| M04 Selective media regeneration, asset verification and cache | Q; exact narration/voice/provider/source fingerprints, immutable frozen revisions, preserved unchanged assets | [artifact caching](artifact-caching.md), [media storage](media-storage.md), [cache](../packages/storage/src/cache.ts), [media panel](../apps/studio/app/projects/%5Bid%5D/media-panel.tsx) |
| M05 Silent and measured timelines | Q; measured frame allocation, pauses and caption anchors, immutable manifest plus theme | [silent timeline](silent-timeline.md), [audio timeline](audio-timeline.md), [timeline tests](../packages/timeline/src/audio.test.ts) |
| M06 Shared Remotion previews and deterministic rendering | Q; landscape/portrait tested in scoped outputs, standard and illustrated compositions, captions and original media | [Remotion](remotion-foundation.md), [MasterComposition](../packages/video/src/MasterComposition.tsx), [narrated renderer](../apps/cli/src/narrated-render.ts) |
| M07 Modular chapter rendering and assembly | Q engineering; exact episode IDs and 8 scenes/episode, 8–10 episodes, provenance-gated. Verified 16:17 original export, not blanket editorial approval | [modular render](../apps/cli/src/modular-render.ts), [mode dispatch](../apps/worker/src/modular-render-route.ts), [FP-059 closure](fp059-fp061-closure.md) |
| M08 FFmpeg, WAV/PCM, export verification and playback/download | Q; private H.264/AAC MP4, burned-in captions, SRT/VTT, manifest, metadata, hash and decode verification; no publishing side effect | [FFmpeg](ffmpeg-media.md), [export verification](../apps/worker/src/export-artifacts.ts), [studio export](studio-export.md) |
| M09 Brand render workflow | Q historically scoped; separate legacy brand render queue/approved plan; native brand presentation uses normal renderer, not this queue | [brand-render-queue](../packages/storage/src/brand-render-queue.ts), [brand composition](../packages/video/src/BrandComposition.tsx), [brand presets](brand-presets.md) |
| M10 Native optional technical-video tools | I/O; maintained Python tool and existing operator integration, not replacement for canonical Remotion creator workflow | [Python tool README](../packages/video/python/framepilot_video/README.md), [end-to-end CLI](end-to-end-cli.md) |
| M11 Publication package and automatic distribution | G for qualified YouTube workflow; existing MP4/SRT/VTT available. Titles/descriptions/thumbnail/chapters and rights review are manual launch work; no scheduled automatic publishing or public-release guarantee | [editorial review](editorial-review.md), [licensing](licensing-review.md), [roadmap](../todo.md) |

## 5. Persistence, reliability and release

| ID / capability | State and limits | Canonical implementation / evidence |
| --- | --- | --- |
| P01 PostgreSQL schema and durable revisions | Q across tested migrations; source migrations through 025, do not infer applied live ledger from source | [migrations](../packages/storage/migrations), [repositories](../packages/storage/src/repositories.ts), [database persistence](database-persistence.md) |
| P02 Durable leases, recovery, cancellation and atomic completion | Q scoped; Worker, job checkpoints, cache and ownership/lease gates. Bounded transient heartbeat recovery tests passed; 90s production lease deployed; live inference recovery not yet qualified | [queue](../packages/storage/src/queue.ts), [workflow](../packages/storage/src/workflow.ts), [job reliability](job-reliability.md) |
| P02a Native host resource preparation | Q scoped; 17 focused tests, host LaunchAgent, native readiness and real Docker file-bridge preflight/monitor verified; enabled in deployed main at dbc91417. No forced swap clearing; live production behavior pending | [host resource manager](../scripts/host-resource-manager.py), [Worker gate](../apps/worker/src/host-resources.ts) |
| P03 Local asset integrity, revision and export provenance | Q; private data paths, immutable revisions, verified asset and export metadata, separate original/derived records | [lifecycle](../packages/storage/src/lifecycle.ts), [media store](../packages/media/src/store.ts), [data lifecycle](data-lifecycle.md) |
| P04 Local/host boundaries and readiness | Q in tested private environment; loopback API, origin validation, diagnostics; not public multi-user hosting | [local origin](../apps/studio/lib/local-origin.ts), [health API](../apps/studio/lib/health-api.ts), [security](security-review.md) |
| P05 Tests and deployment/rollback | Q scoped evidence; source static checks, Vitest, isolated Playwright, real isolated DB/media gates, exact image backup/rollback procedures. New candidate activation HOLD | [test strategy](test-strategy.md), [deployment](container-deployment.md), [dependency security](dependency-security.md), [freeze](frozen-creator-foundation.md) |
| P06 Asset/model rights and public distribution | G for blanket commercial/public package approval; exact output rights and current terms must be reviewed, keep evidence | [licensing](licensing-review.md), [distribution](distribution-compliance.md) |
| P07 Capacity and housekeeping | Q for tested single-heavy-job operation; no indiscriminate prune, preserve stashes/evidence/models/data/rollback. Multi-channel throughput and multilingual support not qualified | [storage cleanup](storage-cleanup.md), [performance benchmark](performance-benchmark.md), [roadmap](../todo.md) |

## 6. Use the existing installation

The preferred normal entry is the already-running trusted local Studio at http://127.0.0.1:3000. No rebuild or activation is implied by a Git pull. Inspect the active installation without changing it:

```bash
cd ~/Projects/framepilot
git status --short
git log -1 --oneline
docker inspect --format '{{.Name}} {{.Image}} {{.State.Running}}' \
  framepilot-studio-1 framepilot-worker-1 framepilot-db-1
curl -fsS http://127.0.0.1:3000/api/health
```

Record only non-secret identifiers and health results. Do not print full Docker environments, credentials or resolved Compose config. If not running, inspect the exact approved local deployment record before restarting; do not follow historical candidate image commands. The frozen branded candidate is not yet activated. Missing flags or source-vs-runtime differences are not evidence a feature is missing in source.

| Existing screen / command | Use |
| --- | --- |
| `/projects`, `/projects/new` | Normal project library and creation. Manual or scoped Fast. |
| `/projects/<id>` | Existing Script, Media, Preview and Export workspace; inspect actual revision state. |
| `/channels`, `/channels/native-themes`, `/standalone` | Saved channel/theme and standalone creation when creator workflow enabled. |
| `/channels/profiles` | Separate authoring-only profile management when eligible. |
| `/brand-presets` | Legacy reusable versioned brand presets. |
| `/diagnostics`, `/settings` | Readiness and runtime configuration display. |
| `pnpm framepilot --help` | Existing native CLI help; inspect before running commands. |
| `pnpm video:local --help` | Optional maintained technical-video CLI. |
| `pnpm --filter @framepilot/worker workflow` | Operator CLI; see [command source](../apps/worker/src/workflow-cli.ts) for exact arguments and safety boundary. Do not assume its mutation commands are read-only. |

Existing source flags (not a deployment recipe): `FRAMEPILOT_ENABLE_CREATOR_WORKFLOW` gates channels/saved native themes, `FRAMEPILOT_ENABLE_CHANNEL_AUTHORING` gates separate authoring-only profile routes, `FRAMEPILOT_EXECUTION_DIRECTOR` and `FRAMEPILOT_REQUIRE_EXECUTION_EXAMPLE` select bounded technical execution behavior, `FRAMEPILOT_ENABLE_CALIBRATED_PACING`, `FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY`, `FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY` gate documentary variants, `FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT` gates optional illustration, and hosted generation/recovery has separate flags plus explicit consent. Some flags are not passed through the base Compose service definitions; do not assume setting a host variable updates containers. Use approved exact-image qualification/activation, not ad hoc flag changes.

## 7. Maintain the catalog without duplicate work

- Before implementation: locate the capability ID, actual entry point, schema, tests and accepted receipt. Reuse an existing implementation even if a different UI label or historical task ID is used.
- Classify missing work as a defect, missing connection, missing capability, qualification or activation. A disabled feature, unsupported duration or failed generation does not establish missing implementation.
- Use [todo.md](../todo.md) for active gaps only. Update the existing catalog entry and link to new tests/evidence when status changes. Do not create a new parallel checklist or prompt-retry ladder.
- Historical docs and scripts contain useful exact evidence but may have outdated commands, model names, flags, task anchors or candidate images. They are not current run instructions. Use this catalog, current source, exact frozen receipts and current deployment procedure first.
- Historical research lives under `experiments/`; some tests are explicitly invoked by `pnpm test:video:python`. Do not remove research dependencies, smoke tools, migration files, models, stashes, images or original media without dependency and retention review. The detached duplicate launch runner was removed from active source; [exact historical runner](https://github.com/sinariazi/framepilot/blob/dbf3616ee943e36b47782e48a536334f169b1272/apps/worker/src/technical-documentary-launch.ts) and its local evidence remain.
- Verify with targeted source tests and typecheck/lint. Existing fixture browser tests are not live production evidence; full gates only at meaningful changed boundaries. See [test strategy](test-strategy.md).

Current first-film authoring update (2026-12-15): the GPT-5 technical route's third real job completed one chapter, then failed chapter-two word-range validation. The owner directed use of existing chunking and local/hosted allocation instead of further experiments. The staged `technical-hybrid-v1` route reuses micro-scene narration allocation/editing, the technical scene-level slot planner and the existing Gateway grant/journal. Per-scene source identity and local digest are retained; existing section checkpoints/assembly and measured local media remain. No new live inference or publication; prior paid usage reconciliation and terminal-job recovery remain unresolved.

Current deployment: the canonical Compose main stack enables creator workflow, calibrated pacing and technical execution direction; the explicitly selected technical GPT-5 route uses existing local/hosted authoring. Superseded detached research trees and launchers are archived in Git rather than shipped. The current local activation procedure is [main-only deployment](container-deployment.md#current-main-only-local-deployment). Qualification and editorial status above are historical unless a new receipt establishes the current runtime.
