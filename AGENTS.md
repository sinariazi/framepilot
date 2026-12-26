# FramePilot contributor instructions

Read [the capability catalog](docs/capability-catalog.md) and [todo.md](todo.md) first; the catalog is the current feature inventory and todo is the sole active delivery queue. Identify the existing capability, canonical source and tested scope before implementing. Update the same catalog entry when a feature or qualification changes. [README.md](README.md) describes the canonical architecture. [Frozen creator foundation](docs/frozen-creator-foundation.md) defines immutable checkpoints and evidence. Work directly on main only. Do not treat old logs as new tasks.

## Fresh conversation / continuity

Use [FramePilot project continuity](.agents/skills/framepilot-project-continuity/SKILL.md) when resuming from a new chat, reviewing status or logs, maintaining storage, implementing or deploying a shared feature. Recover current state from repository contracts, exact Mac evidence and the active roadmap, not old chat memory. Invoke the other three named skills for channel/style, video authoring and YouTube packaging as appropriate. Global ChatGPT skills and local Codex links are distinct; keep all four aligned with these source manifests.

Read [the no-memory production handoff](docs/production-handoff.md) to identify the next incomplete gate and reproduce the normal production path. Do not repeat accepted gates or treat a supplied command as proof of execution. A real content successor remains in its existing project; do not create duplicate videos or requalify unchanged shared capabilities.

## Owner-requested video authoring

For every new actual video the owner requests in chat (channel or standalone; long-form or Short; authored or assisted Fast/Manual), follow [the mandatory YouTube publishing skill](.agents/skills/framepilot-youtube-publishing/SKILL.md) as part of the same handoff. Deliver copy-ready title/alternatives, description, SEO keywords/tags/hashtags, pinned comment, upload settings and launch plan directly in chat. No routine thumbnail generation; deliver text-only publishing packages. Finalize against the measured cut; never invent chapters, rights, metrics or virality. No publishing metadata or thumbnail files in the application, DB or Git; no eighth production file, new menu or automatic publication. Channel-only onboarding and engineering tasks do not trigger a new video.

Every owner-requested new channel must have a complete independent onboarding package under `content/<actual-channel-id>/`, even when the sole reference is a screen recording. Follow the style consultant skill's bootstrap, reference analysis, setup/theme, complete style, production requirements and channel-specific seven-file video package instructions. Use the existing creator API to persist the requested channel, read back its real references, then bind and review its style. Never treat a generic preset or placeholder folder as a completed channel. Do not create a video without a requested topic or silently alter existing channels.

Before any channel-specific externally authored video or style update, follow [the channel style consultant skill](.agents/skills/framepilot-channel-style-consultant/SKILL.md). First request a fresh read-only channel authoring context export; require exact current approved editorial-style version and digest, exact theme roster and actual available artwork/capabilities. Establish or revise an original style bible from reference evidence when missing or stale. Store the approved style in the additive versioned channel editorial table; never rewrite existing presets. Do not copy reference creators or invent support. Keep the existing automatic application unchanged.

When the owner asks to create, make, generate or prepare a video from a topic for a FramePilot channel, follow [the FramePilot video authoring skill](.agents/skills/framepilot-video-authoring/SKILL.md) before writing any content. This is the default externally authored workflow unless the owner explicitly requests automated generation or a different task. Deliver complete narration, per-scene budgets, concrete descriptions, schema-valid visual graphs or illustrated compositions, and narration-grounded animation instructions, bound to the exact saved channel/theme. Validate the current production contract, commit the content directly to main, and return a local Mac import command for a new ordinary editable draft. Keep explicit human approval, measured media and rendering in the existing application; do not create fake completed jobs, bypass unsupported durations, or represent unconsumed editorial instructions as executable bindings. Use the actual skill and current source, not stale session summaries.

## Studio navigation and workflow ownership

Use the shared project library for all video title changes and recoverable deletion. Do not duplicate per-channel rename/delete routes or editors. Trash belongs inside Videos; preserve immutable content and original membership, block deletion during active jobs, and never purge shared media as a side effect of deletion. Explicit permanent deletion is a separate, owner-confirmed plan for ordinary trashed projects only; preserve registered assets and protected histories until ownership/reference review is qualified. Never disable immutable guards globally or unlink files before the purge receipt commits.

Maintain one primary entry per purpose: Overview, Channels (channel identity, style bible, assigned themes and videos), Videos (all/standalone library views), Styles & themes (shared native themes, legacy brand presets and opt-in profiles), Settings (configuration and diagnostics). Keep existing deep links and legacy feature-flag mode working. Do not add a duplicate sidebar destination, overlapping editor or second production wizard. New video creation must clearly distinguish channel membership from standalone theme reuse. The existing project stages Script → Media → Preview → Export and revision/approval lifecycle are canonical. Keep channel style viewing read-only; authoring and explicit save remain in the consultant workflow. Verify navigation, keyboard accessibility, scope isolation and actual existing workflow behavior in browser tests before activation.

## Permanent multi-channel production line (owner directive, 2026-12-17)

Systems of Tomorrow is the first acceptance channel for the shared engine, not a bespoke production implementation. A second channel and every later ordinary supported video must reuse the qualified deployed engine with only data/content changes: current approved style, native theme, artwork/character selections, research, narration, scene compositions, typed visual data and measured animation directions in the seven-file package. No source edits, database migrations, new Docker images, special review scripts or repeated foundation qualification for an ordinary supported video. Normal Studio stages and one authored import command are the production path. Every video still needs automated validation and a final editorial/rights check; perfect output or virality cannot be guaranteed.

Before adding a capability, search existing modules and prove a genuine missing primitive. Implement versioned channel-neutral data contracts and reusable layout/render components (not a renderer for a topic, scene number, video, channel, particular labels or narration). Editorial statements, example values, role labels, table cells, timeline positions, and shot choices belong in authored files; code owns safe layout, supported semantic tokens, deterministic timing and state/asset validation. Never inject arbitrary executable code/markup or unverified coordinates/timestamps. Existing narrowly scoped review treatments are compatibility/qualification evidence, not the preferred authoring vocabulary; do not extend their pattern. Preserve historical manifests. For each new generic primitive test at least two distinct narratives/role identities and a different theme, plus both supported orientations, missing/stale/invalid inputs and the canonical preview/export path. A test fixture is not a second production channel or editorial approval.

Use [the production-line acceptance contract](docs/production-line.md) and its executable portability regression tests. Distinguish source implementation, local qualification, deployed availability, cross-channel proof and film editorial acceptance. Treat every accepted milestone as a cumulative baseline for all subsequent releases, not as a one-film experiment. Before marking a release ready, reconcile every in-scope qualified capability in the catalog with its canonical Studio/worker/renderer path, versioned contract, regression coverage and deployed availability; retain the exact evidence and record any deliberate scope exclusions or compatibility exceptions. A channel or standalone video must inherit all compatible shared capabilities automatically through its selected production contract, without channel-specific code, duplicated orchestration or manual engineering steps. In particular, preserve measured narration/caption bindings, generic visual and object-motion primitives, revision isolation, standard and modular rendering, final narration mastering and fail-closed export integrity. Verify the changed integration boundary and reuse unaffected qualification receipts; never silently drop an earlier feature, imply unsupported formats are qualified, or mark deployment or cross-channel acceptance complete on source evidence alone. Consolidate changes into one release; no manual per-scene engineering loop in routine production. A new unsupported genre or primitive can require an explicitly scoped shared extension; it must not be hidden in a content file or falsely advertised as supported.

## Delivery and duplication control

- Foundation freeze is complete. Current P0 is the first publishable Systems of Tomorrow technical documentary, using existing production modules and private qualification as described in [technical channel launch](docs/technical-channel-launch.md). Do not restore, run or extend the retired detached technical-documentary-launch runner (preserved in Git history, removed from active source). Audit the canonical documentary section, checkpoint, approval, media and renderer boundaries before writing a long-form adapter. Do not copy their orchestration or add topic-specific retry phases. A new technical documentary policy must be explicit, versioned and tested without changing historical behavior. Do not start a parallel psychology engine or infer psychology editorial approval from technical qualification. When the owner moves to another channel, use the existing channel onboarding and shared production workflow in `docs/production-handoff.md`; qualify only a demonstrated essential shared capability gap. Historical launch priorities are not a prohibition on owner-directed channel onboarding. Preserve accepted technical direction, current creator contracts, original evidence and immutable tags; future psychology work remains explicitly versioned and opt-in.
- Search existing code, tests, scripts and completed task IDs before implementing. Extend canonical Studio/worker/schemas/storage/timeline/media/renderer; no competing production engine, duplicate state machine, topic-specific production components or silent authored creative fallback.
- Update current status in README and the active roadmap, not a new repeated history paragraph. Historical evidence remains in Git and local receipts.

## Visual and timing contracts

- Both Fast and Manual use exact selected theme and visual sources. Immutable versions/digests, project membership, revision bindings and exports cannot drift. Enforce profile and asset eligibility. Prefer pinned authentic technical art and reusable original/appropriately licensed illustration; no generated final artwork, fabricated vendor art or unauthorized asset copying.
- The model selects semantic actors, routes, operations and narrated outcomes, never arbitrary coordinates, executable code, paths or timestamps. Caption IDs anchor measured motion; the compiler allocates frames. Caption segments are not word-level timing or factual proof.
- Use the shared channel-execution lifecycle compiler; acknowledgement is not completion, timeout is not cancellation. Validate exact graph, identities, route eligibility, operations and chronology. Derive all execution labels, state, timers and counters from one deterministic timeline. No fabricated outcomes, numeric claims or arbitrary visual events.
- Preserve historical unmarked behavior, illustrated continuity and V1–V6 measured technical contracts. Keep compatible geometry and inherited states, explicit eligible entrances/exits/draws/disconnections, no unspoken motion from graph differences. Ordinary traffic cannot use blocked/failed/trial endpoints. A probe is attempt evidence, not success.
- Bind new motion/visual plans to exact scene, revision, narration, WAV fingerprint, caption anchors, theme and timing. Reject stale bindings and replan only affected scenes. No hand-authored fixture claimed as actual generated video. Keep independent brand identity and original visual language without copying a reference creator.

## Natural narration

Follow [the P0 narration quality contract](docs/narration-quality.md) for voice changes. Preserve all existing workflows and legacy media; qualify local male voice candidates before integration and require owner listening acceptance. This is a scoped exception to the no-new-engine rule for narration benchmarking only, not authorization for paid inference or deployment.

## Runtime and data protection

- Gemma 4 12B only for new authorized local generation; compact bounded planning, Kokoro/Whisper and existing Remotion. Hosted inference requires fresh explicit owner authorization and budget. GPT-5 live structured-output qualification passed; use the existing hosted job, Gateway adapter and reservation journal for the first actual technical film. Do not repeat generic model experiments, build a second authorization/cost system or reopen completed provider qualification without a demonstrated defect. No new dependencies, engine, downloads, infrastructure or publication without authorization.
- One heavy workload at a time; follow [storage cleanup](docs/storage-cleanup.md) and scratch-adjusted floor (at least 20 GiB; higher gates where specified).
- Protect deployed/frozen/rollback images, live database/media, models, registered assets, credentials, backups and evidence. No blanket removal, git clean -fdx, global prune, Docker volume pruning or forced image removal. Preserve uncommitted changes and stashes. Audit exact dependencies before deleting experimental code.
- Preserve security gates, cost ceilings, immutable revisions, provenance, asset rights and human publication approval.

## Verification and release

- Format only intended files; run diff check, focused tests and typecheck/lint. Disclose unexecuted checks. No claims of tests, renders or deployment not performed.
- One consolidated full gate at meaningful release boundaries; retain successful evidence. No repeated identical qualification or full renders without a demonstrated defect or changed contract. Static fixtures and a valid export do not establish editorial quality.
- Normal production is Studio; terminal commands are for engineering qualification. Source freeze is not activation. Use exact candidate verification, security, fresh backup, restored-copy migration and rollback; preserve the active runtime. Activation and publication require separate explicit approval.
- The current branded short passed presentation review but psychology storytelling remains HOLD. Unmarked technical parity remains pending; do not claim release readiness or weaken compatibility guards.

[Historical contributor instructions](https://github.com/sinariazi/framepilot/blob/b7d367f685e64feef40efc2b722eb9d76184b634/AGENTS.md) retain detailed decisions and prior safety receipts.

## Current first-film execution priority

Owner explicitly directed an end to generic testing/experimentation and repeated full documentary restarts. Reuse the existing FP-059 section/micro-scene allocation, technical slot planner, scene validation, durable journal, and deterministic assembly. Local Gemma handles bounded pacing edits and individual scene plans; paid GPT-5 handles difficult factual narrative and individual locally rejected scenes within the existing explicit authorization and reservation controls. Keep true per-stage model provenance, original failed-job evidence, and accepted checkpoints. Do not claim terminal hosted job recovery exists or begin another paid run from an unreconciled budget. New source must be described as unexecuted until verified; do not reopen already-qualified provider or rendering experiments.

## Consolidated main application

The owner directed a single main-app deployment and retirement of obsolete application images and research implementations. Use `scripts/deploy-main.py` and canonical `compose.yaml`, never the private review runtime for new channel production. Removed Hyperframes/Atelier research and their detached pilot launchers remain in Git history. Do not copy those engines into production or revive experiments. Preserve compatible production modules, offline regression tests and historical evidence, all project/media/model/usage data, and one verified rollback pair until a replacement is healthy. Archive the pair with verified image config digests and an archive checksum before retiring it from Docker; keep it in Docker if archiving is unsafe. Retire only provably FramePilot-owned superseded application images after verification; never prune volumes or unrelated images. The owner authorizes local activation, not any security exception, hosted job submission or publication. Engineering-verified capabilities and editorially unqualified output remain distinct.


## Approved visual baseline

Preserve the owner-approved visual baseline recorded in `docs/approved-visual-baseline.md`. Reference clips are approved; automatic production qualification and activation remain separate gates.

## Cross-session repository synchronization

Before modifying repository files, fetch origin/main and inspect
local/remote divergence and working-tree status. Preserve existing
uncommitted changes and qualification evidence. Never overwrite
another session's implementation or force-push shared main.

Push completed, verified changes before handing work to another
agent or session. Avoid concurrent repository writers. If branches
diverge, reconcile both sets of changes explicitly and verify
unrelated application source and content remain intact.

Repository contracts and current source are authoritative;
conversation memory is supplementary. Record exact commits,
completed checks, pending work and deployment status at handoff.

## Mandatory development checkpoints

- GitHub main is the durable source of truth for verified implementation.
- Start every session by checking the branch, source revision,
  working tree, and existing development handover.
- Preserve all previously qualified shared production capabilities.
- Do not introduce channel-specific renderer forks or experimental
  bypasses for routine production.
- Commit and push each independently verified milestone before
  starting the next substantial implementation task.
- Update docs/development-handover.md at every milestone.
- Record modified files, test commands, actual results, blockers,
  remaining tasks, and exact continuation instructions.
- Distinguish source qualification, native runtime qualification,
  actual authored production, and editorial/publication approval.
- Never describe unverified or uncommitted implementation as
  completed production functionality.
- Never use paid inference without explicit owner authorization.
- Preserve historical projects, exports, and immutable revisions.
- Do not automatically publish or generate thumbnails.

## Mandatory backward compatibility

- Systems of Tomorrow is a protected production channel.
- New channel capabilities must be additive and explicitly selected
  through versioned production contracts.
- Existing technical visual policies must retain their behavior.
- Preserve existing theme versions, artwork, character identities,
  narration profiles, motion bindings and rendering semantics.
- Do not silently migrate historical projects or frozen manifests.
- Preserve previous qualified native source revisions, dependency
  lockfiles, runtime configuration and production artifacts.
- Preserve PostgreSQL volumes, database backups and historical media.
- Existing technical documentary regression tests must pass before
  integrating new illustrated production functionality.
- Compare protected production fixtures against the previous
  source baseline before approving deployment.
- Source qualification alone does not establish audiovisual
  equivalence.
- A new channel must not require changes to existing channel
  configuration or a separate application fork.
- Existing publication-ready videos must remain reproducible
  from their frozen production artifacts.

## Native production deployment

- Studio and Worker run natively on macOS.
- Docker is required only for PostgreSQL.
- Do not build Studio or Worker Docker images for native production.
- Obsolete application Docker images are not required rollback artifacts.
- Preserve qualified source revisions through Git tags.
- Preserve dependency lockfiles and native runtime compatibility.
- Preserve database contents, frozen manifests, assets, narration,
  captions and historical rendered outputs.
- Do not introduce channel-specific application forks.
- Qualify all existing channels before deploying shared changes.
- Do not run destructive database or volume cleanup.

<!-- framepilot-4e-checkpoint -->

### 4E — Illustrated production checkpoint

Preserve legacy renderer dispatch and existing authored revisions. Do not delete qualification fixtures, CLI tools or older renderers merely because they are not used by the newest channel. Require reference and reproducibility evidence before removal. No automatic publication.

<!-- /framepilot-4e-checkpoint -->
