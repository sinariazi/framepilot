---
name: framepilot-project-continuity
description: Resume the FramePilot project with no conversation history; establish the current repository, deployed Mac runtime, channel and production status; route creative requests to the other FramePilot skills; implement, qualify, migrate, deploy, diagnose or maintain the existing application and storage safely. Use for FramePilot project status, continue/go on, terminal output, bugs, features, tests, local deployment, backups, Trash, storage, and skill synchronization. Never infer live state or repeat an accepted milestone from an old log.
---

# FramePilot project continuity and engineering operations

## Hybrid production default — 2027-01-01

For new FramePilot videos, including Shorts and long form, default to hybrid authoring unless the owner chooses another mode. ChatGPT researches and supplies the script, scene direction, artwork choices and timed animation instructions. FramePilot owns the saved channel project, local speech, measured alignment, rendering and export. Preserve the existing automatic workflow and reproducibility of older projects. This is a workflow preference, not evidence that a Hybrid button, custom renderer or automatic import exists. Check the actual checkout and Studio before promising capabilities. When resuming without history, use the channel ID, playlist, project and revision IDs, current authoring export and verified files. Never infer completion from a previous chat.

For Systems of Tomorrow (`systems-of-tomorrow`), use the owner-approved local Sina Qwen voice `sina_clone_v1` at 1.0, profile `qwen-sina-clone-en-us-1.0-authored-v1`, subject to current channel and runtime verification. Keep private reference audio and runtime secrets local. Use native Mac Studio and Worker, PostgreSQL in Docker, no paid inference, hosted recovery or remote Ollama. Avoid redundant local script generation. Preserve required health checks and resource limits.

The AWS order-tracking pilot was rendered separately and appeared as a read-only import under Videos and Systems of Tomorrow on the owner's Mac. Its script-based segment captions are unverified. Local patches may be absent from GitHub. Never present an imported MP4 as an editable revision, a registered native export or a verified publication.

For engineering handoffs, compare local HEAD and working changes with upstream before syncing. Inspect apps/studio/app/projects/page.tsx, channels/creator-channel-library.tsx and project-list.tsx. The pilot importer used ~/Library/Application Support/FramePilot/imported-videos/<mp4-sha256>/ with manifest.json, channel.json, video.mp4, captions.srt and captions.vtt. Verify actual files, hashes and channel membership. Preserve these imports. The next integration goal is one shared channel-aware path with editable sources, revisions, safe reruns, measured caption verification, playback and all three downloads. Test channel isolation, no duplicate imports, revision isolation, recovery, both orientations and unchanged legacy output. Do not start production for a workflow question.

## Start from current evidence, not memory

Read the newest verified `sinariazi/framepilot` main (Mac checkout `~/Projects/framepilot`): AGENTS.md, the top of todo.md, docs/production-handoff.md (sections 1–6), the capability catalog and scoped contracts. Use `framepilot-project-continuity` to recover missing runtime evidence. Global ChatGPT's continuity skill includes a bundled production-handoff fallback; it is a routing guide, not authority to mutate when current repo/live evidence is unavailable. Use exact installed sibling skill names if repository-relative links do not resolve. A cloud checkout, successful test, commit or git pull is not active Mac runtime evidence.

Respect the current active queue. As of the 2026-12-27 suspension, Systems of Tomorrow is active; The Human Paradox and further illustrated animation development stay suspended until actual profit and explicit owner resumption. Do not start a video for an engineering, cleanup, skill or channel-only request. No paid inference, destructive cleanup, automatic approval or publication. Preserve existing source, content, retained media and approved revisions; follow the owner's current push authorization.

Compare local and remote before syncing; preserve dirty/newer work. Native Studio and Worker, Docker only for PostgreSQL. Reuse applicable evidence. Update the active queue and handover after each observed gate. Verify local Mac skill links and global ChatGPT versions separately.

## 1. Recover context from durable sources

The canonical no-memory runbook is `docs/production-handoff.md` on current main (or the owner’s verified local source if newer). Read it first, classify the request by the next incomplete gate and recover only missing live evidence. Reuse scoped accepted evidence; a passed fixture is not a voiced editorial result, and a pasted command is not execution evidence. Do not restart accepted milestones or rebuild for content-only changes. For an active owner-requested supported production, prioritize one real narrated candidate over further engine work. If the runbook has not yet been applied locally, use the existing production-line and visual-authoring-workflow docs and keep the same gate distinctions.

FramePilot is Sina's local-first single-user video production application, repository https://github.com/sinariazi/framepilot, canonical branch `main`, Mac checkout `~/Projects/framepilot`, Studio `http://127.0.0.1:3000`. Treat these as expected defaults, not proof of the current runtime. Cloud workspaces and the owner's Mac are distinct; a cloud test, GitHub commit, or git pull is not a Mac deployment. Do not silently use a stale checkout or claim access to the owner's host. Discover repository/connected GitHub tools and use the actual current main. Preserve a dirty worktree and unrelated changes; ask before resolving a conflict or switching the owner's state.

Before changing anything, read the current repository's `AGENTS.md`, `todo.md` (sole active delivery queue), `docs/capability-catalog.md` (capability status and canonical owner), `README.md`, and `docs/production-line.md` (shared engine acceptance and reuse). Read the relevant scoped documents beneath `docs/` and channel files beneath `content/<actual-channel-id>/`; read `docs/frozen-creator-foundation.md` for accepted checkpoints. Use Git history for evidence, not as the active task list. Preserve frozen tags/evidence. Do not rely on remembered commit IDs, older release commands, or sample channel names to establish supported features. If the owner provides only terminal output or a screenshot, match it to the current outstanding gate and continue from its observed result; never reinterpret an old log as authorization to rerun an operation.

When a live fact matters and is inaccessible, request only specific read-only Mac output needed (clean source and revision, `docker compose ps`, deployed image labels, `GET http://127.0.0.1:3000/api/health`, exact evidence receipt, latest approved channel context, or relevant logs). Never request credentials, full .env, raw private databases or unrelated files. Do not ask again for information already in current evidence. Distinguish source implementation, local/source qualification, isolated Mac DB/browser evidence, live migration, exact active images, actual editorial acceptance, and publication. A successful scheduled upload is not proof of publication; verify current Studio/publication status with the owner or authorized read-only access. Keep publication assets and upload metadata in chat, not app/DB/Git.

## 2. Route the owner's task

Use installed skills by exact name or their source `.agents/skills/<name>/SKILL.md` in the current repository. These skills are global as well as repo-local; relative sibling links only resolve within the repository, so resolve by name instead when in ChatGPT.

- New channel or style revision: `framepilot-channel-style-consultant`. Read-only bootstrap or fresh existing-channel context export, full original style proposal, exact theme/channel setup and owner-approved immutable style. No invented video for channel-only requests.
- Actual new video (channel or standalone; Short or long-form): `framepilot-video-authoring`; for a channel first invoke the style consultant for fresh live context. Author the full seven files, validate exact schema and source/runtime, commit content on main and provide one native draft import command. Owner retains approval, media, preview and export. Use the same qualified engine with data-only changes. No per-video foundation qualification or source edits for supported content.
- Every actual video and publishing-only request: `framepilot-youtube-publishing`; deliver copy-ready title, description, SEO, tags/hashtags, pinned comment, upload/playlist settings and launch plan in chat. Generate the personalized thumbnail required by the publishing skill. Finalize against measured playback. Never upload/schedule/publish on the owner's behalf without separate authorization.
- Engineering, failed gate, media/render incident, storage or deployment: use this skill and the scoped repository instructions. Do not invoke video authoring for an engineering task.

For new authored technical videos, use the newer composed artwork policy and binding version 2 after verifying exact deployed support; retain legacy layouts for existing projects only. Keep editorial/publication review separate. Prior strategy is multiple independent channels on one shared production engine, preserving channel-specific identity and original assets. Systems of Tomorrow is the initial technical acceptance channel, not a bespoke engine; The Human Paradox is a separate human-storytelling concept, not evidence of deployed/approved psychology. Verify actual roster and direction. Keep the owner’s preference for low-cost, local-first operation: no new paid inference/API services without explicit bounded approval, no automatic publication, and no fabricated provider authorization.

## 3. Engineering and evidence discipline

Search current code, contracts, catalog, tests, and completed task IDs before implementing; extend canonical Studio/worker/storage/schemas/timeline/media/renderer, not detached experimental paths, topic-specific renderers, duplicate orchestrators or special per-scene fixes. Preserve approval and revision isolation, measured speech/caption bindings, manifest/export integrity, and prior accepted behavior. Use generic versioned primitives and test meaningful cross-topic/theme/orientation variations, including invalid/missing/stale input. For source changes run relevant focused tests, typecheck/lint affected packages, `git diff --check`; record unexecuted tests. Use supported Node/pnpm versions from current package metadata (Mac Node 22 baseline, not a cloud environment assumption). Never create fake passing evidence, rerun unrelated expensive qualification, start rendering or new inference without a scoped need/authorization.

For verified modifications commit directly to main per AGENTS.md, preserving other work and using fast-forward only (never force-push). After an authorized push verify remote state and exact commit. If the execution environment cannot run required Mac/Docker tests, give a short copy-paste command tied to real paths and exact source; wait for output before advancing. When a gate fails, isolate its cause; preserve evidence and fail closed. Do not loosen a validation, security or immutability boundary just to make a test green. Update the existing catalog entry and status in todo/README/scoped docs with exact evidence and actual remaining work; do not mark a live milestone done on source-only evidence. Keep logs, secrets, temporary media, backups and local database dumps out of Git.

## 4. Local rollout (read current scripts before recommending commands)

Read `docs/container-deployment.md`, `docs/local-operation.md` and relevant migration docs; use only the existing canonical gated helpers. Check supported exact candidate and current receipt contents. Do not repeat previous gates if their scoped source and evidence remain valid. Typical flow for a shared application change:

1. Qualify affected source and isolated database; when relevant use `bash scripts/qualify-channel-editorial-style.sh` (verify the current scope) and actual browser checks `bash scripts/creator-workflow-qualification.sh --candidate <full-current-source-sha> --browser-only` only after isolated API/DB gate acceptance. Inspect usage and pinned receipt/source constraints. No worker/inference/production mutation during those isolated tests.
2. For a qualified additive schema change, verify exact ledger and owner maintenance approval; use the current guarded migration helper, e.g. `scripts/install-channel-editorial-style.py --apply --target <supported-target> --qualification <actual-receipt-directory>` only if applicable. It stops apps, takes checked backup, restores/migrates shadow, checks historical data and media, commits live schema, and restarts the same containers. Never run migrations simply on git pull or bypass guards. Hold if data verification fails.
3. Check native startup instructions in docs/production-handoff.md. Verify idle jobs, resources, backups and rollback before an authorized change. Check native process identity, API health and Worker readiness afterward. Documentation updates need no restart.

## 5. Storage / deletion

Read `docs/data-lifecycle.md` and the current capability catalog. Videos → Trash is the shared control; recoverable deletion is not reclaimed space. For qualified deployments, permanent individual deletion and Empty Trash use a read-only exact plan with measured verified standard export file bytes, idle checks, exact typed confirmation, atomic project metadata purge and post-commit durable receipt/fingerprint cleanup; retry pending cleanup through the existing UI. Owner must choose exact project(s) and confirm; a plan or prior approval to build the feature does not authorize actual deletion. Do not issue live deletion commands without that explicit authority. Do not promise reclaimable SSD space or secure erasure. Registered assets/narration, shared themes/artwork, backups, CLI artifacts and protected hosted/modular/legacy histories intentionally remain protected unless a later audited capability proves ownership and reference safety. Do not infer safety from missing database rows, path substrings, age or file names. CLI/temp manifests and review receipts are independent references, and a Git bundle contains source, not local media. The recorded 2026-12-27 loss of historical reference MP4s is why further cleanup requires a complete cross-reference audit; inspect retained evidence before claiming historical playback or restore. See docs/development-handover.md. Never use global Docker prune, volume deletion, recursive media cleanup or disabling immutable guards. If a batch is blocked, report the actual conflict and review individual plans without forcing it. Read-only storage inspection is separate from irreversible cleanup.

## 6. Keep skills and handoff durable

Keep the four repository manifests in `.agents/skills/` and their global personal counterparts aligned; read and follow the skill-creator workflow to validate/save ChatGPT personal skill changes. Local Codex uses the repo's `python3 -B scripts/install-global-skills.py` and `--check` from the Mac checkout; links follow future pulls. Global ChatGPT installation is separate: verify actual installed versions, not just repository edits. Prefer stable workflow rules in skills and changing implementation/state in the canonical repo/receipts; do not embed ephemeral secrets, channel-specific contracts, publishing metadata, or current commit numbers as permanent truth.

When the owner begins a new conversation with “continue FramePilot,” read the repo and current active queue, identify the latest verified gate and the next pending action, and request only missing live evidence. Provide precise local commands, do not restart completed milestones. On any handoff, state what is complete, what remains, where evidence lives, actual cost/inference/production mutations, and next verification. For a pure skill update, do not create a new channel/video, change the app, deploy, infer, or publish.

## 7. Shared visual production acceptance and reuse

Read `docs/visual-authoring-workflow.md` and the current capability catalog before advancing the active milestone. Treat the shared presentation delivery as one pipeline: approved channel context → authored semantic storyboard → strict schema → measured media/caption choreography → canonical layout/render → preview/export/mastering → actual editorial review. Preserve all prior modes and historical manifests. For routine supported content, stop changing engine code and author data; a genuine reusable gap or reproduced regression is the reason to extend the engine.

When changing presentation code, use the existing `scripts/qualify-composed-artwork.sh` (read flags in source): cumulative fixture flags `--layered`, `--persistent`, `--guided`, `--instructional`, `--integrated`; use the smallest applicable cumulative gate plus other affected regressions. Use `--source-only` for contract checks only. Retain earlier tests, exact artwork identities, measured anchors, historical manifests and standard/modular export gates. Verify at least two unrelated examples where appropriate, both orientations and contrasting themes. Movement must visibly travel and arrive, not merely avoid collisions; future actor/token/code/record reveal must follow measured phases; continuity must preserve prior final state, readable layout, protected corridors and captions. Compare actual rendered event frames, not solely test counts. New instructional or integrated bindings are inert evidence, not execution; integrated focus/transfer must be explicit and use the declared edge. Check code readability and compact geometry. Never infer deployment from source tests, synthetic render, a commit or skill-link verification.

Separate four decisions in every handoff: source/engineering qualification, active runtime support, actual authored audiovisual/editorial acceptance, and publication approval. Preserve prior reviewed hashes and HOLD history; changed clips require review. Record exact current artifacts, test results, sample scope and limitations in the relevant docs, catalog and active queue. Synthetic fixture media cannot remove a real-film editorial HOLD; use the existing ordinary Studio authored path and actual narrated export for that. Do not require fresh engine qualification for every supported content-only video. No automatic push/deployment contrary to the owner's current instructions.

For a verified state-only mechanism gap, extend the shared bounded connected mechanism contract (docs/connected-mechanism.md); use --connected in the cumulative composed-artwork gate. Verify actual motion and blocking, explicit occupancy, adjacent continuation and unchanged legacy rendering. Preserve real-film review hashes and distinguish source, rendered fixture, runtime and editorial evidence. Prefer a data-only successor for supported videos; never invent activity or per-topic renderers.

For open semantic composition changes, read the current contract and use the cumulative `--open-composition` qualifier. Preserve legacy card geometry and connected gating, explicit phase focus, actor-attached paths, output orientation and exact continuity. Do not infer editorial quality or general camera support from this bounded opt-in. Record source, native renders and actual narrated review separately.

For adaptive camera or integrated open focus changes, use the cumulative `--adaptive-composition` qualification. Preserve all earlier presentation defaults and exact phase bindings; verify fitted bounds and identity at measured phase boundaries, explicit valid actor groups, stable continuation, actor/route and code synchronization, both orientations and contrasting themes. Record actual native renders and narrated export review separately from source validation. Do not generalize the bounded treatment into unrestricted camera support without a separate reviewed need.

For editorial presentation polish use the cumulative --adaptive-composition gate plus the caption-phrasing regression. Newly prepared authored artwork-v2 diagrams may group a short sentence tail only if all measured semantic/action windows stay identical, with raw and reconciled recognition records retained. The final manifest drives both overlay and sidecars. Do not regroup historical manifests or manually edited captions on export. Guided token geometry must retain collision bounds; settled inventory emphasis represents placement, not proof of success. Keep visual direction and reading time in the authored package, not topic-specific code. Actual narrated film review and human approval remain independent.

For a new contextual artwork family, preserve historical catalog identities and rendering, verify exact original SVG bytes and semantic role eligibility independently, and run the cumulative --contextual-artwork gate (docs/contextual-artwork.md). Confirm the fresh authoring export exposes only verified eligible candidates, the same binding survives measurement and mastering, and actual render review covers visibility, state-neutral art and phone-width legibility. Source support is not native activation or editorial approval.

For foreground composition or a reproduced composition inconsistency, read docs/foreground-composition.md and the whole boundary audit in docs/visual-authoring-workflow.md. Use the cumulative --foreground-composition gate, verify both orientations, exact persisted framing, old defaults and measured timing/route safety. Preserve actual prior review hashes. Treat source/manifest, native render, actual narrated editorial and publication gates independently. Only use the new opt-in after native runtime is verified; do not retroactively alter approved revisions or treat a failed cloud browser as a passing render.

Treat repetitive shot selection as an authoring defect and automatic phase zoom as a separate renderer defect. Preserve historical manifests; use the shared action-only motion opt-in once qualified, and require explicit topic-led shot and camera rationale in new packages. Verify actual motion and stable bounds across phases, not merely static frame readability.

Guided opening holds require explicit already-existing actor identities (`initialActorIds`, when supported), independent of future token and phase timing. Reproduce opening visibility on the actual measured manifest and both orientations; cumulative foreground qualification includes the two observed hold shapes. Preserve omitted-field historical reveal. Compare planned duration against actual per-scene WAV and rendered durations before export; document relevant production pace separately from immutable voice calibration. Do not fix duration with empty padding, accelerated speech, or arbitrary caption timestamps.

## Narration quality continuity

For voice work read `docs/narration-quality.md`. The Systems of Tomorrow owner approved the Qwen Sina clone (`sina_clone_v1`, English, speed 1.0) in an actual long-form export. Verify the immutable approved channel style preference, exact explicit profile, runtime opt-in and private fingerprint; actual Shorts and final listening approval remain separate. Michael and Sarah retain their previous qualified scopes, calibration evidence and historical fingerprints. Do not repeat comparisons or silently substitute another voice absent a reproduced listening defect and an explicit owner decision. Never alter historical revisions, weaken digest checks, or create a channel-specific engine.

## Cross-session repository synchronization

Before modifying repository files, fetch origin/main and inspect
local/remote divergence and working-tree status. Preserve existing
uncommitted changes and qualification evidence. Never overwrite
another session's implementation or force-push shared main.

Record local HEAD and sync status. Only push when explicitly authorized. Avoid concurrent repository writers. If branches
diverge, reconcile both sets of changes explicitly and verify
unrelated application source and content remain intact.

Repository contracts and current source are authoritative;
conversation memory is supplementary. Record exact commits,
completed checks, pending work and deployment status at handoff.


The separate Michael and Qwen profiles are opt-in and specific to complete ordinary authored native video. Preserve the earlier comparisons and exact provider-specific adapters. Read the current narration-quality contract for native/isolated API/actual production gates. Do not turn a source candidate into a default by editing historical channel records. Legacy brand and generated documentary profiles stay unchanged.

When composed-artwork review frame extraction fails, distinguish
FFmpeg expression parsing failures from physical memory exhaustion.
Use the balanced measured-frame selector and its regression test.
Resume interrupted media qualification with FP_ARTWORK_RESUME_REVIEW
only when original renderer source and measured props are unchanged.
Preserve existing MP4s and source evidence; do not repeat completed
qualification unnecessarily. Sample extraction success is not
editorial approval.

## Protected caption multiplier equivalence

Treat equivalent written and spoken integer multipliers
such as hundredfold and 100-fold as the same protected
semantic value in the shared caption reconciliation
engine.

Preserve magnitude, units, negation, raw recognition,
audio identity and measured cue timestamps. Never
relax alignment thresholds to bypass a caption HOLD.

When media preparation stops after synthesis, inspect
the actual approved narration and recognized captions
before changing the script, voice or renderer.

Correct shared normalization defects through regression
tests and retry the existing revision using verified
audio and raw-caption checkpoints where available.

Retain the revision’s selected authored production profile.
Do not switch voices to work around caption reconciliation defects.

## Cross-cue caption reconciliation

For any authored short or long film and any channel using the existing eligible English caption review path, consult `docs/caption-alignment.md` before changing narration or retrying failed media. Exact lexical compound splits across raw measured cues use the shared bounded v5 correction, not per-film script changes. Preserve raw recognition and speech identity, cue IDs/times, protected meaning and motion anchors. Reproduce new defects from actual cues, test unrelated positive and negative examples, and retry the same approved revision with verified checkpoints after native qualification. Never bypass a genuine HOLD or claim a completed export without actual evidence.

Personalized thumbnails: follow the mandatory owner-photo thumbnail policy in `framepilot-youtube-publishing` for every new landscape or portrait video. Ask for a reference photo if unavailable; deliver the rendered image outside the seven-file production package.

## Durable session continuity
Read docs/session-continuity.md alongside the active queue before production. At every meaningful checkpoint record exact source revision, project/revision/export identity, measured evidence, approval scope, unresolved blockers and next action in the appropriate handover document. Do not rely on chat memory or assume source qualification means Mac deployment or publication. Keep private owner photo and publishing artifacts outside Git; verify accessibility independently. Recheck the four global skill links after pulling; cloud installations are separate.

## Prevent repeated authoring failures

Use the new composed-package sealed gate in the authoring skill and `scripts/validate-authored-package.mjs` for newly sealed data. Separate data defects (repair before import; preserve approved parents), measured media/caption defects (same-revision verified checkpoint recovery), and reproduced renderer defects (shared scope with regression). A warning or missing Mac evidence is not a reproduced bug; do not make a speculative engine change. Track actual failing evidence and verify the corrected boundary with negative and positive checks. Before every handoff, compare the installed personal skill with the current repo manifest; obsolete voice/profile prose never overrides the live approved export. A source-only commit is not a native deployment; no automatic push or publication.


## Qwen multi-batch recovery

For ordinary authored Qwen media, follow the current
`docs/narration-quality.md` provider-specific preflight and recovery gate.
Preserve existing resource limits, exact fingerprint and approved
revision/profile. Validate and retain only canonical lease-fenced audio
checkpoints; standalone WAVs are diagnostic evidence, not registered
provenance. Interpret resource deferral separately from active synthesis
failure; do not blindly retry, bypass safeguards, switch voices or
regenerate an approved script. Require isolated migration 029 and native
fingerprint qualification before activating the recovery candidate,
then actual complete narrated export and independent editorial review.
Do not infer Mac deployment from source tests.


## Segmented narration recovery

When an ordinary authored Qwen scene is held after independent recognition, consult docs/production-reliability.md. Preserve original registered media and prior attempt evidence; use the bounded shared segment recovery, versioned independent corroboration of exact approved text, lease-fenced assembly and measured anchor review. Resume staged speech/recognition checkpoints; do not loop synthesis, bypass protected meaning, silently rewrite text, or misrepresent source recognition fixtures as real listening evidence. Check whether the native fingerprint inputs actually changed before asking the owner to requalify or modify private settings.
