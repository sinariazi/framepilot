# FramePilot — active roadmap

> Updated: 2026-12-12 · Current milestone: FP-060 · Current priority: restore source-backed architecture artwork and qualify visible state changes.

## Product objective

FramePilot turns a topic into an engaging, accurate, channel-consistent educational video using AI direction, reusable visual components, local narration and deterministic rendering. The first users are the owner's two YouTube channels: Systems of Tomorrow (technical explainers) and The Human Paradox (psychology/everyday storytelling). Quality means the owner would actually publish the output; automation means a new topic requires no topic-specific renderer code. Keep cost, render time and operator effort compatible with regular publishing on the existing Mac.

**Decision, 2026-12-12:** Stop the Blender/Snow cinematic production track. It is not a prerequisite, dependency or planned production backend. The manually authored 3D opening proved a visual technique but its measured 239-frame Cycles render took approximately 47 minutes, which is incompatible with the intended sustained production rate. Do not finish the remaining Blender chapters, acquire rigs or optimize Cycles. The previous cinematic-first instructions and benchmarks are historical only. Restore automation and production throughput as coequal requirements with visual quality. Keep all previously qualified application features and historical projects.

## Current work — execute in order

| Order | Task                                                                 | Acceptance                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | **Storage recovery and retention — complete**                        | Host inventory, targeted cleanup, and before-and-after data verification completed on 2026-12-12. [Measured result](#progress-log).                                                                                                                                                                                                                                                                                                                                   |
| 1     | **FP-060: reusable production formats selected**                     | Both formats target the same Studio/Worker/Remotion pipeline. Systems of Tomorrow uses a mechanism walkthrough with typed diagrams, repeated actors and an illustrative comparison. The Human Paradox uses an everyday scenario with a recurring figure, existing desk and activity props, and a visible choice and consequence. The psychology format awaits its first automated reference.                                                                          |
| 2     | **FP-060: qualify the two automated references**                     | The 68.10-second circuit-breaker pilot is complete for private review and on publication HOLD. Restore the previously qualified source-backed architecture artwork in the automated path before fixing motion; use retained media for one representative scene with visible state changes. Isolate the measured choreography timeout separately. Then qualify the full technical reference and produce a 60–90-second psychology reference with the same pipeline. Review actual playback and meaningful portrait adaptation with the owner.                                 |
| 3     | **FP-041 + FP-040: publication finish**                              | Finish usable narration-first audio, optional rights-cleared music/effects and loudness, thumbnail, accurate title/description, source/attribution, captions and independently edited Shorts. Reuse existing mastering code. Owner reviews the exact complete output.                                                                                                                                                                                                 |
| 4     | **FP-060: integrate and prove repeatability**                        | Use existing durable project/queue/manifest/revision and channel profile paths; no duplicate orchestrator. Qualify two distinct topics per channel beyond the first references (three independent videos each in total), including at least one longer modular video when style is accepted. Verify identity inheritance, persistence, targeted regeneration, and no new custom code per topic. Existing FP-059 long-form assembly stays closed under recorded scope. |
| 5     | **FP-063: controlled activation; FP-043: first publishing workflow** | Only after owner quality acceptance and separate exact-release authorization, activate the necessary qualified private runtime. Deliver the first approved publication package; measure real cost, elapsed time and review workload, then scale toward two long videos and four Shorts per channel per week. No automatic external publishing without explicit approval.                                                                                              |

**Automatic private production candidate (2026-12-12):** Owner requested topic-to-video through Studio without manual creative edits, terminal intervention during production, or paid AI. Feature branch `feat/fp060-private-auto-production` implements explicit opt-in for 30–90-second English drafts, atomic local-only generation → media → render stage submission, conservative storyboard/duration stop gates, persisted progress, cancellation and original MP4/SRT/VTT download. The existing renderer, speech/caption services and measured choreography remain authoritative. No new database migration or publishing integration. Source unit tests, isolated PostgreSQL transition smoke, and one-POST live browser acceptance added. Local qualification at `15cc0fb` (evidence `tmp/fp060-auto-source-qualification-FgXfIoa6/`) passed 1917 tests across 178 files (2 skipped), including all four automatic-export tests; workspace and E2E typecheck passed. Lint stopped on two unused SQL mock parameters; remaining parallel lint processes were interrupted and PostgreSQL smoke did not run. Test-only fix `bed534c` replaces unused runtime parameters with a typed mock, retaining the SQL argument assertions. Requalification PASSED at `2c16df56ad23e075d3cde36ea2d6b0980156a511` (`tmp/fp060-auto-source-requalification-p8ePveaN/`): 1917 passed, 2 skipped across 178 files; workspace/E2E typecheck and lint, formatting and isolated PostgreSQL fixture transitions all passed, including generation-to-media, media-to-render, quality/duration stops, cancellation fence and duplicate stage rejection. No inference or render. Exact deployed images unchanged. Resource gate BLOCKED: 9735.06 MiB swap exceeds 6144 MiB limit, 35 GiB physical free and 66% memory free metric. Main remains at prior recovery baseline; qualified feature branch retained. Candidate build PASSED (`tmp/fp060-auto-docker-candidates-aM3tkQ3z/`) from exact `2c16df5`: Studio `sha256:c5fa740074ef7f06e2981bc9f9bfacd142c73ebcf00e67f940fc1a7ac814e6d1` (77/77 tests), Worker `sha256:bea2ff8c03516d67d8bd5512fcbd1b86545f910b964caeda6f46fb9b1e946a51` (71/71 tests), ARM64 non-root, production images unchanged, no inference or deployment. Resource gate passed for builds. Release-sensitive delta from deployed source includes migrations 18–23 and root package scripts; actual production migration ledger must be checked before activation. Fresh build installed newer OS/Python dependencies; prior exact-image security disposition does not transfer. Release compatibility collection PASSED (`tmp/fp060-auto-release-qualification-0ExlL6pF/`): exact candidates' runtime dependency probes passed; production migration ledger contains 1–17 with all hashes matching, 18–23 missing, none unknown or changed. Six Scout v1.28.0 scans succeeded: Studio 148→134 records (7 changed low glibc records, 21 removed/changed including 3 high), Worker 198→159 (7 changed low glibc and 1 changed medium Chromium record, 47 removed/changed including 6 critical and 17 high); no new CVE identifiers in added/changed deltas, no reported fixable critical/high in either candidate. Full residual severity review and explicit exact-image private-use disposition remain pending; no public distribution clearance. Runtime unchanged, 31 GiB disk and 5615.25 MiB swap post-scan. Rehearsal at `tmp/fp060-auto-migration-rehearsal-kXZ9sP2Y/` passed resource/identity preflight, fresh private DB dump (SHA-256 `3ce0ee7afb088b3e81a96138f5692aedb7ebdf1344b49f130abcd924c77ae296`), isolated restore and historical row fingerprints. Exact migration invocation stopped before module execution (`ERR_MODULE_NOT_FOUND: tsx` from `/app/`); no SQL migration executed. Worker package declares tsx and storage dependencies, and image working directory is `/app/apps/worker`. Resume using that directory, fresh isolated fixture and same checksum-verified dump; first prove module loading offline. Full residual scans: Studio 109 low/18 medium/7 high/0 critical; Worker 122 low/30 medium/7 high/0 critical. Both retain identical seven high findings (five Expat, one Perl, one Speex; scanner reports no fix); no explicit risk acceptance yet. Next: finish exact migration 18–23 rehearsal and historical row/ledger checks, then separately authorize controlled activation with complete backup and rollback. No AI inference or production changes. Then run one fresh technical topic followed by psychology and review original playback. No claim of professional quality, automatic factual verification, durable in-flight generation checkpoints or repeatability until measured.

**Next acceptance boundary:** use the opt-in Playwright live UI workflow on a fresh technical topic (then psychology after technical acceptance). No hand edits, special CLI render fallback, mocked responses or new deployment. Test the running image identities, retain the original exported video and stage diagnostics, inspect playback before approval. The prior representative rejection scene is a component test only. First live execution at `3b70d03` (2026-12-12, evidence `tmp/fp060-studio-live-OlIO5xj6/`) created project `854a9f57-8765-43dd-b651-81c302146c8d` and persisted draft `490857e6-a0cd-49b9-b2a8-17ac6fc6dc21`; stopped before job submission because the deployed provider option uses a generic label. Runtime images unchanged, no jobs submitted, 39.75 GiB host free at preflight. Test-only correction `35dfab3` asserts the provider value and retains exact model provenance checks. Second live run at `21a5181` (evidence `tmp/fp060-studio-live-1GNzDJs0/`) passed E2E typecheck/lint, created project `fcb9e51a-a500-4999-810c-d352679de951`, revision `54117895-1606-45f2-a863-1ad2985eeb0b`, and submitted generation job `9513435f-b2bf-4fca-947d-0a6a264c3b48` (queued then running 5%). Playwright stopped after a revision GET ECONNRESET; actual job outcome unknown, images unchanged. Test-only correction `e9ec5c2` permits two bounded retries on read-only revision GET resets, recording each reset in the outcome; local validation pending. Recovery at `tmp/fp060-live-recovery-hmHQuUgR/` verified API reachable, exact generation job still running at 5% on attempt 1 at 14:52 UTC, no persisted storyboard, zero container restarts/OOM flags, host free memory 17%, disk 36 GiB, Ollama runner `Stopping...`; cause unconfirmed. E2E typecheck/lint passed for the polling correction. Resume mode `39a0a11` accepts the failed run receipt via `FP060_LIVE_RESUME`, verifies exact existing draft and generation identity, waits without resubmitting, and continues the private UI workflow only after successful model provenance. Resume execution at `2fe7020` (evidence `tmp/fp060-studio-live-resume-5ZAEOxfr/`) passed E2E typecheck/lint, recovered the exact job without resubmission, observed attempts 2 and 3, and correctly stopped at terminal `HANDLER_FAILED` at 15:00:58 UTC (attempt 3/3, progress 5, no storyboard/provenance/media/export). No browser errors, connection resets or container restarts/OOM flags during resume; runtime images unchanged. Resume mechanics verified, full product acceptance FAILED. Root-cause evidence `tmp/fp060-generation-root-cause-9PteY1jd/` confirms all three attempts ended `generation.failed` at storyboard stage with `SCHEMA_INVALID` after two stage attempts each (234.15, 201.42, 248.05 s; 683.62 s active total). Exact invalid field/payload not retained by deployed logs. No active jobs, no runtime image changes; swap 10839 MiB used, 38 GiB free disk. Native Ollama logs restart after the job and do not establish original runner failure. Isolated deployed generator at `tmp/fp060-schema-diagnostic-eWQ86O7Z/` accepted six-segment Gemma script in 35.75 s, then rejected both storyboard outputs (70.63 and 78.99 s, normal HTTP 200 stop) at scene 2: first a group parentId references a server node and the group has no members; second an empty group remains, with another empty group in scene 4. Original revision and images unchanged; post-test swap 13460.12 MiB and free disk 34 GiB. Source correction `a7efc10`/`4c60e0d`/`310f367` scopes explicit membership rules and group-specific repair to the short-draft prompt `short-draft-1.13.2`, leaving documentary/scene-proposal prompt contracts and validators unchanged. Regression cases `f838039` cover both invalid structures, bounded repair and valid grouped output; Worker logging `4b51946` preserves per-stage rejection details. Local source qualification at `5db050d` (`tmp/fp060-hierarchy-qualification-T5UbXeUT/`) PASSED: 85/85 generation/documentary tests, workspace and E2E typecheck/lint, exact Gemma digest, frozen script, two storyboard calls (86.971 and 80.680 s; 167.854 s total), first rejected with the same invalid group parent and empty group, second valid with two ungrouped semantic diagrams. Raw accepted model visual properties match all six saved scene properties exactly; narration/IDs unchanged, estimated duration 60 s; storyboard SHA-256 `c0f01ab4b66b4a1ac51515ad8bc3373e70282198c2f7079a6bb0908d31470e63`. Production revision and images unchanged. Source repair qualified on this topic, not first-pass reliability or audiovisual quality. Post-test swap 13008.50 MiB, disk 32 GiB; do not bypass Docker build resource gate. Short-draft terminal structural-error queue guard `0ebac7e`/`7e9843e` and regression cases `ecc388d` pending local tests: no full queue retry after exhausted SCHEMA_INVALID/INVALID_JSON, normal retry/cancellation behavior otherwise; documentary and hosted paths excluded. Durable scene/script checkpoint redesign remains pending. Release readiness run at `66d6c26` (`tmp/fp060-release-readiness-KZzGOxWR/`) verified original storyboard and runtime images, 92/92 focused tests including all seven new short-draft failure tests. Full Vitest suite: 1911 passed, 1 failed, 2 skipped across 177 files. Failure is Studio animation editor's standalone probe test: shared animation binding requires sender's explicit trial state, while editor permits temporarily invalid draft edits. Corrected regression `472e60b` separately tests rejection without trial and acceptance with an explicitly authored trial state; UI guidance `e2d2088` explains the prerequisite without inventing state or relaxing validation. Run stopped before static checks, formatting commit, and fresh resource measurement. Next gate: format affected files, full offline regression, typecheck/lint and build readiness; separately qualify candidate images and authorize exact activation before a fresh live UI run. No schema loosening, manual creative repair, hosted inference or deployment. Preserve all original receipts and drafts. No automatic job resubmission, deployment, fallback render or publication. Preserve both failed-run evidence directories and drafts.

## Storage and architecture rules

- No further Blender work, new rendering frameworks, video-generation APIs, model downloads, massive asset imports, speculative feature development or repeated long benchmark runs without a new owner decision.
- Prefer the current supported Remotion path; existing maintained HyperFrames/GSAP/D2 and Manim graph tools are optional technical components, not three mandatory production engines. Select one supported treatment for each scene. Do not rewrite the existing app or integrate every experimental backend.
- Retain the reusable categorized visual registry: technology, psychology/concepts, everyday objects, characters and environments. Curate useful original/licensed artwork by actual production need, not a fixed asset-count target. Stable IDs/versions, semantics, supported motion and channel-specific style/character identity remain required. Do not download large packs just to increase counts.
- Use current measured narration, source verification, deterministic rendering, immutable revisions and bounded typed AI output. No arbitrary generated executable code. Correct the creative limitation, not the test count.
- Keep one heavy local workload at a time. Estimate scratch/render needs before starting. Provisional floor: 20 GiB physical host free after estimated peak temporary output; aim to recover 35–40 GiB or more where safe. If below the floor, work on source or storage recovery, not rendering/building. The floor is a conservative proposed operating guardrail, not a claim about actual current free space.
- Keep only necessary working media, one accepted reference set per channel, compact failure evidence, required original inputs, and exact artifacts needed for live projects/rollback. Do not duplicate entire frames, model weights, media or Docker images for each iteration. Record explicit retention decisions and sizes in the working log. Use [storage cleanup](docs/storage-cleanup.md); never perform blind garbage collection.

## Definition of done

The first automated reference must have a clear hook, coherent narration, correct sourced claims, readable intentional compositions and relevant meaningful motion, recognizable channel style, accurate captions and intelligible sound. Avoid repetitive title-plus-icon cards, static filler, unnecessary custom animation engineering and mislabeled mechanisms. Both niches must be reproducible with interchangeable reusable assets. Preserve exact rights/provenance and full owner visual/audio review. Technical PASS or an authored demo is not editorial PASS.

Record each reference's exact output path, whether generated automatically, model and cost, manual intervention, generation/render wall time, peak scratch use, final size, unresolved defects and owner PASS/HOLD. As provisional planning targets, aim for a 60–90 s reference render/assembly within 10 minutes and a 15-minute full render/assembly within two hours on existing hardware; measure rather than promise, and adjust after actual quality/throughput evidence. Do not chase render speed by degrading visual quality. If a target is missed, choose the simpler supported treatment or reduce expensive sections, not a new engine. Measure full generation time and human review separately.

## Working agreement

Read this file and AGENTS.md first. It is the only active execution queue. Prior historical documents explain what was tried; they do not instruct agents to resume abandoned tasks. Start with the first incomplete row. Use the existing local terminal to run the smallest applicable verification and actual short export at a useful feature boundary. Reuse previously accepted evidence; do not repeat unrelated suites, paid attempts or full renders solely for record keeping. Keep concise progress here (result, evidence link/path, next action, blocker); put detailed logs in retained local evidence, not this tracker. Commit tested changes, never claim an unexecuted check passed. Preserve live data, credentials, rights, backup/rollback and explicit authorization boundaries.

## Baseline (do not repeat)

- Qualified local Studio/Worker/Remotion, durable PostgreSQL/revisions, measured Kokoro narration, Whisper captions, MP4/SRT/VTT, modular 16m17s export. These are technically functional, not publication approval.
- Maintained source-backed technical core; Kubernetes 165.167s and AWS 89.1s private outputs; native 306-frame graph motion qualified. Creative quality remains limited. Existing renderer tools are sufficient for the next production experiment.
- Authored 70-second psychology reference with eight scenes and measured/mastered narration qualified for private comparison, not autonomous production. Blender 7.9667-second opening and revised chapter source are preserved in [December 12 frozen tracker](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/todo.md), not active work.
- Recorded regression baseline: 1,884 TypeScript tests passed/2 skipped (176 files), existing build and sampled visual regression; 140 Python checks in latest authored pilot; existing browser/DB qualification in frozen tracker. These are historical scoped results, not fresh checks at this commit.
- Publication quality remains on HOLD. The first automated technical reference is available for private review. Studio and Worker use their existing deployed images with the corrected local model configuration.
- AI: `gemma4:12b` remains the sole approved new local inference model. Optional hosted roster `openai/gpt-oss-120b`, `openai/gpt-5-mini`, `openai/gpt-5.2` requires fresh explicit consent, verified rates, cumulative budget and resolution of applicable outstanding reservations. No silent paid fallback.

## Deferred / blocked

- FP-042 advanced timeline, FP-062 expanded provider management, FP-064 special recovery optimization and FP-039 multilingual production: deferred unless an actual first-publication blocker requires a narrow change.
- FP-063 controlled activation: separate exact-release, idle maintenance, security, coordinated backup and rollback, isolated qualification and owner authorization.
- FP-055 public packaged software distribution: separate licensing, third-party terms, notices and security review. Do not confuse permission to distribute FramePilot itself with content rights for a video.
- Blender/Snow/Cycles, additional animation engines and paid video generation: removed from active scope; historical references only. No new agent should restart the cinematic film.
- No unauthorized publication, paid inference, destructive database/media operation or deployment.

## Implemented

The following stable task IDs are closed under their original recorded scope, not necessarily every future enhancement. Full completion records and criteria are preserved in the [frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md#implemented).

- [x] FP-061 — Selectable AI providers, model capabilities and reliable generation
- [x] FP-059 — Improve long-form documentary generation
- [x] FP-058 — Implement narration-synchronized choreography
- [x] FP-057 — Implement object-level animations
- [x] FP-056 — Extend the visual object library
- [x] FP-038 — Themes and reusable brand presets
- [x] FP-037 — Character animation and scene library expansion
- [x] FP-036 — Optional ComfyUI illustration provider
- [x] FP-052 — Strengthen factual and editorial review
- [x] FP-051 — Benchmark narration correction models and improve failure guidance
- [x] FP-035 — Setup, CI and release documentation
- [x] FP-054 — Clarify container storage and memory diagnostics
- [x] FP-053 — Residual dependency security and release risk disposition
- [x] FP-034 — Licensing, accessibility and editorial review
- [x] FP-033 — Performance and hardware benchmarking
- [x] FP-032 — Security and privacy review
- [x] FP-031 — Expand automated test coverage
- [x] FP-030 — Validate MVP end to end
- [x] FP-049 — Measured-duration-assisted narration correction
- [x] FP-050 — Consolidate the Creator Studio workspace
- [x] FP-048 — Improve semantic visual planning and chart provenance
- [x] FP-029 — Build export and render history UI
- [x] FP-047 — Tighten narration duration targeting
- [x] FP-027 — Embed Remotion Player and timeline preview
- [x] FP-028 — Support landscape and portrait layouts
- [x] FP-046 — Containerize studio and render worker
- [x] FP-026 — Build media preparation and caption editing UI
- [x] FP-000 — Establish repository and architecture documentation
- [x] FP-044 — Add initial Docker Compose infrastructure configuration
- [x] FP-045 — Verify local PostgreSQL in Docker Compose
- [x] FP-001 — Initialize the workspace
- [x] FP-002 — Local configuration and runtime diagnostics
- [x] FP-003 — Define storyboard and domain contracts
- [x] FP-004 — Implement the Ollama provider
- [x] FP-005 — Generate scripts and storyboards
- [x] FP-006 — Initialize Remotion compositions
- [x] FP-007 — Build the initial animation registry
- [x] FP-008 — Compile a silent timeline
- [x] FP-009 — Build the first end-to-end CLI
- [x] FP-010 — Define media provider interfaces and asset storage
- [x] FP-011 — Integrate local text-to-speech
- [x] FP-012 — Implement FFmpeg / ffprobe media utilities
- [x] FP-013 — Add caption timing and alignment
- [x] FP-014 — Compile the audio-first timeline
- [x] FP-015 — Render a narrated video
- [x] FP-016 — Implement PostgreSQL persistence
- [x] FP-017 — Implement project revision lifecycle
- [x] FP-018 — Build durable job queue and worker
- [x] FP-019 — Implement workflow orchestration
- [x] FP-020 — Add artifact caching and invalidation
- [x] FP-021 — Harden rendering jobs and cancellation
- [x] FP-022 — Implement the local application API
- [x] FP-023 — Build the Next.js studio shell
- [x] FP-024 — Build the creative brief and generation UI
- [x] FP-025 — Build the storyboard editor

## Progress log

Storage recovery was accepted and completed on 2026-12-12 at `70b65be`. Host free space increased from 14.73 GiB to 40.40 GiB (+25.66 GiB). The original cleanup inventory, exact removals and verification are in `tmp/storage-cleanup-2026-12-12/`, including `host-space.txt`, `filesystem-removal.tsv`, `docker-removal.txt` and `docker-cache-removal.txt`. The cleanup verification passed 34 targeted tests, workspace typecheck and lint. At the handover check, `df -kP .` reported **38.91 GiB** available (40,803,728 KiB) on APFS Data. Recheck the 20 GiB floor after projected scratch use before any heavy job.

### Current runtime

The owner-approved change replaced `OLLAMA_MODEL=qwen3:4b` with `OLLAMA_MODEL=gemma4:12b` in the ignored local `.env`. Studio and Worker were recreated from the same existing images. Both use native Ollama at `http://host.docker.internal:11434` with Gemma digest `c7597fc90b86aff6965317f37dd5465402284e26382d9b4bf2dfe3ef1491f4b6`. Studio is at `http://127.0.0.1:3000`. Nine health checks pass, including the model check, and the container storage-scope warning remains. Worker reported ready. PostgreSQL, protected backups, rollback images, 24 table fingerprints, 1,183 media files and a historical export matched before the pilot was created.

| Service    | Running container                                                     | Image identity                                                            |
| ---------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Studio     | `framepilot-studio-1` (`cd43d0a5063d`)                                | `sha256:3766041390c035ac980f384237526f2c9acfec7030df7697c80188542748a147` |
| Worker     | `framepilot-worker-1` (`26ace59cd4d3`)                                | `sha256:93e883a76995c2f60989f347d01474ae6415e78c51b45a049bb93f3a1aa2314e` |
| PostgreSQL | `framepilot-db-1` (`20b03fc9fc39`), volume `framepilot_postgres_data` | `sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a` |

The app services use the Compose project `framepilot` and the pinned base from `362d52c28aa2:compose.yaml`, stored locally at `tmp/fp060-circuit-breaker-mO7jVvjY/deployed-compose.base.yaml`. The ordered overlays are `compose.fp059-pacing.yaml`, `compose.fp059-hosted.yaml` and `compose.fp059-micro.yaml`. Keep the pinned file and overlay order for runtime parity. The current source Compose base resolves different defaults. Immediate rollback image tags are `framepilot-studio:fp059-micro-rollback-91bdf5c7dd64` and `framepilot-worker:fp059-micro-rollback-c3b2d99f570d`. The existing hosted flags provide capability only. The pilot used local Ollama.

Read-only checks from the repository root:

```bash
curl -fsS http://127.0.0.1:3000/api/health
ollama list
df -kP .
docker inspect --format '{{.Name}} {{.Image}}' framepilot-studio-1 framepilot-worker-1 framepilot-db-1
framepilot_compose=(
  docker compose --project-directory "$PWD" -p framepilot --profile app --profile worker
  -f tmp/fp060-circuit-breaker-mO7jVvjY/deployed-compose.base.yaml
  -f compose.fp059-pacing.yaml
  -f compose.fp059-hosted.yaml
  -f compose.fp059-micro.yaml
)
"${framepilot_compose[@]}" config --hash studio
"${framepilot_compose[@]}" config --hash worker
"${framepilot_compose[@]}" config --hash db
```

The completed cutover used that Compose invocation with `up -d --no-deps --no-build --pull never --wait --wait-timeout 90 studio worker` in place of the `config --hash` commands. Any future production change requires its own approval. The local `approved-cutover.json`, `before-cutover.json`, `after-cutover.json` and `model-cutover.py` retain commands, full fingerprints and post-change checks. Keep `.env` and raw Compose configuration output private.

### Circuit-breaker pilot

- The deployed `generate-storyboard` job `6bbbe78f-0a9e-4922-8b41-e2cbc2fdcdf5` completed on attempt one in 127.197 s. Provenance is `gemma4:12b` with prompt `1.13.1`. The seven-scene, 135-word storyboard belongs to project `cb78900c-0ad9-48fb-8717-34a366e2c335` and private-render-approved revision `2733d3aa-288a-4e51-a5ce-afb3ab8b24b0`. The brief constrained diagrams to an ungrouped gateway and service after an isolated validation failure.
- The first Kokoro read at 0.90× missed the duration floor. The same storyboard at `af_sarah` 0.79× yielded seven verified WAV/caption checkpoints and 18 Whisper cues. In media job `a649bbd0-ff81-4a4a-a51e-232e9c79c8c7`, one choreography call returned in about 70 s and the next timed out at the deployed 120 s limit. The automatic job retry was cancelled after verified media checkpoints were available. The application has no frozen manifest or registered export for this pilot.
- The existing local CLI compiled the exact Worker checkpoints into a measured timeline and rendered the Gemma storyboard with native diagram animations. The fallback lacks caption-level AI choreography. It produced 2,043 H.264 frames at 1920×1080/30 fps in 111.363 s. The measured duration is 68.10 s. The 5 GiB scratch budget left 32.28 GiB at preflight, and the sampled minimum during render was 37.06 GiB. Disposable staging was removed.
- The final audio-only master is `tmp/fp060-circuit-breaker-mO7jVvjY/master/circuit-breaker-recovery.mp4` (2,836,104 bytes, SHA-256 `d89fc32b6ea598b8dde3e42911f204d9fca62c751eabc3765bfe787085749533`). It has matched 68.10 s picture and 48 kHz mono AAC, −14.95 LUFS and −1.85 dBTP. The encoded picture and both caption sidecars match the local export.
- **Publication HOLD.** At 18.80–30.50 s the link disappears without a visible local rejection. At 30.50–39.77 s the half-open trial looks like ordinary forwarding. At 39.77–49.63 s the route looks active during both success and failure. The closing comparison uses a cycle that reads like retries. [Technical source](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker)

Evidence paths below are relative to `tmp/fp060-circuit-breaker-mO7jVvjY/`. The directory is local, ignored and required for a handover on this Mac.

| Evidence                                | Local files                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pilot input, source and Gemma result    | `brief.json`, `theme.json`, `source.md`, `generated-revision.json`, `generate-storyboard-terminal.json`, `private-render-approval.json`                                |
| Cue timeout and speech/caption readback | `cue-planning-retry-events.json`, `cue-planning-worker-log.txt`, `prepare-media-terminal.json`, `checkpoint-audio-files.json`, `local-measured-timeline.json`          |
| Reproducible local export trace         | `render-from-measured-checkpoints.py`, `local-render.log`, `local-render-storage.json`, `export/manifest.json`, `export/verification.json`, `export-fingerprints.json` |
| Master, captions and actual review      | `master/circuit-breaker-recovery.mp4`, `master/captions.srt`, `master/captions.vtt`, `master/master-report.json`, `visual-review.md` and `review-contact-sheet.jpg`    |

The recorded CLI commands were `pnpm --filter @framepilot/cli timeline:audio fp060-review-mO7jVvjY` and `pnpm --filter @framepilot/cli render:audio fp060-review-mO7jVvjY 9ba68ff282a657e64aea945cba64c173375594ba23984bd49b9d6629f9aee197 --burned-in --approve`. The recording script supplies the temporary `FRAMEPILOT_DATA_DIR` and installed `REMOTION_BROWSER_EXECUTABLE`. The temporary run directory and staged WAV copies have been cleaned up. The original registered checkpoints and exact export evidence remain available.

### Next development step

**Owner visual review (2026-12-12): REJECT the legacy icon-card look.** Uploaded master matches the recorded SHA-256; sampled frames show a text-only hook, small generic API/server glyphs, repeated card pairs, extensive unused space, disappearing links instead of local rejection, indistinguishable trial/outcome visuals and a misleading retry-like comparison. The fallback route is not an acceptable architecture-artwork baseline. Storage cleanup and retiring Blender did not retire the qualified artwork or technical core.

**Local result (2026-12-12):** 30 pinned bundled sources and all 4,489 official catalog files survived cleanup; previous comparison receipt verified. No operator-approved IDs recovered. Source tests 92/92, six workspace typechecks and lints passed at `e23fb09`. Rejection scene review `tmp/fp060-artwork-review-uevDpfg8/scene.mp4` (SHA-256 `73e2006ca69c451eb745b645befa7b1aa252e4b3c67469dcc80b318cbde542ff`): 351 frames, 11.70 s, original audio/captions retained, compact Gemma choreography 9.306 s in one attempt, Remotion render 27.492 s. **Owner REJECTED artwork and visual quality.** The version-1 binding chose the internal hardware-router illustration and Tabler outline server, not the existing official architecture artwork treatment. Do not treat this binding as the channel standard or use it for the full reference. Keep the reusable caption-bound states, local rejection and probes and the measured compact planner; no new inference needed for this scene. Prior technical qualification used actual AWS and Kubernetes artwork through `framepilot_video/artwork.py` and `official_index.py`; that stage is still disconnected from Remotion.

**Source integration verified:** `d46ebd4` passed 109 focused tests and six workspace typechecks/lints. Private review `tmp/fp060-artwork-review-XoIlLAMC/scene.mp4` (SHA-256 `5c9879c258c11c9124f872942651565f13ccc848839aa1139d5a1e8e7e47fe3c`): 351 frames, 11.70 s, 27.353 s render; exact generic application/server SVGs and unchanged audio/cues, no new model/speech calls, 28.79 GiB remaining. Version 2 restores retained AWS general resource symbols without misleading product branding. Named AWS/Kubernetes concepts are wired but not visually qualified here. All rights remain HOLD. Standard/brand/episode receipts are wired; Studio preview and runtime catalog availability still require qualification.

**Visual HOLD (assistant review):** 347/350 adjacent frame differences below 0.1 grayscale levels at 480x270; static initial state and tiny rejection marker. Updated the existing diagram renderer for larger panels, caption-bound state reveal, and a visible local request approach/return at the blocked boundary, retaining exact artwork, semantic graph and cue timing. No new renderer or manually scripted topic. Next: rerender this same scene with existing cues and verify visual progress, then qualify full technical reference only after acceptance. New changes not locally tested.

**Remaining:** qualify actual source-backed visual treatment and visible state transitions, trial and mutually exclusive outcomes; complete technical reference only after representative acceptance, then automated psychology. No new renderer or production deployment.

## Historical records

All earlier evidence, requirements, model outcomes, render measurements, original scripts and superseded plans remain in [December 12 frozen tracker](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/todo.md), the [pre-consolidation tracker](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md) and the [original frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md). Do not execute historical commands merely because they appear in these records.
