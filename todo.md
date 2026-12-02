# FramePilot — Implementation Tracker

> **Status:** M4 MVP verified; M5 release readiness next — see Current focus
> **Architecture:** [README.md](README.md)
> **Purpose:** Single source of truth for implementation progress, task dependencies, acceptance criteria and verified completed work.

## Working agreement

Every human or AI coding contributor should read this file and the architecture in README.md before starting implementation.

1. Inspect the actual repository and current branch. Do not assume a feature exists because it appears in documentation.
2. Select the first unblocked task in the TODO section, unless the maintainer explicitly changes priorities. Respect task dependencies.
3. Move the selected task to **In progress**, preserving its ID, scope and acceptance criteria. Keep work small and reviewable.
4. Implement the task, add or update tests and documentation, and run the relevant checks. Record actual commands and outcomes.
5. Only when its acceptance criteria pass, remove the entire task from In progress (or TODO) and move it to **Implemented**, retaining its original ID, scope and criteria. Mark it checked and append completion date, evidence and relevant file paths or commit/PR references.
6. Update this tracker in the same change/PR as the implementation. If referencing the current commit is not possible before committing, use the PR or changed paths and recorded checks instead.
7. If verification is blocked or incomplete, move the task to **Blocked** or leave it In progress with a clear reason and next action. Do not mark untested code, mocked-only integrations, or planned work as implemented.
8. Keep task IDs stable and unique; no task may exist in multiple status sections. Add newly discovered work as a new task with dependencies and acceptance criteria.
9. Before concluding each development session, reconcile this file with the actual implementation and checks. If a completed feature regresses, reopen the task or create a regression task linked to its original ID.

### Definition of done

A task is implemented only when:

- Its stated acceptance criteria are satisfied and its relevant behavior is verified.
- Relevant tests pass, or a manual verification procedure is documented and successfully performed when automation is not yet practical.
- Applicable type checking, linting and build checks pass.
- New configuration and setup instructions are documented; no secrets, private media or generated runtime data are committed.
- Errors and relevant edge cases are handled; security and licensing constraints are respected.
- The task is physically moved to the Implemented section with evidence.

For documentation-only tasks, the verification is review of the committed document, not application tests. For tasks involving a real local model, TTS engine or renderer, a passing mock is not a substitute for the required real integration test.

## Current focus

- **Milestone:** M5 — Quality, security and release readiness (M4 gate passed)
- **Next task:** FP-053 — Residual dependency security and release risk disposition. FP-031 through FP-034 review acceptance complete; 530/530 Vitest, 33/33 Playwright and eleven maintainer-reported manual accessibility checks. Real native/container workflows, prepared long-form benchmarks and deployed persistence verified. Public packaged distribution planned; FP-055 is a mandatory additional compliance gate before FP-035. Container diagnostics tracked in FP-054; FP-049 remains best-effort measured correction.
- **Application state:** Local PostgreSQL, workspace and runtime diagnostics verified (FP-045, FP-001, FP-002). Domain contracts verified (FP-003). Ollama provider verified with real model (FP-004). Creative draft pipeline verified (FP-005). Remotion foundation verified (FP-006). Animation registry verified (FP-007). Silent timeline verified (FP-008). Real reviewed AI-to-MP4 CLI export verified (FP-009); M1 technical gate passed. Media provider contracts and asset storage verified (FP-010). Local Kokoro speech synthesis and selective regeneration verified (FP-011). FFmpeg media utilities verified (FP-012). Local caption generation, editing and export verified (FP-013). Audio-first timeline compiler verified (FP-014). Narrated rendering verified with real 61.6 s local video and playback (FP-015); M2 gate passed. PostgreSQL persistence verified including database restart (FP-016). Revision lifecycle verified with immutable snapshots (FP-017). Durable queue verified including killed-worker recovery (FP-018). Real workflow orchestration and isolated render retry verified (FP-019). Artifact caching and recovery verified with real edited export (FP-020). Real rendering cancellation, worker crash recovery, model release and verified publication passed; application migrations 006–007 applied (FP-021). Full local HTTP lifecycle, real media and export retrieval, restart persistence and manual playback verified (FP-022); M3 gate passed. Creator Studio shell, project creation, navigation, diagnostics, Tailwind and responsive browser acceptance verified (FP-023). Real Studio generation, persistence, active cancellation and retry verified (FP-024). Storyboard editing, real selective AI replacement, explicit approval and isolated revision forking verified (FP-025). Migration 008 applied. FP-026 through FP-029 and FP-046 through FP-050 verified; FP-030 formal M4 acceptance passed, including fresh real production in both orientations, manual edits and AI scene proposals, unrelated asset reuse across revisions, historical recovery, native playback and independent HTTP artifact verification.
- **Scope:** Single-user, local-first desktop/browser workflow; no mandatory cloud AI provider.

## Milestones

| Milestone | Goal | Exit gate |
| --- | --- | --- |
| M1 | Foundation and silent proof of concept | Valid storyboard generated via real Ollama and rendered to playable MP4 |
| M2 | Local narration and media | Narrated video with measured timing, captions and verified assets |
| M3 | Persistence and reliable orchestration | Durable local projects, revisions, jobs and recoverable exports |
| M4 | Creator studio and MVP — passed 2026-12-01 | Topic-to-video workflow, preview, editing, approval and 1080p export |
| M5 | Quality and release readiness | Repeatable clean setup, integration tests, security and performance checks |
| M6 | Advanced production | Optional enhancements, prioritized by real creator needs |

---

## TODO

All tasks below are planned. Dependencies reference stable task IDs. Milestones define implementation order; independent tasks may run in parallel only when appropriate.

### M1 — Foundation and proof of concept











### M2 — Local narration and media







### M3 — Persistence and reliable orchestration








### M4 — Creator studio and MVP




### M5 — Quality, security and release readiness

#### [ ] FP-054 — Clarify container storage and memory diagnostics
- Depends on: FP-033.
- Docker Desktop reported 10555.8 GiB filesystem free in deployed Studio while host observations during the same benchmark session were tens of GiB. VM/filesystem readings are not verified host capacity; label scope and limitations, prevent misleading ready/low-space claims, and provide actionable host disk guidance without exposing credentials or adding privileged host mounts.
- Acceptance: tests for native and container diagnostic semantics, bounded safe probes, documented host-side checks and real deployed regression; no unsupported claim of exact physical host capacity.

#### [ ] FP-055 — Public packaged-distribution compliance
- Depends on: FP-034, FP-053.
- Maintainer decision 2026-12-02: plan public packaged distribution (prebuilt installers and Docker images), not merely local user-built installation. Keep the application local-first, single-user; packaged distribution is not authorization for public hosted access or untrusted media.
- Define intended release artifacts/platforms and commercial/distribution model before choosing packaging. Resolve whether Remotion permits the exact packaged/redistributed use; obtain vendor clarification or appropriate written license where required, or evaluate a compliant alternative and verify rendering regressions. Do not equate individual commercial video creation eligibility with redistribution permission.
- Inventory actual shipped files per platform/image, including native libraries, dependencies, fonts, media codecs and model/voice data. Produce artifact-specific SBOMs and complete license/attribution notices; document copyleft analysis and any applicable corresponding-source, modification and delivery obligations, codec/patent restrictions, converted Kokoro model/voice rights and eSpeak loader provenance. Decide which models and third-party components are downloaded by users versus shipped; verify rights for each method. Retain maintainer-confirmed icon/fixture rights evidence and obtain appropriate expert/vendor review where unresolved.
- Coordinate signed or otherwise verifiable release artifacts, build provenance and supply-chain review with FP-053 and FP-035; no claim of clearance based solely on metadata or scanner output.
- Acceptance: artifact-specific distribution permissions and applicable obligations are documented and fulfilled, evidence reviewed by the maintainer with qualified advice where necessary, and any unresolved blocking restriction prevents distribution. If an artifact cannot be cleared, exclude it or replace the component and reverify; no public installer/image publication or release qualification until the gate passes. No legal certification or unrestricted output-rights claim.

#### [ ] FP-035 — Setup, CI and release documentation
- Depends on: FP-031, FP-032, FP-033, FP-034, FP-053, FP-054, FP-055.
- Add reproducible installation instructions, model setup, diagnostics, example project, troubleshooting, architecture updates and CI for lint/typecheck/tests/build.
- Document backup/restore of database and media volumes, Compose startup/shutdown, upgrade/migration behavior and supported environments based on actual tests.
- Acceptance: fresh-clone setup succeeds on a documented environment; CI is green; release notes reflect actual implemented capabilities.
- **M5 gate:** Verified, documented MVP release candidate. Tag/release only after actual verification and maintainer approval.

#### [ ] FP-051 — Benchmark narration correction models and improve failure guidance
- Depends on: FP-030, FP-049.
- Compare local model candidates on representative shortening/expansion fixtures with factual and semantic review, directional compliance, preferred-target hit rate, actual measured duration, latency and memory. Evaluate per-operation model configuration only if evidence warrants it; retain existing local default and bounded validation.
- Improve actionable Studio failure guidance for rejected candidate batches, distinguishing provider failure from word-direction validation.
- Acceptance: reproducible benchmark results, no automatic retry/bound relaxation, clear failure guidance, documented trade-offs and tested configuration if introduced.

#### [ ] FP-052 — Strengthen factual and editorial review
- Depends on: FP-030, FP-049, FP-034.
- Address observed incorrect compound-interest claim preserved across narration rewrite. Evaluate deterministic checks for supported numerical claims and explicit creator review of unverified facts, without suggesting that arbitrary claims are automatically verified.
- Acceptance: representative factual-error fixtures, clear warnings and review semantics, no silent mutation of approved narration or fabricated verification.

### M6 — Advanced production (post-MVP)

These tasks are intentionally deferred until the core workflow is useful and stable. Reprioritize them using actual video-production feedback.

#### [ ] FP-036 — Optional ComfyUI illustration provider
- Depends on: FP-010, FP-035.
- Integrate an explicitly configured local ComfyUI workflow, model selection, asset provenance, timeouts and safe fallback to existing visuals.
- Acceptance: a real local workflow produces a reusable illustration without changing the core rendering contract; absence of ComfyUI does not block SVG-only videos.

#### [ ] FP-037 — Character animation and scene library expansion
- Depends on: FP-007, FP-035.
- Add reusable character rigs, gestures, walk cycles, scene blocking, whiteboard drawing, comparisons, quotes and image camera motion.
- Acceptance: new scenes are typed, previewable, tested in both formats and demonstrate meaningfully varied visual storytelling.

#### [ ] FP-038 — Themes and reusable brand presets
- Depends on: FP-028, FP-035.
- Add persistent theme presets for colors, typography, characters, transitions, intros/outros and caption styles.
- Acceptance: applying a theme consistently updates compatible scenes and retains revision reproducibility.

#### [ ] FP-039 — Multilingual production
- Depends on: FP-013, FP-035.
- Support localized scripts, compatible voices, language-aware captions and per-language audio timing.
- Acceptance: produce verified samples in at least two supported languages with layout and synchronization checks.

#### [ ] FP-040 — Thumbnail generation and short-form adaptations
- Depends on: FP-028, FP-035.
- Create editable thumbnail compositions and selected-scene short-form versions with narrative context and portrait reflow.
- Acceptance: export a thumbnail and a separately previewed vertical short from an existing project without corrupting the original revision.

#### [ ] FP-041 — Background music and sound effects
- Depends on: FP-012, FP-035.
- Support user-provided or appropriately licensed audio, volume automation, fades and narration ducking with explicit licensing metadata.
- Acceptance: mixed output preserves intelligible narration and avoids clipping; users can remove or replace any track.

#### [ ] FP-042 — Advanced timeline and keyframe editing
- Depends on: FP-027, FP-035.
- Add editable scene timing, animation parameters, keyframes, transitions and undo/redo while maintaining manifest validation.
- Acceptance: user edits are reflected in preview/export and persisted without invalid frame ranges.

#### [ ] FP-043 — Evaluate batch and extensible production
- Depends on: FP-033, FP-035.
- Evaluate batch rendering, plugin-style trusted scene registration, alternative providers and possible multi-user infrastructure only when usage justifies it.
- Acceptance: document measured needs and architecture decisions; do not introduce distributed infrastructure without evidence. Create follow-up implementation tasks for approved changes.

---

## In progress

#### [ ] FP-053 — Residual dependency security and release risk disposition
- Depends on: FP-032.
- High priority: reassess the reported critical/high Debian (including FFmpeg and TIFF) and PostgreSQL gosu findings against maintained upstream fixes and actual runtime applicability. Evaluate a maintained compatible media runtime without weakening the local media boundary or replacing privileged entrypoints ad hoc. Preserve raw scanner results; no blanket false-positive suppression.
- Review dependency provenance, complete transitive pinning and image/build attestation gaps alongside FP-035; retain explicit trusted-local scope and operator mitigations in docs/security-review.md.
- Acceptance: record dated image identifiers, current scans, fix availability, applicability/limitations and verified remediation or explicit maintainer-approved scoped risk disposition for unresolved findings before tagging a release. Real media/render regression required for runtime changes; no public/untrusted-media approval implied.
- Started: 2026-12-02.
- Baseline: FP-034 closed at 100df67; 530 Vitest, 33 Playwright and eleven maintainer-reported accessibility checks passed. Latest deployed runtime evidence is from FP-033, not the current source checkout. Public packaged distribution planned; FP-055 remains mandatory before release.
- Slice 1: baseline inventory and unfiltered/critical-high/fixable scans of exact deployed local images, private SBOM and native dependency audit. Source and prior security evidence reviewed; fresh scanner results pending. See docs/dependency-security.md. No runtime change or risk acceptance.
- Slice 1 observed at bb212fd: all 21 deployed-image commands passed, SARIF/SPDX generated for three exact images. Worker 4C/115H, DB 4C/30H; each app image 19 fixable high (tar 17, ws 1, embedded Rspack proxy 1); DB 34 findings in gosu Go stdlib. Full native audit exit 1, production exit 0; JSON and complete Studio total missing from truncated excerpt. Private baseline tmp/security/fp053-baseline-cr22qzhK. Source lockfile confirms ws renderer dependency and absence of independent tar/proxy resolutions. Initial upstream advisory triage documented; no upgrades or exceptions.
- Slice 2a: compact baseline confirmed Studio 4C/114H, Worker 4C/115H, DB 4C/30H. Native audit one high ws (GHSA-37g9-w4hg-h9qr), prod-only zero; CLI is operational despite dev classification. Global pnpm owns tar 7.5.23, Rspack compiled bundle owns proxy 4.2.0. PostgreSQL 16.16/gosu 1.20 Go 1.24.6; registry postgres:16 index unchanged. Remotion 4.0.548 still pins vulnerable ws and same Rspack. Added exact renderer-scoped ws 8.23.0 override and minimal lockfile update from confirmed registry integrity and upstream manifest. Frozen install, regenerated lock comparison, audits and regression pending. No runtime image changes or risk acceptance.
- Slice 2a verified at eb6e284 on 2026-12-02: frozen install and 730-entry policy check passed, lockfile regeneration unchanged, one ws 8.23.0 resolution, full/prod audits clean, formatting/lint/typecheck/build/diff passed, 530/530 Vitest (56 files, 4.18s) and 33/33 Chromium (2.3m). Workspace finding resolved; actual runtime rendering and container scans pending. No new deployed images.
- Slice 2b: inspect actual published pnpm and Rspack package archives for bundled tar/proxy versions and compare candidate base image metadata before selecting further changes. No runtime changes.
- Slice 2b observed at 002e029: archive metadata confirms Rspack 2.3.5 embeds proxy 4.2.2 (previously 4.2.0); latest stable pnpm 11.x remains 11.29.0 with tar 7.5.23, pnpm 12.25.1 available but unreviewed. Trixie Node 22 candidate index/ARM64 manifest captured. Select parent-scoped Rspack override; maintainer must generate native binding and peer lockfile resolutions together, inspect changes and verify. No dependency change in this documentation commit.
- Slice 2b verified at 4732942: locally generated Rspack 2.3.5 core/bindings, embedded proxy 4.2.2 and actual loaded Darwin ARM64 native binary verified; ws 8.23.0 preserved. Both audits clean, formatting/lint/typecheck/build/diff passed, 530/530 Vitest (56 files, 4.13s), 33/33 Chromium (2.3m). Known optional WASM peer conflict beta.4 vs runtime 1.2.7 declared peers remains unsuppressed; WASM unsupported/unverified. Clean pushed commit; Linux ARM64 and real renders pending.
- Slice 2c: pnpm 12.25.1 inspected, embedded tar 8.0.2 matches reported fixes, Node 22 compatible declared engines. Test major package-manager migration in isolated worktree using exact archive, matching pins and locally generated lockfile. No global upgrade or production change; verify before merge.
- Slice 2c verified in isolated worktree at 19ae92f: archive integrity, pnpm 12.25.1 Node.js mode, embedded tar 8.0.2, frozen install and policies passed. Reviewed 177-line additional package-manager lockfile document; existing application resolutions unchanged. Both audits clean, formatting/lint/typecheck/build/diff passed, 530/530 Vitest (56 files, 4.80s), 33/33 Chromium (2.3m); same two optional WASM peer warnings. Integrate exact generated lockfile and three pins with npm --ignore-scripts bootstrap; main integration and Linux runtime pending.
- Remaining verification: main integration of pnpm migration, Debian/media runtime and gosu applicability, candidate image scans, real media/render and deployed verification, maintainer-approved residual risk disposition and supply-chain gaps.

When starting a task, move its full entry here and add:
- Started: YYYY-MM-DD
- Branch / PR (if applicable):
- Current progress:
- Remaining verification:

## Blocked

No blocked tasks currently recorded.

For blocked tasks, move the full entry here and add:
- Blocker:
- Required action / dependency:
- Last checked:
- Resume condition:

## Implemented

#### [x] FP-034 — Licensing, accessibility and editorial review
- Depends on: FP-030.
- Review Remotion commercial terms, AI model and TTS voice licenses, fonts, media assets, attribution and provenance. Document permitted usage and unresolved restrictions.
- Check keyboard navigation, focus states, contrast, caption readability and factual/editorial review workflow.
- Acceptance: record reviewed licenses and accessible workflow checks; no unreviewed commercial-use claims.
- Started: 2026-12-01.
- Slice 1a: scoped source and publisher-license review recorded in docs/licensing-review.md at baseline fb0e838. Distinguish original MIT code, individual commercial creator use, third-party software redistribution and generated-media rights. Remotion 4.0.547 exact installed terms, converted voice-pack provenance, Debian font versions and full dependency/codec distribution obligations require additional evidence; no blanket commercial or release clearance. No runtime changes.
- Slice 1b: maintainer supplied partial component log and complete native license JSON at 6de7071; 541 grouped package entries, 569 name/version entries, 14 license categories. Container GPL-2+ FFmpeg, exact Debian font notices, phonemizer GPL v3 text and MPL/LGPL Node dependencies recorded. All 11 Unknown Node entries are Remotion 4.0.547; excerpt supports eligible individual commercial video creation but omits package header. Two Python license metadata gaps. Earlier model/native FFmpeg checks omitted from supplied excerpt; targeted confirmation pending. No license clearance for bundled redistribution.
- Slices 1b–1c: maintainer verified at b513017: three model checksums, Qwen installed Apache-2.0 license, native FFmpeg GPL-3-or-later with GPL/version3/x264/x265 flags, all eleven Remotion 4.0.547 notice hashes identical, Kokoro wrapper MIT and phonemizer GPL v3 notices. espeakng-loader installed notice absent; upstream loader MIT and eSpeak NG GPL-3-or-later distinguished, exact wheel provenance and notice/source obligations unresolved. Recommend source-based local creator scope; packaged distribution not cleared. Documented unresolved voice/font/codec, asset provenance and distribution obligations in docs/licensing-review.md. No dependency or runtime changes.
- Slice 2a: source review found existing skip link, focus indicators, labelled creation controls and reduced-motion transition rule. Improved shared .field input/textarea/select boundary from #41495d (1.91:1 against panel) to #737e96 (4.21:1); added three isolated Chromium tests for skip link on desktop/narrow viewport, keyboard project creation, field/focus/text contrast. See docs/accessibility-review.md. Expected 27 Playwright, unchanged 530 Vitest; local checks and browser results pending.
- Slice 2a verified at 67785e3 on 2026-12-02: format/lint/typecheck/build/diff passed, 530/530 Vitest (56 files, 4.19s), 27/27 Playwright twice (2.0m and 1.9m). All three new keyboard/contrast tests passed. Remotion license notice retained.
- Slice 2b: implemented selected-scene focus recovery after add/duplicate/move/delete, advisory jump focus, persistent status and conditional async save/reload focus recovery in storyboard-editor.tsx. Three isolated keyboard regression cases in e2e/studio-editor-accessibility.spec.ts. Existing revision immutability and explicit confirmation unchanged. Expected 530 Vitest, 30 Playwright; verification pending.
- Slice 2b verified at e85d95e on 2026-12-02: format/lint/typecheck/build/diff passed, 530/530 Vitest (56 files, 4.20s), focused 3/3 Chromium (10.9s) and complete 30/30 Playwright (2.1m). No regression; Remotion notice retained.
- Slice 2c: implemented caption editor focus recovery on open/split/add/delete/discard, conditional error focus and verified new snapshot status/focus after save; preview range exposes readable time/frame/scene values. Three isolated keyboard tests cover media submission/caption snapshot invariants, preview seek/disclosure and render confirmation/export-link order. Expected 530 Vitest and 33 Playwright; actual verification pending. No schema, renderer or dependency changes.
- Slice 2c initial verification at c3899a5: format/lint/typecheck/build/diff passed, 530/530 Vitest (56 files, 4.16s); focused browser 2/3 (34.2s), disclosure focus lost on reopening despite correct frame restoration. Full suite not executed. Pinned Remotion source confirms automatic play-button focus on mount/play-state changes under default spaceKeyToPlayOrPause. Disabled that option, retained explicit native keyboard controls and strengthened the same regression for stage focus and Space playback/pause. Correction pending local verification.
- Slice 2c verified at bf062cb on 2026-12-02: corrected disclosure focus and keyboard playback passed focused 3/3 (18.7s); full 530/530 Vitest twice (56 files, 4.14s and 4.16s), 33/33 Playwright twice (2.3m each), format/lint/typecheck/build/diff passed. Clean tree; Remotion notice retained.
- Slice 2d: documented a bounded manual review using native loopback Studio with guarded framepilot_test database, existing real prepared test project, read-only verified FP-030 landscape/portrait MP4/SRT/VTT copies and eleven manual checks covering focus, zoom, VoiceOver, playback, reduced motion and subtitle accessibility. No new generation/render, schema, runtime or dependency changes. Actual manual evidence pending.
- Slice 2d maintainer-reported PASS for A1–A7 and C1–C4 at bf839e4 on 2026-12-02, no additional observations. Scoped keyboard/VoiceOver/zoom/motion/media/export/caption review complete. Exact browser, artifact identities and new checksum output not supplied; no full WCAG claim.
- Slice 3: docs/editorial-review.md documents current manual/technical review boundaries, eight per-publication checks, private identity/evidence record and HOLD/PUBLISH decision. Known incorrect financial claim remains a test artifact; synthetic compound-interest, illustrative-chart and caption mismatch exercises document expected hold/correction paths. FP-052 remains open. No runtime or dependency changes.
- Maintainer decisions 2026-12-02: public packaged distribution planned; additional compliance review required; sufficient usage and distribution rights for repository icon and visual-regression fixtures confirmed by maintainer; editorial checklist adopted. Asset declaration is not independent rights-chain verification. New mandatory FP-055 tracks public packaged compliance before FP-035; existing trusted local scope is unchanged until clearance.
- Completed: 2026-12-02. Original review acceptance satisfied by recorded license inventory and restrictions, 530/530 Vitest, 33/33 Playwright, 11/11 maintainer-reported manual accessibility checks and adopted editorial workflow. No unrestricted commercial-use, packaged redistribution, automatic factual verification or WCAG certification. Final documentation formatting/diff gate pending; no additional runtime changes.

#### [x] FP-033 — Performance and hardware benchmarking
- Depends on: FP-030.
- Benchmark generation, synthesis and rendering on the actual target machine with a short fixture and an 8–12 minute project. Measure wall time, peak memory, storage and failure behavior.
- Tune render concurrency and cache use. Document tested hardware, models and realistic limits without inventing throughput targets.
- Acceptance: publish reproducible benchmark steps and actual measurements; long exports either succeed or have documented blockers and remediation.
- Started: 2026-12-01.
- Baseline: FP-032 complete at ffa6c9e; 510 Vitest, 24 Playwright, native/container real workflows and deployed security verified. Prior native 639-frame render 37.132 s and container 704-frame render 66.073 s are different generated inputs, not a controlled comparison.
- Slice 1: opt-in real acceptance timing and bounded process/RSS sampling, hardware/storage observations, fixed phase aggregation and seven unit tests. No production runtime changes. Expected 517 Vitest across 54 files. See docs/performance-benchmark.md. Maintainer verified at ab0a3ae: 7/7 focused, 517/517 Vitest (54 files, 4.03s), static checks and builds passed. Real native acceptance measured 84.893s total, 35.639s render, 619 frames, 20.633333s video, 83 resource samples with zero failures. Slice 1 verified.
- Slice 2: read-only test export replay through existing renderer/watchdog and full export verifier; same source manifest/audio, unique nonpublished trial directories, exact source and deterministic sidecar/props fingerprints. Render-only sampler scope and Linux procfs sampling without new dependencies; three extra completeness tests (expected 520 Vitest). Maintainer verified at b499f40: 10/10 focused, 520/520 Vitest, static checks and builds passed. Identical 619-frame snapshot rendered natively in 35.724s and in Docker in 58.020s. Both outputs verified; native MP4 byte-identical to source. Zero sampling failures. Container cgroup peak 2.52 GiB of 6 GiB, zero OOM events. Host swap activity recorded; production counts unchanged. Slice 2 verified. Slice 1 reconciliation and production count comparison passed at ab598ec.
- Slice 3a: shared frame-derived bounded narrated render, decode and supervision deadlines; aligned independent watchdog and export metadata ceiling; unchanged short budgets, queue leases and cancellation. Five policy tests and one watchdog cap test; expected 526 Vitest across 55 files. Maintainer verified at c0c7f05: 49/49 focused, 526/526 Vitest across 55 files, static checks and builds passed. Real native HTTP acceptance completed in 88.890s with 639 frames, 36.878s rendering and 87 resource samples without failures. Export fingerprints and production count comparison passed. Slice 3a verified. Container rebuild and real regression required before deployment. See docs/performance-benchmark.md.
- Slice 3b: fixed 1343-word, 26-scene, 600-second educational fixture and test-only native fork/approve/prepare runner. Media-only telemetry, measured 8–12 minute duration gate, no render submission. Four new tests; expected 530 Vitest across 56 files. Maintainer verified at b91617e: 14/14 focused, 530/530 Vitest, static checks and builds passed. Real media preparation completed in 141.256s with 26 fresh audio assets and 195 caption cues. Frozen timeline 15458 frames, 515.266667s, within the required 8–12 minute range. 138 resource samples, zero failures. Production counts unchanged. Slices 3b–3d verified. Production 120-second generation cap unchanged.
- Slice 3e: test-only native render runner with explicit frozen revision/manifest/hash, fixture and asset checks, single-attempt normal durable render, bounded outer abort budget, timing and full fingerprint readback. No production changes or new unit tests; expected 530 Vitest. Maintainer verified at 060847a: 530/530 Vitest, static checks and builds passed. Real 15458-frame native render completed on attempt one in 822.771s (18.79 fps). All eight fingerprints, independent full decode, six manual playback checks and production count comparison passed. 807 resource samples, zero failures. Slices 3e–3f verified.
- Slice 4a: opt-in warm-cache comparison of the completed long fixture within its existing test project; explicit source snapshot hash, registered asset validation and full manifest equivalence except revision/manifest identities. Maintainer verified at 99b7952: 530/530 Vitest, static checks and builds passed. All 26 speech and 26 caption cache accesses hit. Media preparation completed in 985ms versus 141256ms cold (143.4x speedup). Identical media and timeline content, original export fingerprints and production counts unchanged. Slice 4a verified. No runtime changes. Slice 4b repeated identical-input concurrency protocol documented.
- Slices 4b–4d: maintainer verified at 1df88e0 on 2026-12-01. Initial concurrency-one median 35.658s (three trials); concurrency-two first trial 20.329s verified but stopped escalation after 282.125 MiB additional host swap-outs. After a host restart, interleaved identical 619-frame trials gave medians 35.244s (one), 19.871s (two), 12.159s (four); additional two controls at concurrency two median 19.815s. All 11 post-restart short trials fully verified, MP4 byte-identical to source, zero failed samples and zero host swap-ins/outs.
- Slice 4e: native long-form replay at concurrency four, 15458 frames, 251.982s renderer elapsed (61.35 fps), 256.138s sampled elapsed, 250 samples with zero failures, peak sampled tree RSS 1.933 GiB. MP4 byte-identical to original; both original eight-file fingerprints and production row counts verified. Historical concurrency-one render 822.771s; observed 3.27x speedup, not a fully controlled long-form comparison. Recommend concurrency four as an opt-in for the tested native M4/16 GiB environment with memory headroom; keep default one and single heavy-job slot. Slices 4b–4e verified. See docs/performance-benchmark.md.
- Slices 5a–5b: maintainer verified at 308110a. Rebuilt ARM64 Studio/Worker images; non-root runtime and frame-dependent deadlines verified. Scout reported zero fixable critical/high findings, residual 4C/95H and 4C/96H and two failed policies unchanged. Long container replay at concurrency one: 15458 frames, 1086.213s renderer elapsed (14.23 fps), beyond old 900s deadline, 1082 samples without failures, cgroup peak 3.045 GiB of 6 GiB and zero memory-limit/OOM events. Host-wide additional swap-outs 798.55 MiB. Full independent decode, six manual playback checks, both source fingerprint sets and production row counts passed.
- Slices 5c–5d: fresh integrated container HTTP workflow passed, all three jobs attempt one, 96.757s measured, 578 frames, eight export fingerprints and HTTP range/restart checks verified. Independent decode and reconciliation cleaned one retired attempt without changing published fingerprints. Recreated Studio/Worker without rebuilding, PostgreSQL container preserved; deployed health ready with ten checks, origin/host/cross-site 403, test export 404, historical export HTTP/local checksums and production row counts unchanged. Runtime limits and non-root configuration verified; clean working tree.
- Completed: 2026-12-01. Final evidence and reproducible commands: docs/performance-benchmark.md; security scan addendum: docs/security-review.md; README hardware guidance. 530/530 Vitest, static checks/builds verified during Slice 4a; no later source changes. Native C4 opt-in only, default C1 unchanged. Long fixture was reviewed/prepared, not generated in one 8–12 minute AI request. Host capacity and release limitations remain; FP-054 tracks misleading container storage diagnostics. FP-033 acceptance satisfied.

#### [x] FP-032 — Security and privacy review
- Depends on: FP-030.
- Review untrusted LLM output, asset path traversal, subprocess arguments, remote access, local API origin protections, dependency vulnerabilities, resource abuse and logs.
- Document local-only defaults, data storage/deletion and optional provider consent. Prevent arbitrary generated code from reaching executable render paths.
- Acceptance: relevant negative tests pass; material findings are fixed or explicitly tracked with severity and mitigations.
- Started: 2026-12-01.
- Baseline: FP-031 completed at 475cd26; 462 Vitest, 24 Playwright, five comparator tests, 18 visual comparisons, isolated DB/API and clean clone build verified.
- Slice 1: shared loopback origin guard for local API and health endpoint; coalesce concurrent diagnostic probes, sanitize unexpected failures, cap model discovery at 2 MiB and 1000 entries with UTF-8 validation. Nine new targeted tests. Maintainer verified 17/17 focused (267ms), formatting, integrated lint/typecheck, 471/471 Vitest (53 files, 3.95s), all builds, isolated API smoke and 24/24 Playwright at cf09be9; synchronized cdcd324. Container health acceptance deferred to consolidated rebuild.
- Slice 2: SEC-03 shared runtime/adapter remote and cloud selection opt-in policy; exact Compose host-bridge exception, remote HTTPS requirement, explicit policy passed to all identified production/CLI/provider smoke constructors, settings/diagnostics disclosure and upstream Ollama cloud-disable documentation. Eleven new tests; expected 482 Vitest across 53 files. Maintainer verification passed: 47/47 focused tests (268ms), formatting, integrated lint/typecheck, 482/482 Vitest (53 files, 3.89s), all builds and real native qwen3:4b smoke (6797ms, 35.72 tokens/s, one attempt, model released). No real remote requests. Container acceptance pending.
- Slice 3a: SEC-05a worker render-attempt parent containment. Validate intermediate workspace data, CLI and exports directories without following static managed-directory symlinks, check both parents before cleanup, preserve missing-directory idempotence; five temporary-filesystem tests. Maintainer verified 50/50 focused tests (3.90s), formatting, integrated lint/typecheck, 487/487 Vitest (53 files, 3.95s), all builds and git diff checks at 990a49c. Real render/reconciliation regression pending.
- Slice 3b: SEC-05b descriptor-based export fingerprinting with no-follow/nonblocking open, bounded chunk reads, identity checks, deterministic close and captured verified JSON metadata; immediate export parent validation. Seven new tests. Maintainer verified 57/57 focused tests (3.88s), formatting, integrated lint/typecheck, 494/494 Vitest (53 files, 4.05s), all builds and git diff checks at d0186d4. Real render/reconciliation regression pending.
- Slice 3c: SEC-05c explicit local-only demuxer options across media probes, normalization, Whisper conversion and CLI/worker MP4 verification; disable MOV external references and absolute aliases, bound silent CLI render time, add render-contract rejection tests. Five new tests. Maintainer verified 62/62 focused tests (3.92s), formatting, integrated lint/typecheck, 499/499 Vitest (53 files, 3.94s), all builds and git diff checks at fbd59bd. Native FFmpeg/FFprobe 9.1 restricted MOV probe and H.264/AAC decode passed. Full application render/reconciliation pending.
- Slice 4a: SEC-05d bounded JSON body read deadline, chunk limit, abort handling and nonblocking stream cancellation; typed HTTP 408. Five new tests. Maintainer verified 29/29 focused tests (289ms), formatting, integrated lint/typecheck, 504/504 Vitest (53 files, 3.97s), all builds and git diff checks at 97da86b. Isolated framepilot_test API smoke passed all reported assertions without pending migrations. Live container HTTP acceptance pending.
- Slice 4b: SEC-05e shared render disk minimum warning, explicit Compose log rotation, private uniquely named database dump example and non-destructive data lifecycle policy. Three new tests. Maintainer verified 31/31 focused tests (304ms), formatting, integrated lint/typecheck, 507/507 Vitest (53 files, 3.95s), all builds, git diff checks and Compose configuration validation at 5b82480. Read-only storage baseline recorded. Running-container log policy acceptance pending.
- Slice 5a: SEC-04 audit baseline recorded; pnpm production zero reported, full one Windows-specific cross-spawn advisory, native Python zero reported, container Python 21 findings (including duplicates) for pip/setuptools, old images have substantial critical/high findings. Model hashes match upstream metadata. Node 22 Bookworm refresh, Debian upgrades and Python tooling pins locally verified. Cross-spawn 7.1.0 resolved through regenerated lockfile; both pnpm audits and refreshed Python audit clean. 507/507 tests, static checks and builds passed. Studio/Worker critical findings reduced from 12 to 6 each. PostgreSQL unchanged; FFmpeg remains 5.1.9. Residual CVE triage and real container acceptance pending.
- Slice 5b: SEC-04 detailed worker scan attributes 100 findings to Debian, 11 to global npm and 7 to pip vendored metadata; PostgreSQL's 34 findings attributed to gosu Go stdlib. Trixie still affected by all three reported critical FFmpeg CVEs. Runtime installer removal verified at 1e6b224. Both images rebuilt, installer absence verified, real Linux ARM64 speech/caption smoke passed. Studio 4 critical/95 high; Worker 4 critical/96 high. Zero fixable critical/high findings in both images. Scout health score B (78%). Complete rendering acceptance pending. Residual Debian/FFmpeg and gosu risk explicitly open in docs/security-review.md.
- Slice 6a: maintainer verified backup and isolated database restoration at 55ace71 on 2026-12-01; all five table counts match (58 assets, 15 exports, 83 jobs, 10 projects, 26 revisions). Frozen installation, static checks, 507/507 Vitest, 24/24 Chromium, builds, all five isolated database/API suites, model checksums and both pnpm audits passed. Production application services stopped; database healthy.
- Slice 6b: real native API acceptance verified at 58caacf on 2026-12-01 with local qwen3:4b and remote/host bridge opt-ins disabled. Three scenes prepared with speech/caption cache misses, three assets and eight export files verified, 639 frames at 1920x1080/30 fps, 21.3 s video, 37.132 s render. Independent full decode and SHA-256 passed, all six manual playback checks passed. Registered attempt reconciled and all eight fingerprints preserved; production table counts unchanged.
- Slice 6c preflight: container Studio build passed but acceptance rejected the Compose database hostname. Explicit test-only db:5432 opt-in added to acceptance harness, project-scoped test worker and test workflow CLI; native defaults and test database identity assertions preserved. Three additional unit tests verified; 510/510 Vitest, static checks and builds passed. Compose database preflight, generation and media passed. Initial real rendering failed during host sleep/DarkWake intervals. Controlled retry with caffeinate -i verified at 5c89025: 510/510 Vitest, static checks, all three old attempts cleaned, same frozen manifest and three original audio assets verified, distinct new render completed first attempt in 66.073 s, eight export files and HTTP range/restart checks passed. No lease changes; sleep-related heartbeat interruption strongly supported.
- Final Slice 6c: maintainer verified at 135f076 on 2026-12-01: 24/24 Playwright Chromium (2.0m), successful render attempt reconciled, all eight fingerprints matched, independent full MP4 decode and six manual audiovisual checks passed. Backup checksums passed; all three production services recreated without rebuild or volume removal, same database volume retained. Studio/database healthy, worker ready. All three running log policies verified (10m, three files); application users non-root, npm/npx absent, remote inference/test database opt-ins disabled. Live health ready (10 checks), foreign Host/Origin and cross-site 403, invalid pagination/schema 400, unsupported media 415, oversized body 413, test export 404, stalled body 408 in 10.02s. Historical MP4/SRT/VTT hashes unchanged and HTTP bytes matched registered fingerprints. Production counts unchanged (58 assets, 15 exports, 83 jobs, 10 projects, 26 revisions); clean working tree.
- Completed: 2026-12-01. Acceptance met for trusted single-user local deployment only. Material residual risks are explicitly tracked with severity and mitigations in docs/security-review.md; FP-053 tracks upstream CVEs and release security disposition, FP-034 licensing, FP-035 release packaging, attestations and recovery documentation. No public deployment, untrusted-media processing or unconditional security certification. Next: FP-033.

#### [x] FP-031 — Expand automated test coverage
- Depends on: FP-030.
- Cover schemas, prompts/adapter contracts, timeline arithmetic, transitions, cache invalidation, PostgreSQL, job recovery and API errors.
- Add representative visual regression fixtures, deterministic render inputs and end-to-end smoke tests. Use tolerances for platform-dependent rendering.
- Acceptance: documented test commands pass from a clean checkout; real provider checks are clearly separated from mocked CI tests.
- Started: 2026-12-01.
- Baseline: M4 closed, synchronized ef44f84; 415 Vitest, 24 Playwright, full API/build/lint/typecheck and real artifact acceptance verified. Root browser harness lacked independent static analysis.
- Slice 1: add root TypeScript and ESLint checks for all e2e TypeScript and Playwright config, using existing workspace dependency ranges and lockfile resolutions from apps/cli (no new package versions). Root lint/typecheck include these checks; package lint configs unchanged. Maintainer verified frozen install and supply-chain policy checks, formatting and browser ESLint at 33bc23e. Initial browser TypeScript run reported 34 TS5097 diagnostics in nine imported schema files, all due to explicit .ts import extensions. Enable allowImportingTsExtensions with noEmit, consistent with existing package configs; no weakening of strict checks. Maintainer verified corrected browser static checks, integrated lint/typecheck, 415/415 Vitest (49 files, 3.94s), 24/24 Playwright (2.0m) and formatting at 05a5367; synchronized 9eccb8b. Slice 1 verified. See docs/test-strategy.md.
- Slice 2a: focused tests for actual Studio HTTP pre-service guard/validation and verified media response functions; 18 cases across local-api.test.ts and media-response.test.ts. Existing API smoke and worker fingerprint coverage retained. Test temporary files, complete/multi-chunk range responses, validators, unsafe/mismatched artifacts, abort/cancel, origin/container guard, methods/IDs/query/body limits. No live provider or DB required; accessors fail if invoked. Maintainer verified 18/18 focused tests (606ms), formatting and integrated ESLint at 3a3c9cd. TypeScript stopped on TS2352 in heterogeneous header inputs before full Vitest. Correct the test collection to HeadersInit[] without a cast; no production or compiler changes. Maintainer verified corrected integrated lint/typecheck and 433/433 Vitest (51 files, 3.93s), formatting at 7456a91; synchronized e7efc0c. Slice 2a verified.
- Slice 2b: 13 direct API contract tests for proposal identity/version/decision and correction constraints, approval version bounds, voice preview publication, export fingerprints/size/measurement bounds and history consistency; nine audio timeline cases covering deterministic mixed timings and exact limits at 24/30/60fps, shared asset deduplication, transition validation and sub-frame caption rejection. Maintainer verified 34/34 focused cases (216ms), integrated lint/typecheck, formatting and 455/455 Vitest (52 files, 3.94s) at 0c02909; synchronized 0193ff6. Slice 2b verified.
- Slice 2c: five real temporary-store cache hit/rejection tests, two Ollama streamed response tests, and real isolated queue-smoke atomic publication rollback/recovery assertions. Existing provider/queue coverage retained. Maintainer verified 38/38 focused tests (254ms), integrated lint/typecheck, formatting, 462/462 Vitest (52 files, 3.94s), all 16 real queue checkpoints including publication rollback/atomicity and all API smoke flags against framepilot_test at 9908c7e; synchronized f40bcf1. Killed-worker recovery completed attempt two. Slice 2c verified.
- Slice 3: separate Remotion/FFmpeg native visual capture/record/verify harness, 18 fixed frames across both orientations (five scene types, caption boundary and fade boundary), five comparator self-tests and actual frame checks. Explicit maintainer-reviewed platform-scoped PNG references only; no automatic overwrite. Bounded global and tile RGB tolerances. Maintainer reviewed 18/18 candidates and passed all six manual checks. Reference run-xFzJRi recorded; fresh run-vQ99t7 compared 18/18 successfully with all four RGB metrics zero. Formatting, integrated lint/typecheck, 462/462 Vitest (52 files, 3.96s) and 5/5 comparator tests passed; reference PNGs/metadata and formatted harness synchronized at 0fb87e9. Slice 3 verified on darwin-arm64; no production changes or new dependencies.
- Slice 4: documented detached-environment clean clone procedure in docs/test-strategy.md: no copied dependencies/build artifacts/config/models/data, frozen install, integrated static/unit/browser/build/visual checks, then sequential dedicated framepilot_test queue/API verification. Host package/browser caches and existing test DB reused; no fresh-machine or fresh-database migration claim. Production services unchanged.
- Verified 2026-12-01 at 6c97201: independent clean clone, frozen install of 572 packages (3.6s), supply-chain policy check, formatting, lint/typecheck, 462/462 Vitest (52 files, 4.55s), five comparator tests, 24/24 Chromium tests (2.0m), all workspace builds, and 18/18 rendered comparisons with zero pixel differences. Fresh Remotion Headless Shell 158.0.8127.2 downloaded. All 16 real queue checkpoints and API smoke flags passed on framepilot_test; recovery job 7c372ea0-ad86-4b7e-a506-f15b09d48fe5 finished attempt two at 100%. Only generated next-env.d.ts changed in isolated clone. Existing test DB/host caches reused, no release certification or fresh-machine claim. Remotion licensing warning deferred to FP-034. Full evidence and verification commands in docs/test-strategy.md.
- Completed: 2026-12-01. All six slices verified. Next: FP-032.

#### [x] FP-030 — Validate MVP end to end
- Depends on: FP-024 through FP-029, FP-046, FP-047, FP-048, FP-050.
- Run a real single-user workflow from topic to approved storyboard to local narration, preview and export. Exercise at least one edit, one scene regeneration and one failed-stage recovery.
- Add Playwright smoke tests and integration fixtures; record manual verification for real media/model checks.
- Acceptance: both output formats play, narration and captions synchronize, no mandatory paid cloud AI API is used, and unrelated assets survive scene edits.
- **M4 gate:** Usable creator studio MVP with the complete topic-to-video workflow.
- Started: 2026-12-01.
- Current progress: M4 feature implementation and FP-049 representative acceptance complete. 415 tests across 49 files, four correction API flags, deployed worker prompt 1.2.0 and real corrected renders verified. Existing API acceptance script and earlier manual browser evidence are useful foundations but do not replace FP-030's Playwright smoke and fresh topic-to-video gate.
- Slice 1: root Playwright config (dedicated loopback 3101, no server reuse, disabled live DB, blocked service workers, per-test route fixtures validated with public API schemas), four foundation cases (empty library, read recovery, landscape/portrait create/reload), ignored artifacts and docs/mvp-acceptance.md. Dependency install/lockfile generation and browser execution pending on maintainer machine because implementation environment lacks npm registry access. Root scripts are intentionally opt-in until the generated dependency and lockfile are committed; Vitest remains independent.
- Initial foundation run: maintainer installed Playwright 1.65.1 and Chromium, frozen lockfile and formatting passed; 3/4 browser cases passed. Recovery test matched Next route announcer instead of the application alert; one-shot outage may have been consumed by development effect replay. Fixture now uses persistent outage toggled explicitly, with library-scoped alert and recovery assertions. Maintainer reran successfully: 4/4 browser tests in 5.9s, frozen lockfile, formatting, lint, typecheck, 415/415 Vitest tests across 49 files, build and all API checks passed. Dependency/lockfile and formatted source synchronized in 3f83cbe; no production code changes.
- Slice 2a: four additional generation browser cases (queued/running, stage navigation and reload, completion at version 2, failed-stage retry, queued cancellation and running cancellation acknowledgement). Fixture transitions explicit and independent of GET count; public schemas and distinct submission IDs, invalid or duplicate requests fail test. Maintainer verified 8/8 browser tests in 23.2s and formatting; synchronized dc9e75a. Full regression rerun deferred until slice 2d. No production code, dependency or database changes.
- Slice 2b: four new browser cases for edit/save/reload, stage navigation and declined refresh, scene duplicate/reorder/delete/insert and unaffected scene equality, two-tab stale edit conflict and explicit reload, and unsaved/blank-narration approval guard. Schema-validated fixture PATCH with version-dependent conflict, no production changes. Initial run 9/12 passed (all prior eight and two-tab conflict recovery); remaining three failed on exact Narration label lookup with populated textarea. Scene operations had passed saved-state assertions before final reload lookup. Revised narration locator verified in focused rerun at e9cd8df (3/4 editor tests passed); remaining scene edit case advanced to Animation dropdown but exact label lookup timed out. Scoped animation select for edit and reload assertions. Maintainer verified remaining case 1/1 and full 12/12 browser suite in 33.4s; formatting passed; synchronized ae5e6f8. No production changes.
- Slice 2c: four new browser cases covering proposal review/reload, explicit selected-scene acceptance, rejection, stale proposal after save, active/pending approval guards, approval and immutable parent/fork isolation. Schema-validated in-memory proposal and multiple revision state, explicit worker transitions, simulated provider health only. Maintainer verified 4/4 new cases (28.3s), full 16/16 browser suite (58.7s) and formatting; synchronized 6f0f842.
- Slice 2d.1: four additional browser cases for failed media retry and saved narration settings, frozen manifest, paused timeline seeking and shared selection in both formats, subtitle edit guards/discard/new immutable snapshot with unchanged audio/script. Synthetic silent PCM WAV bytes, schema-checked metadata, range support; no real narration inference or audio/caption sync evidence. Initial focused run at f57a5db: 3/4 passed (landscape/portrait preview and subtitle snapshot isolation), formatting passed. Retry case timed out waiting for Media after completion. After reload, initialWorkspaceStage derives Preview from the completed manifest in the absence of an explicit stage override. Revised test checks running retry, automatic Preview transition and explicit return to Media before original assertions. Maintainer verified corrected retry (1/1, 13.4s), full 20/20 suite (1.4m) and formatting; synchronized 8208f83.
- Slice 2d.2: four additional cases for render confirmation, running/reload, failed retry and same snapshot, subtitle edit lock, completed export controls and synthetic sidecar response headers/bytes/fingerprints, two-tab stale manifest preflight, mismatched export identity and recovery, historical export navigation from forked draft. Simulated export metadata; MP4 explicitly unavailable, real rendering/playback not claimed. Initial focused run at d975356: formatting passed after a targeted second pass; 1/4 passed (mismatched export identity/recovery). Two history assertions used an incorrectly outer-scoped relative has locator; corrected to a relative heading match. Source inspection of stale preflight failure found generic errorMessage() masked the intended local warning. Corrected production ExportPanel to preserve fixed actionable warning, return without submission, and reconcile as before. Strengthened stale/current manifest and zero-submission assertions. Maintainer reran b5da220: formatting passed, 3/4 export tests passed (stale snapshot warning/zero submissions, mismatched identity, historical isolation); retry case passed preceding lifecycle/history assertions but native attachment transfer was canceled after download event with expected filename. Exact cause unconfirmed. Revised test fetches each actual sidecar link in Chromium against the route fixture and verifies status, headers, text, global cue timings, size and SHA-256; native download completion explicitly deferred to FP-030.4. No additional production change. Maintainer verified corrected retry case 1/1 (13.9s), formatting, workspace lint/typecheck, 415/415 Vitest across 49 files, full 24/24 Chromium suite (2.0m), build and all API flags with no migrations on framepilot_test. Synchronized 4dc2796; Studio rebuilt/recreated, image matches, Studio/DB healthy, worker unchanged/running, health ready with ten ok checks at 2026-12-01T11:32:56.714Z; no active jobs before deployment. Root e2e static analysis not independently established. No further rebuild needed.
- Slice 3/4: real deployed workflow protocol in docs/mvp-acceptance.md (fresh 30s landscape active recall, fork/scene proposal and asset reuse; fresh 15s portrait short breaks; controlled failure/retry; native downloads, fingerprints, ffprobe and manual audiovisual checks). Inputs selected for manageable local inference/render load, not executed yet. No destructive fault injection.
- Slice 3a/3b evidence: fresh landscape project 6a19a1a0-7d30-4c45-a1c9-67029bdc1284 generated using local qwen3:4b (prompt 1.6.0), approved, prepared 3/3 caption checkpoints with Sarah 1x, preview playback state observed, verified render 1920 × 1080 at 30fps, 906 frames/30.20s vs 30s target (29.66s narration). Real intro scene proposal (scene-1.3.0, one inference attempt), explicit acceptance and manual narration save observed. API confirms approved chain rev1 → rev2 (no prepared media) → rev3, original manifest/export pointers retained; rev1 vs rev3 both unchanged scenes have identical scene objects, audio IDs and captions; changed intro differs in all three. Direct-parent measured comparison unavailable as expected. Rev3 duration outside tolerance, no additional correction needed for reuse test. Full IDs/evidence in docs/mvp-acceptance.md. No claim of full playback, native downloads, independent artifact verification or cache log inspection.
- Slice 3b/3c follow-up: rev3 landscape preview shows 26.333s, changed diagram, narration 8.138s and four intro cues. Historical revision 1 completed with download links visible while rev3 selected. Fresh portrait fdb52784-030c-4a07-845a-000913c7e1ba (Warm Paper theme) approved v3, real media 2/2 with Sarah 1x, 10.62s narration, 10.933s/328 frames at 1080 × 1920 30fps (outside ±2s tolerance), active preview observed, render running at 5% in last screenshot. Maintainer confirms downloads work; exact files and fingerprints pending. No terminal rev3/portrait render evidence yet.
- Slice 4 manual acceptance: maintainer confirmed 6/6 checks on downloaded landscape and portrait videos, including full playback with narration in both orientations, subtitle accuracy and timing, uninterrupted narration and no visible clipping/missing elements. Native MP4 download and human audiovisual review passed for reviewed outputs; exact landscape revision and sidecar identities not specified. Independent fingerprint/FFprobe evidence still pending.
- Slice 3c/4 terminal API evidence: baseline landscape and portrait render completed 100%, first attempt; H.264/AAC, 30fps, 48kHz stereo, 906 frames/30.2s and 328 frames/10.933333s respectively. Both verified export identities and expected MP4/SRT/VTT byte counts/SHA-256 recorded in docs/mvp-acceptance.md. Rev3 remains prepared without render/export. Read-only deployed SQL confirms seven failed-to-later-completed pairs (five distinct successful jobs) across regenerate-scene, prepare-media, generate-storyboard, voice-preview. Historical recovery evidence, not fresh fault injection; identical inputs/direct retry not established by join alone. Accept historical stage recovery with existing retry coverage rather than deliberately disrupt production.
- Slice 4 final verification: maintainer retrieved all three real exports through the deployed HTTP endpoints into a separate temporary directory. Export/job/manifest identities 3/3, file sizes and SHA-256 9/9, independent FFprobe stream checks and full FFmpeg decode 3/3 passed. Landscape rev3 rendered 790 frames/26.333333s, job 0aa07892-bee6-4cd8-b524-dbccf4448edb, export fbd1efcd-07e8-4fba-baaa-57dda744c64a; both baseline fingerprints unchanged. Manual playback/synchronization passed in both orientations. All acceptance evidence is in docs/mvp-acceptance.md. No mandatory paid cloud AI API used.
- Completed: 2026-12-01. M4 gate passed. Historical recovery plus previously verified real retry and deterministic browser retry evidence accepted; no fresh fault injection. Duration accuracy, root e2e static-analysis coverage, factual/editorial quality, licensing, clean installation/CI, security review and longer video performance remain M5 work, not release-certified by M4.

#### [x] FP-049 — Measured-duration-assisted narration correction
- Depends on: FP-047, FP-025, FP-026.
- Optional creator-reviewed correction using measured audio, scene pauses and bounded rewriting; preserve approved snapshots, reuse unaffected media, never truncate speech or force unnatural speed.
- Acceptance: repeat representative 15/30/60s briefs, report before/after deviation and correction attempts, verify approval and cache isolation; aim for documented tolerance without suppressing warnings or claiming guarantees.
- Evidence motivating follow-up: 12.9/15s, 37.63/30s, 44/60s; all warnings verified, zero within tolerance.
- Started: 2026-11-30.
- Slice 1: measured correction plan with per-scene word targets estimated from actual audio, retained non-speech overhead, bounded 40% shortening / 50% expansion and minimal-scene-first heuristic. Advisory only; no writes, AI calls, speed change or forced duration. Seven regression cases; maintainer verified 383 tests across 46 files, build and local API regression at bd145e7 (formatted and synchronized in 7e0847c). Production verification pending.
- Slice 2: structured narration-only AI proposal primitive; shared word bounds, directional validation, preferred target range and at most one repair. Retain the closest valid bounded candidate on quality/validation failure; propagate transport and cancellation errors. Pure apply guard protects all non-narration fields and original scene. Thirteen mock-provider regression cases. Maintainer verified 396 tests across 47 files, formatting, lint, typecheck, build and local API regression at cb48e16 (formatted and synchronized in da2de90).
- Slice 3a: durable correction request metadata in existing regenerate-scene job and proposal result JSON; server resolves measured audio from the fork's current approved source manifest and checks lineage, checksum, original scene and draft version at submission, inference, publication and acceptance. Directional result bounds and immutable visual fields enforced by shared contract. One worker attempt per correction, existing review/cancellation/approval fences retained. Synthetic API smoke coverage; no migration or new job kind. Maintainer verified 396 tests across 47 files, formatting, lint, typecheck, build and all three new correction API flags at 8488b67 (formatted and synchronized in a2f3917).
- Slice 3b: Media action forks through the existing guarded workflow or opens the existing draft; Script proposal panel recovers the verified direct parent manifest and displays per-scene targets, progress and word comparison, submits one selected correction at a time, retains existing durable review/cancel/retry and blocks obsolete measured sources. Six selector regression cases. Maintainer verified 402 tests across 48 files, formatting, lint, typecheck, build and API regression at c059e0e (formatted and synchronized in 0942f15).
- Slice 4: inherit completed direct parent's submitted voice/speed for first media preparation and expose those defaults in Studio; explicit override and retry precedence retained. Reuse the existing validated project-scoped cache; add measured parent/current comparison with observed audio ID and caption cue equality, distinguish incomparable settings, and preserve warnings. Five comparison tests and synthetic settings inheritance API verification. Acceptance protocol limits the experiment to two explicit newly measured correction rounds per brief; no automatic loop or global revision cap. Maintainer verified 407 tests / 49 files, build and all API checks at ce58349 (durable fixture fix), formatted and synchronized in b6e4419.
- Slice 5 deployment: both Studio and worker rebuilt/recreated with matching images; health ready 10/10. Two prior correction jobs completed; worker logs confirm selective speech reuse and two speech/caption hits on revision 92d3b12a. Subsequent scene example job bb336fb9 failed at 5%; direct replay proved 27 original words / target 17 / 15,540ms, model returned 28 then 5, SCHEMA_INVALID. Prompt 1.1.0 adds explicit numeric bounds and repair direction from actual rejected count, plus sanitized per-attempt and failure logs; three mock regressions. No relaxation of bounds or retry limits. Maintainer verified 410 tests / 49 files, build, API checks at 4a1b5ad, synchronized 748af57 and deployed worker with matching image/version. Real retry 29497b75 produced 27 words twice, SCHEMA_INVALID. Prompt 1.2.0 requests up to three independent alternatives per call, validates each word count and selects closest valid candidate with stable tie-breaking; retains two-call limit and one reviewed proposal, logs candidate indexes. Five regression cases; maintainer verified 415 tests across 49 files, formatting, lint, typecheck, build and all API flags at d1ea984, formatted and synchronized in bf5dece. Native read-only replay selected 21 words from six candidates (target 17, original 27); preferred target missed. Worker rebuilt, healthy, image identity and prompt 1.2.0 verified. Durable production request 5c9e30db completed with 26 words, accepted at version 2; 16-word repair rejected and valid first-batch fallback retained.
- Completed: 2026-12-01. Evidence: maintainer browser screenshots, SQL job/proposal history and structured worker logs; source bf5dece. Representative measured comparisons (actual parent snapshots, not earlier FP-047 estimates): 15s 12.90 → 14.77s (one correction, scene next 16 → 22 words, target 21, one inference call, accepted v2); 30s 37.23 → 36.90s (scene example 27 → 26 words, target 17, two calls, accepted v2, SQL confirms persisted narration); 60s 44.97 → 50.97 → 54.73s (first round intro target 36, accepted 35 words, two calls; second round intro 35 → 41 words, target 52, two calls; pattern 20 → 22 words, target 25, two calls on explicit retry after six rejected candidates in two calls). All three improved; 15s and 60s within tolerance, 30s outside and warning retained. No changed speech speed; submitted af_sarah at 1.00×. Real preview screenshots and completed render evidence for all three final revisions; 60s historical exports visible for revisions 1 and 2. Final SQL confirms 15s revision c5b67bfa and 60s revision d8178eff media/render jobs completed 100%, prior 60s media failures retained in history. Approval/source isolation covered by API tests, real separate approved revisions and historical exports. Real cache events for d8178eff: changed intro/pattern speech+caption misses, other four scenes speech+caption hits; c5b67bfa: unchanged start speech hit/caption miss, changed next both miss. Earlier comparisons show 30s 2/2 and 60s first round 5/5 unchanged audio IDs and identical cues. Do not count the 15s caption miss as reuse.
- Limitations: optional best-effort feature, not a guarantee of target duration or semantic accuracy. Qwen3 4B frequently returns wrong-direction or off-target candidates. Original 30s narration contained an incorrect compound-interest balance preserved by the accepted AI rewrite; technical test artifact only, not publication-ready. Correction-specific cancellation/rejection covered by API/queue tests, not independently demonstrated in this production experiment. Download controls and render publication observed; independent downloaded MP4/SRT/VTT integrity and complete playback/sync checks remain for FP-030. No evidence of a global duration accuracy rate from three cases. Follow-up FP-051/052 address model reliability, failure messaging and editorial verification.

#### [x] FP-050 — Consolidate the Creator Studio workspace
- Depends on: FP-023 through FP-029, FP-048.
- Replace the vertically fragmented project page with stage navigation (Script, Media, Preview, Export), persistent revision context, one shared scene selection where applicable, a responsive inspector and concise job summaries. Preserve current API, durable jobs, immutable approvals, unsaved-edit guards, caption editing, preview and downloads. Do not invent editable timeline operations not supported by current contracts.
- Acceptance: creator can generate, edit, review, approve, prepare, preview and export without losing edits or job status when navigating; approved revisions remain read-only, pending operations remain protected, scene selection and history navigation work, both viewport formats remain usable. Automated state/navigation tests and real browser acceptance required.
- Scope: incremental UI refactor, not new backend or media architecture.
- Started: 2026-11-30.
- Slice 1: stage navigation, compact persistent revision summary and collapsible brief, stage-specific media/preview/export/history, five selector regression cases. Keep editor and durable job controllers mounted across stage changes; preview intentionally unmounts when leaving to stop playback. No API/schema changes. Automated verification reported by maintainer at 54ff82f: 347 tests across 43 files; formatting, lint, typecheck, build and local API checks passed.
- Slice 2: revision-scoped scene selection shared across draft, approved Script, prepared Media, regeneration and Preview; focused prepared-scene inspector, subtitle editing navigation lock, playback cleanup and six added selector regression cases. No API/schema changes. Maintainer verified 353 tests across 44 files, formatting, lint, typecheck, build and local API checks at d139e0b after formatting (synchronized in 2efa465).
- Slice 3: persistent preview host keyed by revision and immutable manifest; only the audible Player unmounts outside Preview. Exact frame restoration for unchanged scene/snapshot, selected scene start for changed selection or snapshot, frame stepping, restart and reload at current position, explicit pause on disposal. Seven preview bookmark regression cases. No API/schema changes. Maintainer verified 360 tests across 44 files, formatting, lint, typecheck, build and local API checks at 589bb01 after formatting (synchronized in 686876c).
- Slice 4: measured read-only scene, narration and caption tracks, shared ruler, exact fractional timing geometry, renderer-compatible cue seeking, current scene highlighting, synchronized playhead and horizontal scroll with explicit reveal control. Eight timeline regression cases. No new dependencies, editing operations, API or schema changes. Maintainer verified 368 tests across 45 files, formatting, lint, typecheck, build and local API checks at 29b4ecf after formatting (synchronized in a44e405).
- Slice 5: revision-scoped export controller remains mounted when snapshot metadata is unavailable; frozen snapshot readiness, media reconciliation/regeneration guard, current submission status and verified output. Historical submissions distinguished from current job, collapsed duplicate current details, explicit Export-stage revision navigation and scoped history pagination. Five regression cases added. No API/schema changes. Maintainer verified 373 tests across 45 files, formatting, lint, typecheck, build and local API checks at 8fb4c7e after formatting (synchronized in 16c445b).
- Slice 6: sticky revision/stage context (nonsticky in short viewports), explicit stage focus, visible revision loading/errors, responsive scene inspector and preview sizing, contained overflow and history spacing, cancellation/missing publication summaries and three regression cases. Consolidated deployment and acceptance checklist in docs/creator-workspace.md. Maintainer verified formatting, lint, typecheck, build, API regression and 376 tests across 45 files at 5304a1f (formatted and synchronized in b89978a).
- Completed: 2026-11-30. Maintainer reported 10/10 native browser acceptance categories and 8/8 container smoke categories passed. Studio-only build and recreation successful; image IDs matched, latest inspector source confirmed, health ready (10 checks), db/worker retained. Existing playback and MP4/SRT/VTT downloads confirmed. Only reported console issue: missing favicon; add icon with next slice, deployment verification pending. Detailed per-case IDs and viewport evidence not supplied.

#### [x] FP-048 — Improve semantic visual planning and chart provenance
- Depends on: FP-005, FP-007, FP-025.
- Add explicit chart provenance/illustrative labels and editorial checks against narrative meaning. Improve visual fallback or trusted character props for unsupported actions; never imply generated illustrative numbers are measured facts.
- Acceptance: the daily-habits fixture either uses a meaningful explicitly illustrative compounding visual or a suitable non-chart alternative, and unsupported watering actions get an honest visual fallback or editable trusted prop. Review checks do not claim automatic factual verification.
- Started: 2026-11-30.
- Slice 1: shared registry-aware visual instructions for full drafts and selective scene proposals; advisory bounded repair for typography-only plans when a concrete process/quantitative example is present. Retains structurally valid first candidate if repair is invalid; no requirement to use charts or fabricate data. No schema or renderer changes. Verified at b10e9c2: 326 tests/41 files, format/lint/typecheck/build/API passed. Real model verification subsequently passed.
- Slice 2: optional chart provenance, deterministic illustrative labeling of both AI generation paths, creator declaration in Studio, visible disclosures and reserved responsive chart space, six added regression cases. Legacy manifests preserve missing metadata and previous rendering. Verified at c7e6d9f: 332 tests/41 files, formatting/lint/typecheck/build/API passed. Real preview/render verification subsequently passed.
- Slice 3: optional trusted character actions (reading, watering, computer-work), compatible pose/motion validation, renderer-owned props and animation, Studio selection, prompt 1.6.0 / scene-1.3.0, four regression cases and ten-still semantic visual smoke script. Verified at beb3e0c: 336 tests/41 files, all workspace/API checks and ten native stills (both orientations for three actions and two chart disclosures). No visible clipping; static verification; motion and burned-in captions subsequently passed. Minor composition/pose polish deferred.
- Slices 4/5: live advisory review in draft approval panel, scene navigation, all-typography, provenance, action hints and disconnected graph checks; six regression tests, no approval gate changes. Verified at 1ae07de: 342 tests/42 files and all workspace/API checks passed. Maintainer confirmed all ten Docker generation and Studio editorial acceptance checks on 2026-11-30, including three new successful storyboards (Semantic Habits, Semantic AI, Semantic Finance), meaningful visuals or suitable alternatives, chart review, live advisory updates/navigation, and nonblocking approval. Initial deployment left old Studio running with new worker; explicit Studio recreation restored working application. Exact generated scene payloads not supplied. Final animated preview/export and active render cancellation/retry subsequently passed.
- Completed: 2026-11-30.
- Final acceptance: Maintainer confirmed three real projects prepared and previewed, applicable character motion and chart disclosures, synchronized narration/captions without visual overlap, and all three playable final MP4 exports. 342 tests/42 files; ten stills inspected. Exact generated payloads, export metadata and individual visual-type counts not supplied; acceptance based on maintainer confirmation.

#### [x] FP-029 — Build export and render history UI
- Depends on: FP-021, FP-027, FP-028.
- Allow export of an approved frozen revision, progress monitoring, cancellation, retry, output playback/download and caption sidecars.
- Display output size, duration, resolution, job status and actionable errors.
- Acceptance: export both 1080p formats through the UI and verify playable files; restarting the studio preserves render history.
- Started: 2026-11-29.
- Branch: main.
- Current progress: Slice 1 connects existing render workflow to Studio: immutable snapshot guard on submission, status polling/reconciliation, cancellation/retry, verified export metadata, native MP4 playback and MP4/SRT/VTT download links. Existing approved format and embedded captions are retained; no new export options or backend render engine. 
- Slice 1 verified at a040ddf: 302 tests/38 files, workspace and API checks passed; maintainer confirmed real Studio render, playback and downloads. Real revision 8 landscape output verified via history API: job 8fa40065-0a8a-4ba3-9b72-178fb3bab884, export a2800356-1e08-4476-ba5b-4d18f48f937e, 1920x1080, 32.2 s, 1877593 bytes. Slice 2 adds project-scoped paginated history for durable workflow render jobs across revisions, including status, attempt counts, timestamps and verified-metadata download links.
- Slice 2 verified at ae24ebb: 302 tests/38 files, workspace/API suite and real render history endpoint passed. Maintainer explicitly confirmed all seven browser history checks including downloads and Studio restart persistence, then confirmed export/history functionality works on 2026-11-29.
- Slice 3 verified at d02b1f4: 306 tests/39 files, format/lint/typecheck/build/API passed including renderSnapshotGuard, renderHistoryPagination, renderHistoryIsolation and renderHistoryPublication. Single SQL snapshot consistency fix verified by regression suite. Portrait export metadata, playback and MP4/SRT/VTT downloads confirmed 2026-11-30; both formats and restart history verified. Active Studio render cancellation/retry subsequently passed.
- Completed: 2026-11-30.
- Final acceptance: Maintainer confirmed active render cancellation, successful retry and both cancelled/completed history entries. Combined with earlier landscape/portrait playback, sidecar downloads and restart persistence, acceptance is complete. New job IDs not supplied.


#### [x] FP-047 — Tighten narration duration targeting
- Depends on: FP-005, FP-014.
- Replace broad word-count tolerance with language-aware pacing targets, explicit measured TTS duration tolerance and bounded rework or editorial adjustment. Do not truncate narration to meet a time budget.
- Acceptance: representative short-form briefs are within a documented measured duration tolerance or produce an explicit actionable review warning; tests cover overlong narration. Observed FP-005 estimate was 42 seconds for a 30-second brief.
- Started: 2026-11-30.
- Slice 1: language-dependent planning heuristics, 80–115% word budget, versioned concise prompts, bounded existing repair, reviewed script visual regeneration exempt from new generation budget, regression tests. Verified at 1d084c3: 310 tests/40 files, formatting, lint, typecheck, build and API regression passed. Real model verification pending.
- Slice 2: Studio measured duration review compares frozen frame timeline with brief target (±10%, minimum 2s), separately displays summed audio duration and offers editorial correction without blocking export or modifying approved snapshots. Four new regression tests verified at 92ac61f: 314 tests/41 files, format/lint/typecheck/build/API passed; browser acceptance pending.
- Slice 3: reserve 250ms per non-final scene in generation budget, use speech estimates plus pause weights in the existing proportional visual allocation, prompt version 1.2.0, three additional tests. Verified at cdca732: 317 tests/41 files, workspace/API checks, Docker build and 10/10 readiness. Real 15s portrait prepared/exported 12.9s, actionable warning displayed; job a9f490a5-7e47-42ee-a2b2-6464dca4729c, export 5318ed1e-ea4e-4f95-9dc8-92707b6d4055, 1080x1920, 710645 bytes. 30s compound interest failed three worker attempts; isolated smoke reproduced script SCHEMA_INVALID after two attempts due to preferred 48–67 word range.
- Corrective slice: word budget becomes editorial preference, bounded repair retains closest structurally valid candidate, no invalid script or transport/cancellation fallback, prompt 1.3.0, sanitized generation stage/code logs. Measured Studio warning retained. Verified: 320 tests/41 files and API regression passed; standalone 30s draft smoke succeeded with 1.3.0. Production 30s project prepared 37.63s (37.09s narration), warning displayed and MP4 completed. 60s generation completed, but prepare-media job 5cd39813-70cc-41b4-bd4d-295aebaf220e failed at 60% on all three attempts; first four scene checkpoints reused. Sanitized media diagnostics verified at e5b6e21 (320 tests/41 files, workspace/API passed). Retry job 9a83558f-2282-4460-8277-91881cf3c037 failed all three attempts at scene 5 caption-alignment INVALID_CUES. Raw Whisper output on existing 7027ms audio d70a1fb0-4c1e-49b6-ba37-eb4f8641703a confirmed zero-duration word at 4440ms. Fix merges nonempty exact-boundary fragments into preceding cue, retains strict final validation, adds three regression tests. Maintainer confirmed real retry success on 2026-11-30: all six scenes prepared, feedback word preserved, measured review displayed, synchronized preview played. 60s target yielded 44s. Caption fingerprint changes, speech unchanged. Across three briefs, 0/3 within tolerance (12.9/15, 37.63/30, 44/60); actionable warnings verified for 15/30, 60s warning and post-fix regression explicitly confirmed in final acceptance.
- Completed: 2026-11-30.
- Final acceptance: Maintainer confirmed all 323 tests/41 files, format/lint/typecheck/build/API regression and explicit short-duration warning for the 60s project. All three production briefs satisfy the warning-or-tolerance acceptance rule; none meet the tolerance numerically. Whisper regression recovered all six scenes and retained the boundary word. Follow-up FP-049 tracks accuracy; no claim of precise duration.

#### [x] FP-027 — Embed Remotion Player and timeline preview
- Depends on: FP-026, FP-014.
- Use the same manifest, assets and scene registry as the renderer. Add play/pause, seeking, scene navigation, current-frame display and appropriate aspect-ratio sizing.
- Acceptance: preview shows the approved scene order, audio and caption timing; representative frames match exported frames within reasonable renderer tolerances.
- Initial implementation: browser-only Remotion Player reuses MasterComposition with same-origin verified narration asset routes; native controls, seeking, frame display and scene navigation. Studio dependency @remotion/player pinned to the renderer version 4.0.547. Lockfile committed and workspace formatting/lint/typecheck/build/API verification passed at b660e5a (290 tests/37 files). Duplicate sibling React keys corrected at 61a986b and integrated at b660e5a. User confirmed all nine browser acceptance checks: opens without console errors, animations, audible narration, subtitle synchronization, correct scene order, play/pause, seeking, scene navigation and fullscreen. Maintainer confirmed preview/export frame comparison works on 2026-11-29; manual acceptance recorded, no quantitative pixel-difference report supplied. FP-026 implemented.
- Completed: 2026-11-30.
- Final acceptance: Manual preview acceptance and representative frame comparison previously confirmed; 60s synchronized preview also confirmed on 2026-11-30. No quantitative pixel-difference report.

#### [x] FP-028 — Support landscape and portrait layouts
- Depends on: FP-007, FP-027.
- Implement responsive scene layout rules and safe text areas for 1920x1080 and 1080x1920. Reflow visual elements rather than stretching landscape output.
- Acceptance: all MVP scene types pass representative layout checks in both formats, including long text and captions.
- Implementation: shared caption band and uniform visual scaling; deterministic text fitting for long titles, typography, diagram and figure labels; portrait horizontal diagrams reflow vertically; chart margins and axis labels adapt. Added eight layout tests and render:layouts still-image smoke for all five scene types in both orientations. At 54df7d5 all workspace checks and API regression passed (298 tests/38 files); all ten real Remotion stills rendered. Visual review of supplied PNGs: typography and diagrams pass in both orientations; stick figures pass with portrait sizing refinement; four chart stills fail readability due to tiny axis labels. Corrective slice: fixed 20-unit multiline horizontal axis descriptions, dynamic plot margins, tighter portrait figure viewport, four regression tests. Corrected chart and portrait figure stills supplied by maintainer and visually accepted; all ten representative layouts accepted across both iterations. Formatting synchronized at 66785d9; 302 tests/38 files subsequently confirmed at a040ddf. Maintainer confirmed responsive layouts work on 2026-11-29; earlier revision 8 playback and subtitle synchronization verified. Manual acceptance recorded; narrated portrait evidence subsequently supplied.
- Completed: 2026-11-30.
- Final acceptance: All ten representative layout stills previously accepted; real portrait export 5318ed1e-ea4e-4f95-9dc8-92707b6d4055 at 1080x1920, 12.9s, 710645 bytes, playback and downloads confirmed on 2026-11-30.

#### [x] FP-046 — Containerize studio and render worker
- Depends on: FP-022, FP-023, FP-029, FP-045.
- Add multi-stage Dockerfiles and Compose services for studio and worker using pinned runtimes, non-root execution where practical, service DNS db:5432, a shared media volume, database health dependency and safe environment settings.
- Include compatible Chromium and FFmpeg in the worker; define graceful shutdown, resource limits and an explicit migration step. Bind studio port to loopback. Document native Ollama connectivity.
- Acceptance: Compose builds and starts actual services, migrations succeed, studio and worker share assets, a real video renders in the worker, and data survives restart.
- Started: 2026-11-29.
- Branch: main.
- Current progress: opt-in app profile for container Studio, separate worker build profile, multi-stage Dockerfile, pinned Node/pnpm, non-root runtime, loopback port, existing database and shared data bind mount, explicit migration and deployment instructions. Worker image includes Linux media runtimes and Chromium; production worker operational.
- Slice 1 verified at 0566358: Studio image built in 124.9s, migration applied none, container started, 8/10 diagnostics OK (DB, native Ollama/model, FFmpeg/FFprobe, writable storage; Kokoro/Whisper expected unavailable). Existing project playback/browser evidence pending.
- Slice 2 verified at fe1c851: 306 tests/39 files and workspace/API checks passed; both images built in 179.4s; worker Kokoro import and Whisper help executed; Studio 10/10 health ready, PostgreSQL and Studio healthy. Read-only models accessible; actual synthesis/alignment not yet tested.
- Slice 3 worker image built in 154.3s; Chromium 156.0.8078.114; real Linux ARM64 smoke passed (3871ms audio, 24kHz, synthesis 2575ms, alignment 1122ms, one exact cue 0–3800ms). Worker started and logged Workflow worker ready. Browser project list rejected by local API guard; corrective slice permits only exact internal wildcard URL in explicit Compose mode, still requires loopback Host and same-origin policy. Regression and real HTTP verification passed (306 tests/39 files, containerLocalGuard true, existing projects returned). Production voice preview then failed: speechFingerprint still used native Python path. Fix applies KOKORO_PYTHON_PATH to fingerprinting; expanded container smoke checks both fingerprints and actual Heart 1.15 preview narration. Verified at 762a8e9: 306 tests/39 files, workspace and API regression passed; Linux ARM64 fingerprint smoke passed (Heart 1.15x, 5461ms audio, synthesis 2873ms, alignment 1191ms). Real API voice-preview job aa9df4a0-ffb2-4cbe-94fa-e09d8ac736d0 completed on attempt 1 with cache miss and asset 7f562e19-e45f-49a5-b415-5e75abc752ac; HTTP retrieval and FFprobe verified PCM 24kHz mono, 5.460625s. Maintainer confirmed Studio voice preview and all eight production checks on 2026-11-30: media preparation, all scene narration, Remotion preview, subtitle sync, MP4 rendering/playback, MP4/SRT/VTT downloads and render history.
- Completed: 2026-11-30.
- Final acceptance: real container render job ecac4811-aaf1-4d1c-a16f-9feb6c7b4d47 completed on attempt 1, revision 9, manifest 07e7acbd-0967-4fab-9c79-9df41991a037, export c81c0db9-cf96-4531-b74e-605134301504, 1920x1080, 35.166667s, 2002581 bytes, elapsed job time 86.485s. Full Compose down/up without volume deletion passed, all ten diagnostics ready, worker ready, both revision 8 and 9 exports returned by history. Maintainer confirmed all four post-restart browser checks: projects/revisions accessible, narration playable, revision 9 MP4 playable, MP4/SRT/VTT downloads work. Additional stop/start cycle passed.
- Evidence: Dockerfile, compose.yaml, docs/container-deployment.md, apps/worker/src/container-media-smoke.ts; 306 tests/39 files, workspace checks and API regression at 762a8e9. No new application code in closure.
- Limits: actual portrait export and browser render cancellation/retry remain FP-029 acceptance items; FP-029 dependency was not formally closed before this task, but FP-046's own acceptance is satisfied. Browser package and Python transitive dependencies are not independently hash-pinned. Performance comparison is not controlled.

This section contains only verified work. Completed implementation tasks must be moved here, not copied. Keep their original ID, scope and acceptance criteria plus evidence.

#### [x] FP-026 — Build media preparation and caption editing UI
- Depends on: FP-025, FP-019, FP-013, FP-020.
- Expose voice selection, per-scene audio preview, caption editing, regeneration and progress. Surface missing models and provider errors.
- Acceptance: approve a storyboard, prepare media, edit captions and regenerate only affected media from the studio.
- Started: 2026-11-28.
- Branch: main.
- Current progress: Slice 1 verified at 2643ae2: 271 tests/30 files, all workspace and API checks, browser duplicate-panel fix, real revision c3fbfc92-1ccf-4003-9f6d-fe030d6e07dd media job 0f187d8a-9fae-43d2-b475-82a9fa260dba completed attempt 1, manifest cefa2822-fe75-4e80-ba35-87dd95a3bdce, 3 audio scenes audible, 13 cues, 35.17s timeline. Slice 2a adds immutable job-level voice/speed selection, safe readback, retry settings and validation; workspace checks and API verified at 18024aa (275 tests/31 files); real revision 5 completed with Sarah/1 and new manifest d59efc6b-8c89-440e-b2a0-cc5a2ed5233c; revision 3 stored manifest hash unchanged. Slice 2b prerequisite diagnostics verified at 3c34895 (276 tests/32 files, format/lint/typecheck/build, API smoke, real health API 10 checks ready, HTTP 200). Slice 2c verified at 9465c88: 277 tests/33 files, workspace and API smoke passed; migration 009 available, real revision 6 job a35b733c-90d1-4a6d-a5cb-fe86027da23d completed Heart/1.05, asset 3f589afa-7c87-4f01-91c3-304d39ed5ec1, FFprobe 24 kHz mono PCM 5.792 s, historical stored hash unchanged. Slice 2d verified at c5b04cf: 279 tests/33 files, all workspace and API checks, migration 010 applied to both databases and idempotent; revision 6 real worker 3 misses/2 hits, distinct voice/speed assets, cancelled job without asset, browser recovery API verified; browser checklist not independently confirmed, historical manifest hash unchanged. Slice 3a verified at 338b0ee: 280 tests/34 files, workspace/API passed, revision 7 text and timing edits created successor manifests ea86e8cc and eb8b4d2c while original 9dbd56a1 remained; user confirmed correction and browser reload persistence. Slice 3b verified at 8de35e1 (285 tests/35 files, all workspace and API checks; user confirmed add/delete/split/save/reload). Slice 4a durable selected-scene narration/caption regeneration, migration 011, API and Studio controls implemented; screenshots show caption job completed and narration job running, user reports audio still uses approved script (expected). Slice 4b integrated and verified at 1cb7d16 (285 tests/35 files, workspace and API checks including regeneration submission/cancellation/isolation); screenshot confirms new labels/source script and real narration regeneration completed 100%. Real revision 7 snapshot isolation verified 2026-11-29: six completed regeneration jobs (four narration, two captions), six matching output manifests attributed using PostgreSQL xmin and atomic completion/publication code; all 12 unaffected scene records identical excluding startFrame, all 18 approved scripts unchanged, both caption-only targets retain audio and duration, all four narration targets replace audio. Revision 7 retains 16 historical snapshots plus current bb59f65d-221b-4235-a434-ba8984b2ecb3. Original revision 3 stored SHA-256 remains 70e2bb202cd9bb82523b9850571a215d74f93d09fe87deee9b506acfb412ed39; checksum readback is not independent rehashing. Real queued cancellation verified: job a6bce358-138f-4302-b989-809fa4eee20e targeting seg002 cancelled at attempt 0/progress 0, current manifest bb59f65d-221b-4235-a434-ba8984b2ecb3 unchanged. Subsequent seg003 narration job b74a34b4 completed at attempt 1/progress 100; same-scene resubmission not yet demonstrated. Real non-default production narration settings verified: revision 8 job 40c5b57c-8dcc-4fdd-8324-e65f8fa0defa completed attempt 1/progress 100 with af_sarah/1.15 and published e791d053-6289-4e85-9082-4c1d8e1e048e. Maintainer explicitly confirmed revision 8 voice preview persistence after browser reload, active media preparation continuation after reload, video playback at 1.15 speed and subtitle synchronization. Real running cancellation verified on revision 8: job 0c9cfa10 targeting seg001 cancelled at attempt 1/progress 10 with source 9b94799c-f435-4552-9681-04774458587a; subsequent seg003 job a634d75d completed attempt 1/progress 100 using the same source. Earlier seg003 job 308dad86 completed from initial revision 8 manifest. Final real acceptance verified: revision 8 seg001 job 6019e1c9 completed attempt 1/progress 100 and published manifest f7eea6ca-cf93-495f-bfd4-bd06d57a9415. Cancelled running job 0c9cfa10 and queued job a6bce358 have no manifest published in their completion/cancellation transactions (xmin join). Same-scene resubmission and cancellation publication isolation passed. FP-027 initial Player implementation started alongside remaining FP-026 acceptance, using current prepared snapshots.
- Completion: 2026-11-29. Stated Studio acceptance criteria satisfied by real approval, preparation, caption edits and selective regeneration with database isolation evidence. Historical stored hash comparison is not independent rehashing. Generic preparation-stage running cancellation/retry was exercised by earlier API regression, not separately repeated through the browser; real queued/running regeneration cancellation and resubmission were verified. Latest responsive-layout 302-test output remains a separate FP-028 check.

#### [x] FP-000 — Establish repository and architecture documentation
- Scope: create public repository, initial MIT license, gitignore and architectural README.
- Acceptance: repository contains `.gitignore`, `LICENSE` and `README.md`; architecture describes the proposed local-first workflow, scene contracts and roadmap.
- Verified evidence: repository contents and README inspected; README commit [46c1989](https://github.com/sinariazi/framepilot/commit/46c1989dc6c29a0ce484c22a041d0bce68fe9ca3).
- Completion: verified 2026-11-28.
- Note: documentation only; no runnable application or application tests exist at this stage.

#### [x] FP-044 — Add initial Docker Compose infrastructure configuration
- Scope: add local PostgreSQL service, persistent named volume, loopback port binding, healthcheck, environment template and Docker build exclusions; align README and tracker.
- Acceptance: configuration files exist, contain no real credentials, and document database connection and persistence.
- Verification: static configuration review; runtime verification was tracked separately in FP-045 and has since passed on the maintainer's Mac.
- Completion: 2026-11-28.
- Limitations: only database service configured; application containers and migrations are future work.

#### [x] FP-045 — Verify local PostgreSQL in Docker Compose
- Depends on: FP-044.
- Set matching passwords in .env, validate Compose, start db, check health and run an authenticated SELECT 1.
- Create a temporary persistence-test table, stop and recreate the container without removing the volume, verify the table remains, then clean it up.
- Acceptance: actual Compose validation, healthy database, authenticated SQL and persistence checks pass. Record commands and results; static review does not count.
- Completed: 2026-11-28 (local verification reported by maintainer).
- Evidence: Docker 29.7.2, Compose v5.5.0, PostgreSQL 16.16 (aarch64) on macOS. Compose configuration validated; database container reported healthy with loopback port 5433 mapped to 5432.
- Verification: authenticated TCP query returned PostgreSQL version, database framepilot and user framepilot in the earlier output. Persistence test returned CREATE TABLE and INSERT 0 1; docker compose down removed container/network, docker compose up -d --wait db recreated a healthy container; SELECT returned the original test record; DROP TABLE succeeded; final docker compose ps reported healthy.
- Limitations: a later interactive authenticated query displayed a generic Compose diagnostic without the SQL result; earlier authenticated query output verified connectivity. Host-side application connection via DATABASE_URL, migrations and studio/worker containers remain future tasks. No credentials recorded.

#### [x] FP-001 — Initialize the workspace
- Depends on: FP-000, FP-044.
- Create a TypeScript workspace with `apps/studio`, `apps/worker` and only the packages needed for the first vertical slice. Use a pinned package manager and supported Node.js LTS version; record choices and commit the lockfile.
- Configure shared TypeScript settings, formatting, linting, test runner and workspace scripts for development, build, typecheck and tests.
- Configure gitignore for environment files, local databases, temporary assets, output videos and model files.
- Acceptance: a clean clone installs from the lockfile, starter checks pass, and README documents exact commands.
- Completed: 2026-11-28; maintainer verified locally and pushed [b357a3f](https://github.com/sinariazi/framepilot/commit/b357a3f35c487295e23b4e8aeb3ce0ae3770d3f6).
- Evidence: Node 22.15.1, pnpm 11.29.0, lockfile generated and frozen install passed. Formatting, lint, typecheck, Vitest (1 test), studio/worker builds passed; worker smoke output and browser screenshot confirmed startup. Vitest config renamed to .mts and test rerun without the ESM warning. Lockfile and config changes pushed; working tree clean.
- Limitations: verified on the maintainer's existing checkout, not an independently cloned checkout; the frozen install and versioned lockfile support reproducibility. Node type stripping emits an experimental warning. ESLint 9 deprecation noted. No production features implemented by this task.

#### [x] FP-002 — Local configuration and runtime diagnostics
- Depends on: FP-001.
- Define typed configuration for DATABASE_URL, Ollama URL/model, data directory, media tools, render concurrency and timeouts.
- Provide safe defaults, an example environment file, startup validation and diagnostics for PostgreSQL, Ollama, FFmpeg/ffprobe and later optional providers.
- Acceptance: invalid settings fail with actionable messages; missing optional dependencies are reported without preventing unrelated features.
- Completed: 2026-11-28. Verified source and updated lockfile pushed in [6c519cc](https://github.com/sinariazi/framepilot/commit/6c519cc22c118a51b2d3e704cf79a43b33cda7a5).
- Evidence: formatting, lint, all three typechecks, 13 unit tests and production build passed after fixing environment typing and TypeScript extension imports. Browser dashboard and health API reported eight successful checks. Actual database outage/recovery and missing FFmpeg returned degraded status with other services healthy; invalid render concurrency returned HTTP 503 and actionable validation error; normal restart restored ready state. No credentials exposed in shared outputs; .env ignored.
- Limitations: Turbopack dynamic filesystem tracing warnings remain; resolve before containerizing. Concurrency values are configuration only, not scheduler enforcement. Resource checks are OS snapshots, not guarantees of available memory. Hardware: 16 GiB ARM64 Mac, FFmpeg/ffprobe 9.1, Qwen3 4B installed and real Ollama HTTP inference successful; reasoning text appeared despite think=false, to investigate in FP-004.

#### [x] FP-003 — Define storyboard and domain contracts
- Depends on: FP-001.
- Create versioned Zod schemas for creative briefs, themes, scene variants, storyboards, assets, captions, video manifests, project revisions and job inputs as needed.
- Use discriminated unions for supported scene types and JSON Schema for LLM output. Specify duration limits, format limits, stable IDs and schema evolution rules.
- Acceptance: example storyboard validates; malformed, duplicate-ID, unsupported scene and excessive-size inputs fail; schema fixtures are tested.
- Completed: 2026-11-28. Verified source and lockfile in [dbeebbb](https://github.com/sinariazi/framepilot/commit/dbeebbbf5fecaf057a4f80618a05af2f3b07a3b9).
- Evidence: installation and frozen lockfile passed; format, lint, all four package typechecks, 36 tests including 23 domain contract tests, and production build passed on ARM64 macOS. Corrected manifest fixture typing. Example storyboard validates; malformed, duplicate IDs, unsupported types, excessive inputs, invalid manifest/caption references rejected. Structural JSON Schema export tested.
- Limits: Ollama compatibility is FP-004; rendering components, persistence and immutable revision enforcement remain future tasks.

#### [x] FP-004 — Implement the Ollama provider
- Depends on: FP-002, FP-003.
- Implement typed chat and model discovery adapters using the local Ollama HTTP API, schema-constrained output, abort signals, timeouts and explicit model selection.
- Handle unavailable server, missing model, malformed JSON and failed generation. Do not silently switch to a paid cloud service.
- Acceptance: mocked failure tests pass and a real installed Ollama model returns a schema-valid sample result. Document the tested model and hardware constraints.
- Completed: 2026-11-28. Verified code and lockfile in [d9cb8cf](https://github.com/sinariazi/framepilot/commit/d9cb8cf0f1b50ee156e8b2994056f1949cb5a3ec).
- Evidence: dependency/frozen install, format/lint/typecheck/build and 56 tests (20 provider tests) passed. Real Qwen3 4B smoke passed ScriptSchema, two English segments, one attempt, 6529 ms elapsed, 2315 ms model load, 302 prompt tokens, 113 output tokens, 35.54 tokens/s, no reasoning removal required. ollama ps empty after test. Apple Silicon 16 GiB Mac, native Ollama 0.40.18, model 2.5 GB. Post-test memory free percentage 52%, swap used 3006.88 MiB. This is one short test, not a sustained workload benchmark.
- Limitations: complex multi-scene generation and semantic repair are FP-005; scheduler resource enforcement remains future work.

#### [x] FP-005 — Generate scripts and storyboards
- Depends on: FP-003, FP-004.
- Build versioned prompts for brief-to-script and script-to-scene planning, including audience, tone, target duration and allowed scene types.
- Validate semantic constraints, bound repair attempts and provide useful validation errors; allow editorial review before media preparation.
- Treat prompts and model responses as untrusted data. No arbitrary generated code execution.
- Acceptance: generate a coherent multi-scene storyboard from a sample topic using real Ollama; unsupported or invalid results are rejected or repaired within defined limits.
- Completed: 2026-11-28. Verified source in [20135fc](https://github.com/sinariazi/framepilot/commit/20135fc899ab40289a834270fdea1659d8878b51).
- Evidence: frozen install, format, lint, typecheck, build and all 68 tests (12 creative tests) passed after exporting findWorkspaceRoot. Actual Qwen3 4B 30-second brief produced a review draft with three unique ordered scenes (typography, stick figure, line chart), preserved narration, durations 10.3/11.3/8.4 s, one attempt each. Script 10.519 s, visuals 12.703 s, no reasoning removal; ollama ps empty. Real creative output meets initial structural acceptance.
- Quality limitations: estimated narration 42 s for 30 s request; chart linear despite compounding narrative and not explicitly illustrative; plant watering exceeds current character props. Track duration and visual quality in FP-047/048; not claimed production-ready. Long-form generation and graphical review remain future work.

#### [x] FP-006 — Initialize Remotion compositions
- Depends on: FP-001, FP-003.
- Register a master composition with configurable dimensions, FPS, duration and manifest input props.
- Implement theme tokens, deterministic frame-based animation utilities, safe layout bounds and shared scene props.
- Acceptance: Remotion preview opens and a fixture composition renders locally to a playable short MP4; dimensions and FPS are verified.
- Completed: 2026-11-28. Verified source and lockfile in [39eab06](https://github.com/sinariazi/framepilot/commit/39eab06edd5584c4a29f7b1076cab94f97c77ee8).
- Evidence: frozen install, format/lint/typecheck/build, 80 tests passed after headline sizing correction. Remotion Studio opened and displayed the correct 1920x1080, 30 fps, three-second composition. Actual H.264 landscape export played and ffprobe confirmed 90 frames, 3.000000 s, 1920x1080, 30 fps; rendering 4648 ms, encoding 861 ms, file 127.2 kB. Native ARM64 Chromium download and bundle succeeded. Portrait export succeeded (2547 ms render, 193 ms encode, 119.3 kB); actual portrait ffprobe and playback not supplied.
- Limits: optional portrait metadata/playback pending; Studio cannot save imported defaultProps, preview/CLI export worked. Asset-free silent fixture only. Full registry and timeline are FP-007/008.

#### [x] FP-007 — Build the initial animation registry
- Depends on: FP-006.
- Implement trusted React/SVG components for kinetic typography, stick-figure characters, animated diagrams and line/bar charts.
- Add reusable poses, expressions, movement primitives, labels and simple transitions. Keep all animation driven by the current frame, validated props and explicit seeds where needed.
- Acceptance: every scene type renders independently, respects frame boundaries and accepts only its typed props; representative render fixtures exist.
- Completed: 2026-11-28. Verified source in [178db71](https://github.com/sinariazi/framepilot/commit/178db7185d67d96b242b62020f58abcefa7f9832).
- Evidence: frozen install, format/lint/typecheck/build, all 96 tests (16 registry tests) passed. All five standalone renders succeeded, each verified by ffprobe as H.264, 1920x1080, 30 fps, 60 frames, 2 seconds. User confirmed motion, diagram connections and chart animation. Frame render/encode ms: typography 3133/208, figure 3148/236, diagram 3130/173, line 3132/169, bar 3132/188. FP-006 portrait metadata also verified as H.264 1080x1920, 24 fps, 48 frames, 2 seconds; file opened.
- Limits: dense layouts, advanced character object interactions, comprehensive visual regression and sustained workload benchmarks remain future work.

#### [x] FP-008 — Compile a silent timeline
- Depends on: FP-003, FP-007.
- Convert estimated scene durations into integer frame boundaries, resolve transition overlap policy, and build a validated manifest.
- Test cumulative rounding, scene order, invalid durations and total duration.
- Acceptance: a multi-scene fixture renders in the correct order with no gaps or unintended overlaps; preview and export share one composition contract.
- Completed: 2026-11-28. Verified source and lockfile in [649aeb0](https://github.com/sinariazi/framepilot/commit/649aeb05f3ce9374e6a88930be43c84439e166ec).
- Evidence: frozen install, format/lint/typecheck/build, 114 tests passed (16 timeline, 2 composition tests) after JSON import attributes correction. Remotion Studio launched and built. Real FramePilotTimeline fixture exported H.264 1920x1080, 30 fps, 930 frames, 31.000000 s; 1823 ms bundle, 46694 ms frame render, 1768 ms encode, 934.8 kB. User confirmed clean playback. All frames assigned exactly once in tests; fixture uses the same master composition as preview/export.
- Limits: hand-authored fixture, estimated timing and silent output; audio-first timeline later. Crossfades not implemented.

#### [x] FP-009 — Build the first end-to-end CLI
- Depends on: FP-005, FP-008.
- Add documented commands to generate a storyboard, validate/edit JSON and render an MP4 using local Remotion.
- Store intermediate artifacts under ignored local directories. Record errors and basic timing.
- Acceptance: a real topic produces a reviewed, 30–60 second silent video using Ollama and Remotion; verify playback and media metadata with ffprobe.
- **M1 gate:** Real Ollama-to-MP4 demonstration; retain a small reproducible fixture and verification notes.
- Completed: 2026-11-28. Verified source and lockfile in [0d0745b](https://github.com/sinariazi/framepilot/commit/0d0745b0585a485d395d0cf381bbef72a134243f).
- Evidence: frozen install, format/lint/typecheck/build, all 124 tests passed. Real qwen3:4b generation 30150 ms (script 2 attempts, visual plan 1), three scenes, narration estimate 35.5 s vs 30 s target. Generated all-typography draft manually reviewed and edited into typography/diagram/stick figure; validation 4 ms, 900 frames. Explicit CLI approval, real Remotion render 50107 ms, full render/verify 50179 ms, 480.5 kB. FFprobe confirmed one H.264 video stream, 1920x1080, 30 fps, 900 frames, 30.000000 s. Final video opened; user proceeded with commit per playback instruction (implicit playback confirmation, no separate visual-quality report). Ollama ps empty. Example brief and documented edit reproduce workflow, not exact AI output.
- Limits: visual diversity required human editing and narration estimate +18.3%; FP-047/048 track improvements. No narration/captions yet. M1 technical gate passed.

#### [x] FP-010 — Define media provider interfaces and asset storage
- Depends on: FP-003, FP-009.
- Define replaceable TTS, caption/alignment and optional image-provider contracts. Implement safe asset IDs, local file resolution and metadata for hashes, format, dimensions, duration and provenance.
- Reject path traversal, unsafe media paths and unapproved remote URLs. Use temporary files and atomic writes.
- Acceptance: media fixtures resolve by ID; invalid paths and missing assets fail safely.
- Completed: 2026-11-28. Verified source and lockfile in [7779e99](https://github.com/sinariazi/framepilot/commit/7779e99fcf01bcec768d1aad486936e84c50f3a9).
- Evidence: frozen install, format/lint/typecheck/build, 147 tests (23 media repository tests) passed after DOM lib configuration correction. Real asset smoke stored/reopened 8044-byte WAV, verified SHA-256, rejected traversal, remote URL and missing ID. Independent ffprobe confirmed pcm_s16le, 16000 Hz, mono, 0.250000 s. Local assets and .env ignored.
- Limits: signature and metadata checks are not full decoding; bounded 64 MiB in-memory assets, no deduplication or crash recovery yet.

#### [x] FP-011 — Integrate local text-to-speech
- Depends on: FP-010.
- Select and document an initial Kokoro or Piper runtime and a suitable licensed voice. Implement synthesis per scene, voice/speed settings, cancellation and clear errors.
- Do not require paid TTS or voice cloning.
- Acceptance: real local synthesis produces valid audio files for multiple scenes; a user can change narration and regenerate the affected scene.
- Completed: 2026-11-28. Verified source in [98d6cb0](https://github.com/sinariazi/framepilot/commit/98d6cb0a770233bd4736e00f5c3ea37cd150f415).
- Evidence: frozen install, format/lint/typecheck/build, 157 tests passed. Python 3.12.16, eSpeak NG 1.52.0, ONNX Runtime 1.32.0. Kokoro wrapper 0.4.9 failed with int32/float model input mismatch; 0.6.1 resolved it, pinned in requirements/docs, pip check passed. Actual CPU synthesis habit1 Sarah 1x 11635 ms audio / 3027 ms processing, habit2 Sarah 1x 9002 ms / 2807 ms. Independent ffprobe pcm_s16le 24000 Hz mono, 11.634625 s and 9.001958 s. Edited habit1 narration and regenerated Heart 1.1x, new hash and asset, 9024 ms / 2726 ms; habit2 record SHA-256 unchanged. User confirmed playback successful. Models, environment and audio ignored; working tree clean.
- Limits: English only, transitive Python deps not locked; offline operation and integration into video not yet verified.

#### [x] FP-012 — Implement FFmpeg / ffprobe media utilities
- Depends on: FP-002, FP-010.
- Use argument-array subprocess calls, not interpolated shell commands. Inspect media, normalize audio format/sample rate as needed, measure durations, and handle process failure and cancellation.
- Acceptance: fixture audio and video metadata is measured correctly; malformed media and failed subprocesses are handled without reporting false success.
- Completed: 2026-11-28. Verified source in [468c7ab](https://github.com/sinariazi/framepilot/commit/468c7abffe0c1bc1c8df5c011a7684aafc3b1de9).
- Evidence: frozen install, format/lint/typecheck/build, 167 tests passed. Real fixture probe 16 kHz mono 250 ms, resampled 24 kHz/6000 samples; H.264 silent 1920x1080 30 fps 30 s probe. Normalized real narration at 24 kHz mono PCM with peaks 23198 (~-3 dBFS), 216559 and 216047 samples; combined exactly 432606 samples. Independent ffprobe 18.025250 s. Malformed media and missing executable rejected. Playback invoked but interrupted by Ctrl+C; complete auditory review unconfirmed. Technical acceptance met; clean push verified and local data ignored.
- Limits: peak normalization, not LUFS matching; 64 MiB bound, no full video decode or durable scheduler.

#### [x] FP-013 — Add caption timing and alignment
- Depends on: FP-011, FP-012.
- Prefer reliable TTS timing metadata when available; otherwise integrate local transcription/alignment (e.g., Whisper) behind an adapter.
- Define caption cues with scene-relative timings, validate ordering and bounds, and support editable text and SRT/VTT serialization.
- Acceptance: a real narration sample yields usable synchronized captions; cues remain within audio duration and can be corrected manually.
- Completed: 2026-11-28. Verified source in [9b378b1](https://github.com/sinariazi/framepilot/commit/9b378b162aaf191fe7dbafd12e865ad1c2ce80df).
- Evidence: frozen install, format/lint/typecheck/build, 177 tests passed. whisper.cpp 1.9.6 with base.en 141 MiB model, actual habit1 3 cues (0–2560–6360–8940 ms, 9024 ms audio) in 6488 ms and habit2 3 cues (0–4280–7440–9000 ms, 9002 ms audio) in 461 ms. Scene1 text matched narration; corrected scene2 “Patients” to “Patience” manually, exported SRT/VTT with unchanged timings. Real invalid 10000 ms end rejected and valid record restored. Clean commit/push, models/assets ignored. Precise audiovisual review remains FP-015.
- Limits: approximate segment timings, English only, transcription errors require review; Homebrew version not pinned.

#### [x] FP-014 — Compile the audio-first timeline
- Depends on: FP-008, FP-011, FP-012, FP-013.
- Replace estimated scene lengths with measured narration lengths and explicit pauses. Define transitions so speech is not unintentionally clipped or overlapped.
- Convert timing consistently into frame offsets and caption boundaries. Validate the resulting immutable render manifest.
- Acceptance: multiple scenes have correct start/end frames; captions and narration align; rounding does not accumulate across a long fixture.
- Completed: 2026-11-28. Verified source in [1a37187](https://github.com/sinariazi/framepilot/commit/1a371878e44a32e884903d7c3ea0d956c616de54).
- Evidence: frozen install, all workspace checks and 189 tests passed (including 120-scene rounding at 24/30/60 fps). Real habit3 narration 7967 ms, 2563 ms synthesis and 539 ms caption generation; corrected “choice is” to “choices” against transcript. Real timeline 30 fps: frames 0–279, 279–556, 556–796 with pauses, 26.533333 s; deterministic repeat hash matched. Zero requested pause 782 frames, 26.066667 s, all narration fits. Corrected caption changed hash to 6a02d54961b14381176f6f9c3958beaf28f9de18f792754a49cf164848d48292, preserved 796 frames. Deliberately stale audio SHA rejected, valid caption restored, clean push.
- Limits: frame quantization adds bounded padding; actual rendered AV sync remains FP-015.

#### [x] FP-015 — Render a narrated video
- Depends on: FP-014.
- Integrate audio sequences and caption layers into the master composition, then render with Remotion and validate the final media.
- Provide optional captions as sidecar files and an explicit burned-in caption option.
- Acceptance: real local pipeline renders a 60–90 second educational video with audible narration, synchronized visuals and readable captions; inspect playback and ffprobe metadata.
- **M2 gate:** A complete locally generated narrated video without a paid cloud AI API.
- Completed: 2026-11-28. Verified source [4c26df9](https://github.com/sinariazi/framepilot/commit/4c26df9764f311ac051c1a083dcdcbf9780b1187).
- Evidence: all workspace checks, 199 tests/18 files passed; 26.533 s habits-demo smoke (796 frames, AAC, 45.637 s render) and six playback checks passed. Real Ollama generated m2-acceptance after one failed script attempt; original estimate 107 s and all typography required editorial revision to 148 whitespace-separated words, 3 typography/3 diagrams/2 stick figures. Real Kokoro af_sarah at speed 1, 8 WAVs, Whisper 22 cues, corrected 321 spelling. Audio-first manifest SHA-256 85aab550f483fc20cdd40421ba9f7809a70896fcb33a3086517fcaaf98c776ba, 1848 frames, 61.600 s at 30 fps with 250 ms pause targets. Remotion concurrency 1, 100729 ms elapsed, 3.6 MB; ffprobe one H.264 1920x1080 stream, one AAC 48000 Hz stereo stream, both start 0, audio/container 61.611 s; decoded peak -6.4 dBFS. User confirmed all six playback criteria, clean push. M2 gate passed without paid cloud AI API.
- Limits: editorial intervention required (FP-047/048); global SRT/VTT emitted in burned-in mode, sidecar-only mode unit-tested but not separately rendered; original speech levels retained, no automatic normalization, simple caption layout. Runtime output not committed.

#### [x] FP-016 — Implement PostgreSQL persistence
- Depends on: FP-001, FP-003, FP-010, FP-045.
- Choose a PostgreSQL driver/ORM and migration strategy (Prisma is a candidate). Use DATABASE_URL, connection pooling and a separate test database. Create repositories for projects, revisions, assets, jobs and exports.
- Define foreign keys, transactional updates, timestamps and indexes. Keep media blobs on disk rather than in PostgreSQL.
- Acceptance: migrations initialize a clean database; create/read/update and transactional failure tests pass; data persists across restarts.
- Completed: 2026-11-28. Verified source [e7310e6](https://github.com/sinariazi/framepilot/commit/e7310e64677d8b8819f460536094c2449dfa6949).
- Evidence: frozen install, formatting/lint/typecheck/build, 201 tests in 19 files passed. Real framepilot_test migration [1], repeat []; transactional create/read all five entities, draft and title updates, failed FK rollback, cross-project FK, duplicate revision and status conflict verified. Restarted PostgreSQL, db:check returned persisted for project fa4410f8-d38c-4a89-94c0-a377cc67cc68 and revision edf14756-f719-45a7-b755-c3ad0a88a26d (project, revision, job and export re-read). Main database migrated [1], repeat [], six expected tables listed. Clean push.
- Limits: test asset/export metadata synthetic; not a rendered file or worker integration. Separate post-restart asset read not performed. CLI projects not imported. Lifecycle/queue/orchestration remain FP-017/018/019.

#### [x] FP-017 — Implement project revision lifecycle
- Depends on: FP-016, FP-014.
- Support project creation, mutable drafts, immutable approved revisions and frozen manifests for rendering. Track model, prompt and component versions where available.
- Edits create or update drafts without changing an in-flight approved revision.
- Acceptance: editing a draft cannot alter the manifest used by a running or historical export.
- Completed: 2026-11-28. Verified source [6e83542](https://github.com/sinariazi/framepilot/commit/6e83542b457bdefc8c08094f514b94974a01d9e8).
- Evidence: frozen install, formatting/lint/typecheck/build, 206 tests in 20 files. Real framepilot_test migration [2], repeat []; lifecycle smoke project 48956d69-a7d1-4df6-a45b-87d2acde9c8f, approved revision 8062c2e6-dbcf-48ed-80e8-61746423638b, draft 96d3cb4f-18a6-4011-bc84-96d17b0b3b57; manifest 6ccc0efd-ac06-4ec9-820d-fa155ccfe711 SHA-256 7dc1df20345ac14c3541eaec17b658aa74abf3c1a896a7538ca0103fc4f2a51c. Concurrent edit/stale approval, immutable approved/snapshot, running job and historical export isolation, provenance all true. FP-016 regression smoke and legacy db:check passed. Main migration [2], repeat [], seven expected tables. Clean push.
- Limits: real database, synthetic manifest/job/export metadata, no actual concurrent renderer. Media bytes and stage orchestration deferred to FP-019/021. Legacy FP-016 jobs without snapshots remain readable only.

#### [x] FP-018 — Build durable job queue and worker
- Depends on: FP-016.
- Implement persisted generation, media-preparation and render jobs with PostgreSQL transactional claims (e.g. FOR UPDATE SKIP LOCKED), leases, heartbeats, progress, attempts and terminal states.
- Run the worker separately from the interactive HTTP request lifecycle. Limit concurrency and recover stale claims after restart. Default to one shared heavy-workload slot on 16 GiB machines so inference, synthesis and rendering do not compete for memory; validate actual resource needs in FP-033.
- Acceptance: a job survives restart; duplicate workers do not claim the same valid lease; stale jobs recover; status changes are persisted.
- Completed: 2026-11-28. Verified source [4b55943](https://github.com/sinariazi/framepilot/commit/4b559430d159feab4af9634e0fcf783ece614cce).
- Evidence: frozen install, formatting/lint/typecheck/build, 211 tests in 21 files. Real test DB migration [3], repeat []; exclusive claims, global slot, heartbeat, stale token rejection, retry exhaustion, final expiry, queued cancellation passed. Worker subprocess SIGKILL after persisted progress and heartbeat; same job 582c3a38-88fd-466d-aad3-280376c76b29 recovered at attempt 2, progress 100. FP-016/017 regression and legacy db:check passed. Main migration [3], repeat [], jobs constraints/indexes inspected; clean push.
- Limits: synthetic processing handlers; lease fencing protects database ownership, not arbitrary external effects. Actual processing and cancellation in FP-019/021.

#### [x] FP-019 — Implement workflow orchestration
- Depends on: FP-015, FP-017, FP-018.
- Coordinate generation, validation, review, approval, media preparation, timeline compilation and export using explicit state transitions.
- Store intermediate artifacts and enforce prerequisites. Separate retryable failures from invalid input.
- Acceptance: a project follows the complete valid lifecycle; illegal transitions fail and a failed stage can be retried without discarding unrelated work.
- Completed: 2026-11-28. Verified source [1b0024d](https://github.com/sinariazi/framepilot/commit/1b0024d7abc061c9cbe9e4def2a90eeda5be3499).
- Evidence: frozen install, format/lint/typecheck/build, 213 tests in 22 files. Test migration [4] repeat []; illegal transitions, duplicate submission, atomic publication rollback, stage retry verified. Real workflow project b8bb72c0-de83-4d74-a8d3-3b4b459f265c revision 4530d5a1-6702-4573-a3d6-f98743dda56c: Ollama qwen3:4b generation attempt 1, edited version 3, approved version 4, real Kokoro/Whisper media attempt 1, three scenes/nine cues, frozen manifest e1dd53dc-f1cc-4856-9cca-0d8e2f7180bd SHA-256 6c13a8705a5d5cf75ca29e59d7d073eff432f33aadb2e7c2c051f10acd984548. Deliberate permanent render failure ab9ca0a6-8bf1-4bb5-ba58-5f8b84d5f9f5; retry 1a1420a1-c5ca-4cff-b9cb-1d57ec5c463a completed attempt 1 with unchanged generation/media job IDs, same manifest and 3 prepared scenes. Export ac465b7d-dcf7-431b-9535-72f9e991ec82: 8 files, 1.6 MiB MP4, H.264 1920x1080 30 fps 773 frames 25.766667 s, AAC 48 kHz stereo 25.771 s, peak -6.3 dBFS, render 44439 ms. Maintainer confirmed all six playback criteria. All five regression/readback commands passed (db:check with project ID); main migration [4], repeat [], ten tables total; clean push.
- Limits: human editorial corrections, duration targeting FP-047 and semantic quality FP-048; caption editing UI, active cancellation and orphan cleanup remain separate work.

#### [x] FP-020 — Add artifact caching and invalidation
- Depends on: FP-010, FP-017, FP-019.
- Hash normalized inputs, relevant provider/model versions, configuration and component versions. Verify cache files and rebuild missing or corrupt artifacts.
- Implement dependency-aware invalidation: narration edits invalidate that scene's audio/captions and affected timeline/export; unrelated media remain reusable.
- Acceptance: edit one scene and prove that unaffected assets are reused; changed input never produces a stale export.
- Completed: 2026-11-28. Verified source [6776e39](https://github.com/sinariazi/framepilot/commit/6776e39cf4118386767fbe33e249ac52e1588687).
- Evidence: frozen install, formatting/lint/typecheck/build, 218 tests in 23 files. Test migration [5], repeat []; project b8bb72c0-de83-4d74-a8d3-3b4b459f265c, revisions 2–6: initial 6 misses; each subsequent prepare had 4 hits and 2 misses, including one narration edit, corrupt cache record checksum, temporarily missing WAV and temporarily modified WAV. Unaffected speech IDs and captions reused; new speech IDs for affected scene; invalid DB record repaired. Historical WAVs restored to exact original SHA-256. Edited revision d6603f71-6543-46f7-970d-2a6e034992ff, manifest 5cc4e225-63b0-45a1-92c1-70da703a2c5c SHA-256 d14f11641b739742d81b39ce64b22c0cf7e5b14fb33a6cacd0a153e139455ae5; fresh export 34db5470-22a2-4a71-9a38-a09b5a5bf972, 837 frames/27.9 s, H.264 1080p30 AAC 48 kHz stereo, decoded peak -6.3 dBFS, render 47537 ms, ten caption cues and all four playback criteria confirmed. All eight historical export file hashes unchanged. Workflow, queue, lifecycle and database regressions passed; persistence readback project 22155e9a-5434-4ab4-a2e3-53bfe932c2c4; application migration [5], repeat [], eleven tables, clean push.
- Limits: cache scoped to project; fixed worker voice/speed; fingerprints do not cover every dynamically linked library; no cached final MP4 or LLM output. Retain referenced historical assets and exports; no automatic garbage collection yet. Missing historical bytes cannot be restored by allocating a new asset ID. Orphan cleanup and active cancellation remain FP-021.

#### [x] FP-021 — Harden rendering jobs and cancellation
- Depends on: FP-018, FP-019.
- Render an exact frozen revision; coordinate model release before heavy rendering when appropriate; enforce resource limits, bounded retries, process timeouts and cancellation. Clean up partial artifacts and verify successful output before completion.
- Persist structured logs, job timings, output metadata and errors. Redact sensitive configuration.
- Acceptance: simulated failures, worker restart and cancellation leave consistent state; real export produces a valid file and cancelled jobs never become completed.
- Completed: 2026-11-28. Verified source [41dc35b](https://github.com/sinariazi/framepilot/commit/41dc35b982a1e0ef0bf9067426bb3461bd6e075a).
- Evidence: frozen workspace checks, format/lint/typecheck/test/build passed; 232 tests in 25 files. Test migrations 006 and 007 applied separately and repeat migrations empty. Real test project b8bb72c0-de83-4d74-a8d3-3b4b459f265c, approved revision eb119ed8-8a02-41b3-923b-3eaf5c767a5e: running Remotion job cd929205-1e93-4416-a027-65f7b72e298c cancelled at 5% in 1.084 s, no export, terminal cancellation events, attempt a8ce5e3c-494c-4354-b16c-c44de2159af9 retired/cleaned and all three attempt paths absent. Real worker SIGKILL during job 68c9d285-85c5-41f8-8b7b-ba2ec9b40157, attempt 7995e76f-77e3-41f9-8f00-94a988b2535e: no matching worker/watchdog or attempt-specific process remained in observed process listing, no export before restart; abandoned staging recovered. LEASE_EXPIRED retry followed by attempt 2 completion, same job and frozen manifest e5626b0c-ef2f-4532-85ce-93236cd241e7. Export 199d7edb-710c-4e28-9ae6-dc445f2980c0 verified (eight hashes, H.264 1080p30, 837 frames/27.9 s, AAC stereo 48 kHz, peak -6.3 dBFS, 48065 ms). Both attempt records retired/cleaned, abandoned paths absent. Actual qwen3:4b release (3.2 GB reported by Ollama) verified before render job c88c8fe7-2470-445d-8a58-2714a88a47e7; export ccdef8c2-1ec9-4e1c-b44b-74075492a9cb verified, persisted modelRelease released, 773 frames/25.766667 s, H.264 1080p30, AAC stereo 48 kHz, peak -6.3 dBFS, 44191 ms. All eight historical export checksums unchanged after both renders. Application migrations [6,7], repeat []; final db:verify, db:verify-lifecycle, db:verify-workflow, verify:queue all returned verified.
- Limits: new exports were opened but subjective playback quality was not explicitly confirmed; technical validity established by full decode/probe and hash checks. POSIX process-group supervision does not guarantee cleanup of independently detached descendants; process listings were not an exhaustive Chromium audit. Disk checks are not hard quotas, model release is best effort, and reconciliation is not a power-loss durability guarantee. See docs/job-reliability.md.

#### [x] FP-022 — Implement the local application API
- Depends on: FP-017, FP-019, FP-021.
- Expose typed endpoints for projects, revisions, generation, approval, assets, preparation, export and job status/cancellation.
- Validate requests, use consistent error responses and restrict asset reads to the local workspace. Bind local services to loopback by default.
- Acceptance: integration tests cover successful lifecycle, invalid inputs, missing resources and illegal state transitions.
- **M3 gate:** Durable local project and export workflow demonstrated, including restart and recovery.
- Completed: 2026-11-28. Verified source [16fb17e](https://github.com/sinariazi/framepilot/commit/16fb17e23bb56898aeb6a5330be913f7b7cb840b).
- Evidence: all five API slices verified; strict typed project/revision/job/asset/export contracts, loopback and origin guard, optimistic edit versions, approval/fork, cancellation and retry, immutable manifests and verified file ranges. Handler regression at 3643e64 (local formatting) passed all assertions with project 28488ab7-4851-4182-8664-7526c578e420. Final format/lint/typecheck/test/build at 16fb17e passed (232 tests, 25 files). Real HTTP acceptance across resumed runs in framepilot_test: project 8c207793-7b59-4374-940a-8974fe306770, approved revision 88dc8ce8-3ebb-4d70-ae41-38007cb2c7f2 v4, cancelled generation 95b58a2f-eabf-498a-96b5-a8290a9407b2, completed generation 2493b727-a50d-48de-a807-1bff5301ad86 (qwen3:4b, 3 scenes, attempt 1), media a7112f07-a1cd-4797-8f29-89a7b87d129b and render 1464c10a-e0e7-44d5-bbe1-3ac0b3312a2f both completed attempt 1. Frozen manifest 8b240757-dcdf-4dc3-8aad-1f5df9e689b5 SHA-256 3bd5ce4c205b1ccfbee9c701bd391e4117432e89dd922b625d6d41e66557a7f8. Three real audio assets and all eight export files verified over HTTP; 206/416 passed, worker restarted before preparation, Next.js restarted and persisted export/manifest and MP4 hash reverified. Export b457b66e-322a-4ea1-85eb-a4bda0205ada H.264 1920x1080 at 30 fps, 814 frames/27.133333 s, AAC stereo 48 kHz, peak -6.8 dBFS, 46842 ms, MP4 1561255 bytes SHA-256 89ed235e16dec3fac28e6223f1f6b510d08e2e32923565326309bb4546c95c08. Independent export-info rechecked all eight files, all eight historical checksums unchanged. Maintainer confirmed audible narration, synchronized captions, correct animation display and complete playback. M3 gate passed together with real worker crash recovery evidence FP-021.
- Limits: acceptance passed across resumed runs after correcting an overly strict Content-Length assertion; no claim of a single uninterrupted run. API is local single-user, not authentication; file hashing per request has latency cost, asset reads bounded but buffered, no protection against adversarial local filesystem owner. Build succeeded but collapsed output prevents asserting warning-free. See docs/local-api.md.

#### [x] FP-023 — Build the Next.js studio shell
- Depends on: FP-001, FP-022.
- Create accessible responsive navigation, dashboard, project list, configuration and diagnostics screens using React, Tailwind CSS and shadcn/ui where useful.
- Include empty, loading and failure states. Keep editing logic separate from presentational components.
- Acceptance: user can open the studio, create a project and see local runtime readiness.
- Completed: 2026-11-28. Verified source [64a5ae9](https://github.com/sinariazi/framepilot/commit/64a5ae937f33e7cd728a03fa3846217e12f76f95), Tailwind integration [c57ffe9](https://github.com/sinariazi/framepilot/commit/c57ffe959205d5ceca44e04390da051edd24a43f).
- Evidence: format/lint/typecheck/test/build passed, 241 tests in 26 files; handler API regression passed with test project e913b58c-9fe4-4532-9c17-ad4f44ab88d2. Actual browser-created application project 50bedb9e-194b-4821-a850-5fd43e762d31 (Studio shell smoke) redirected to detail and displayed persisted draft revision 1 and entered brief. Maintainer confirmed all seven browser checks: dashboard/library, refresh persistence, diagnostics, configuration, 390px responsive layout, keyboard focus/navigation, preserved desktop appearance after Tailwind integration. Tailwind 4.3.5 and PostCSS 8.5.33 installed and lockfile committed. Shared Tailwind tokens and utilities integrated without Preflight. Final workspace checks passed.
- Limits: final lint reported one anonymous default export warning in PostCSS configuration, corrected in closure (retest alongside FP-024); collapsed Next build output prevents claiming warning-free. Browser confirmations are manual; no automated browser suite yet. Configuration read-only, readiness scope limited, shadcn/ui deferred until needed, no generation/editor yet. See docs/studio-shell.md.

#### [x] FP-024 — Build the creative brief and generation UI
- Depends on: FP-023, FP-005.
- Capture topic, target audience, tone, language, visual theme, approximate duration and aspect ratio.
- Display actual job progress and validation errors. Allow retry/cancel and load the persisted storyboard when ready.
- Acceptance: generate a storyboard through the UI using real Ollama without manual JSON editing.
- Completed: 2026-11-28. Verified source [a479fd6](https://github.com/sinariazi/framepilot/commit/a479fd6d722e41a15230d72c0bd5a70683d7603e).
- Evidence: format/lint/typecheck/test/build passed (247 tests, 27 files); real API handler regression all assertions passed with test project 663be374-fa95-4f57-b2c4-02abf6ec8975. Actual application Studio project 50bedb9e-194b-4821-a850-5fd43e762d31, draft 7a302ec0-137a-4bc9-9552-d0bdccb2edd5 version 2, job 4fd1abd6-f55f-4997-9151-be3ab278ec4d completed attempt 1 at 100%; browser displayed real qwen3:4b storyboard AI Boosts Daily Productivity (3 typography scenes, estimated 30s), independently retrieved via workflow CLI. Browser cancellation on test_1 project 27884c57-2984-47fb-b3cc-cf4a35642d7a stopped active job 09ba9e89-d33b-41ae-8eb9-617273281ed4 at attempt 1/progress 5, and separate retry dcaf4e7b-3d23-4781-b9e9-60ec635acd95 completed attempt 1/progress 100; screenshot plus DB readback verified. Dashboard health showed all eight available checks ready.
- Limits: cancellation was active rather than queued; browser queued-refresh not independently confirmed; queued cancellation and persistence previously verified at API layer. English only; additional themes not render verified. Generated typography-only storyboard exposes visual diversity limitation tracked FP-048. Build output partially collapsed. See docs/studio-generation.md.

#### [x] FP-025 — Build the storyboard editor
- Depends on: FP-024, FP-017.
- Support scene list, reorder, add/delete, duplicate, narration editing, scene-type selection and schema-driven property forms.
- Persist edits, preserve stable IDs and validate before approval. Provide explicit scene-level regeneration with review of changes.
- Acceptance: edited scene order and properties survive reload; regeneration affects only the chosen scene unless the user explicitly requests broader changes.
- Completed: 2026-11-28. Verified source [5805410](https://github.com/sinariazi/framepilot/commit/58054108bdfdf58544304730a69b3aa34240ebb8).
- Evidence: format/lint/typecheck/test/build passed (266 tests, 29 files). Expanded API smoke project 8ab4b7bf-25b4-480c-99de-0cfdeb8ac52d, revision 87e565f5-d148-4104-8d6b-edcd4f667c2b, all flags true, including six approval guards/isolation flags; lifecycle and workflow regressions passed. Migration 008 applied once to both databases; repeated migration empty. Real fixture and durable worker scene proposals verified, qwen3:4b. Application revision 7a302ec0-137a-4bc9-9552-d0bdccb2edd5: manual reorder/duplicate/delete/narration save/reload preserved IDs; actual job da7a890a-c146-4c84-8383-d607727125de completed attempt 1 at 100%, seg002 typography to diagram, original ID/duration and other scenes unchanged, accepted version 6 from 5. Maintainer confirmed all nine approval/fork browser checks, including manual diagram label persistence, dirty and blank-narration guards, approved read-only, reload, fork and isolation. SQL confirmed revision 1 approved version 8 and fork faed9aed-887f-45e2-bc68-f6d695994e04 also approved version 3.
- Limits: browser rejection/cancellation, in-flight refresh recovery and two-tab stale-write behavior not independently demonstrated; these are covered at API/DB layer, including synthetic cancellation and real transaction conflicts. No claim that every browser check ran. Build output partially collapsed. Proposal history displays up to 50 entries, not rendered previews; unsaved edits held in memory. See docs/storyboard-editor.md.

### Completion record template

Append to each moved task:

```text
Completed: YYYY-MM-DD
Evidence: changed paths / PR / commit (when available)
Verification: actual commands or manual checks and observed outcomes
Limitations: remaining issues, or none known
```

## Open decisions

Resolve these during the associated implementation tasks; record the actual choice and reasoning in docs/ or the relevant task completion record.

| Decision | Resolve in |
| --- | --- |
| Node.js LTS and package manager versions | FP-001 |
| Initial Ollama model and target hardware | FP-004 |
| TTS provider, voice and commercial license | FP-011 |
| Caption alignment backend | FP-013 |
| PostgreSQL driver/ORM and migration mechanism | FP-016 |
| Container base image and Chromium dependencies | FP-046 |
| Asset retention and cache cleanup policy | FP-020: retain historical references; orphan cleanup FP-021 |
| Supported OS and hardware baseline | FP-033 / FP-035 |

## Scope guardrails

- Keep the initial workflow local, single-user and template-driven. Docker Compose and PostgreSQL are the local infrastructure baseline; avoid Redis or other databases without a demonstrated need.
- No arbitrary model-generated executable code, mandatory cloud AI API, authentication system, billing, Kubernetes or distributed job broker for the MVP.
- Prefer vertical working slices and real output validation over prematurely building infrastructure.
- Keep the README as the architectural overview and this file as the authoritative implementation tracker.
- Do not mark a milestone complete until its exit gate is demonstrated and all required tasks are in Implemented.

