# FramePilot — active roadmap

> Updated: 2026-12-12 · Current milestone: FP-060 · Current priority: qualify visible state changes in the first automated technical reference.

## Product objective

FramePilot turns a topic into an engaging, accurate, channel-consistent educational video using AI direction, reusable visual components, local narration and deterministic rendering. The first users are the owner's two YouTube channels: Systems of Tomorrow (technical explainers) and The Human Paradox (psychology/everyday storytelling). Quality means the owner would actually publish the output; automation means a new topic requires no topic-specific renderer code. Keep cost, render time and operator effort compatible with regular publishing on the existing Mac.

**Decision, 2026-12-12:** Stop the Blender/Snow cinematic production track. It is not a prerequisite, dependency or planned production backend. The manually authored 3D opening proved a visual technique but its measured 239-frame Cycles render took approximately 47 minutes, which is incompatible with the intended sustained production rate. Do not finish the remaining Blender chapters, acquire rigs or optimize Cycles. The previous cinematic-first instructions and benchmarks are historical only. Restore automation and production throughput as coequal requirements with visual quality. Keep all previously qualified application features and historical projects.

## Current work — execute in order

| Order | Task                                                                 | Acceptance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | **Storage recovery and retention — complete**                        | Host inventory, targeted cleanup, and before-and-after data verification completed on 2026-12-12. [Measured result](#progress-log).                                                                                                                                                                                                                                                                                                                                                                           |
| 1     | **FP-060: reusable production formats selected**                     | Both channels use the deployed Studio/Worker/Remotion pipeline with measured Kokoro narration and captions. Systems of Tomorrow uses a mechanism walkthrough with typed diagrams, repeated actors and an illustrative comparison. The Human Paradox uses an everyday scenario with a recurring figure, existing desk and activity props, and a visible choice and consequence. Each format still needs a publication-quality reference.                                                                       |
| 2     | **FP-060: two automatically generated references**                   | Produce one 60–90 s narrated landscape video on a fresh technical topic and one on a fresh psychology topic. Generate actual structured visual direction with the selected qualified model; use reusable categorized artwork, shot/layout/action contracts and exact measured narration. No manually authored topic-specific animation code or hidden fallback. Review actual videos and a meaningful portrait adaptation. Reuse existing tests and audio when compatible; fix only demonstrated shared gaps. |
| 3     | **FP-041 + FP-040: publication finish**                              | Finish usable narration-first audio, optional rights-cleared music/effects and loudness, thumbnail, accurate title/description, source/attribution, captions and independently edited Shorts. Reuse existing mastering code. Owner reviews the exact complete output.                                                                                                                                                                                                                                         |
| 4     | **FP-060: integrate and prove repeatability**                        | Use existing durable project/queue/manifest/revision and channel profile paths; no duplicate orchestrator. Qualify two distinct topics per channel beyond the first references (three independent videos each in total), including at least one longer modular video when style is accepted. Verify identity inheritance, persistence, targeted regeneration, and no new custom code per topic. Existing FP-059 long-form assembly stays closed under recorded scope.                                         |
| 5     | **FP-063: controlled activation; FP-043: first publishing workflow** | Only after owner quality acceptance and separate exact-release authorization, activate the necessary qualified private runtime. Deliver the first approved publication package; measure real cost, elapsed time and review workload, then scale toward two long videos and four Shorts per channel per week. No automatic external publishing without explicit approval.                                                                                                                                      |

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

- 2026-12-12: Host free space increased from 14.73 GiB to 40.40 GiB (+25.66 GiB, APFS Data `df -kP`). Docker's backing file fell from 58.90 GiB to 37.95 GiB allocated after removal of nine retired images and 29 private benchmark cache records. Removed 4.04 GiB of allocated files across 35 exact paths, including Blender frame sequences, redundant benchmark files, isolated environments and regenerable caches. Ejected the unused Blender installer disk image.
- Verified matching fingerprints for 24 database tables and 1,183 files under the live media root. Also verified the live container and rollback image identities, Gemma and speech model inventories, and the detached worktree's local changes. Three retained backup manifests passed all 27 checksums. The historical export passed eight full-file and eight byte-range readbacks. The retained Blender opening matched its recorded SHA-256. All 34 targeted unit tests, workspace typecheck and lint passed. Exact targets and snapshots are in local `tmp/storage-cleanup-2026-12-12/`.
- The host met the 35–40 GiB recovery target. Docker remains the largest retained allocation, including documented rollback images. Retained backups, Gemma, pinned optional environments, source assets and shared caches remain outside cleanup. Recheck the 20 GiB floor after projected scratch use before rendering. Storage cleanup is complete.
- 2026-12-12: GitHub `main` contains cleanup commit `70b65be`. The nested worktree's four edits retain their original fingerprint. The owner-approved model-only change set `OLLAMA_MODEL=gemma4:12b` and recreated Studio and Worker with the exact deployed images and pinned Compose configuration. The database, media, rollback images, backups, and historical export matched before and after. Studio's model check passed and Worker reported ready. Local cutover and pilot evidence is in `tmp/fp060-circuit-breaker-mO7jVvjY/`.
- The deployed Gemma job generated the seven-scene circuit-breaker storyboard in 127 seconds on its first job attempt after the input brief was constrained to ungrouped diagrams. The first narration pace came in short. Kokoro at 0.79× and Whisper then produced seven verified measured checkpoints. The deployed caption-level choreography pass timed out at 120 seconds. The existing local Remotion CLI reused the exact generated storyboard and measured checkpoints with renderer-native flow motion. It exported 2,043 frames at 1080p30 in 111 seconds. A 5 GiB scratch budget left more than 32 GiB before rendering. Verified disposable staging was removed.
- Private technical reference: `tmp/fp060-circuit-breaker-mO7jVvjY/master/circuit-breaker-recovery.mp4`, 68.10 seconds. Audio-only finishing measured −14.95 LUFS and −1.85 dBTP. The encoded picture and caption files are unchanged from the local export. Publication HOLD: the open gateway needs a visible local rejection, half-open needs a distinct single probe, and success and failure need distinct outcomes. The closing comparison also depicts the breaker as a retry-like loop. Next, fix these behaviors through shared semantic direction and resolve the measured choreography timeout in isolation before any further production change. The psychology reference remains pending.

## Historical records

All earlier evidence, requirements, model outcomes, render measurements, original scripts and superseded plans remain in [December 12 frozen tracker](https://github.com/sinariazi/framepilot/blob/0a99e29a1a5ca57c6c8e0271a1c6b6b7e62a8a21/todo.md), the [pre-consolidation tracker](https://github.com/sinariazi/framepilot/blob/3957ce207eaced55af64cec8d6b42cb0e2021dd8/todo.md) and the [original frozen tracker](https://github.com/sinariazi/framepilot/blob/45c30f77cfcf7e0a76e5d44a1d5eceed1b793029/todo.md). Do not execute historical commands merely because they appear in these records.
