# FP-030 — MVP acceptance

## Slice 1: isolated Playwright foundation

The formal M4 gate separates deterministic browser tests from real provider and
artifact acceptance. The browser suite runs the actual Next Studio UI on a
dedicated loopback port (3101) with per-test in-memory, schema-checked HTTP
fixtures. It does not invoke PostgreSQL, Ollama, Kokoro, Whisper or Remotion
rendering. No production fixture records or runtime media are needed.

The config refuses to reuse an existing server, disables database access
(explicit empty DATABASE_URL), points Ollama at a nonproduction loopback
endpoint and directs runtime data to ignored tmp/playwright-data. Browser
service workers are disabled. All API requests are intercepted; unknown API
routes/methods or external origins fail the test instead of being forwarded.
The production Docker Studio/worker may remain running. Do not start another
native Studio using the same checkout while Playwright owns the Next dev server.

### One-time dependency setup (maintainer)

Playwright 1.65.1 is pinned in the root package and generated lockfile,
verified on macOS ARM64 at 3f83cbe. From a clean checkout:

```bash
pnpm install --frozen-lockfile
pnpm test:e2e:install
pnpm test:e2e
```

Install Chromium once per machine/browser version. Installation requires
network access (and possibly OS dependencies on Linux). No additional browser
engines are needed for the first local smoke baseline.

### Foundation cases

- Empty project library.
- Project-list read failure and explicit retry.
- Create/reload a landscape draft; verify submitted 1920×1080 format and no
  duplicate creation after reload.
- Create/reload a portrait draft; verify submitted 1080×1920 format and no
  duplicate creation after reload.

Use `pnpm test:e2e` for this suite; `pnpm test` remains the Vitest unit/integration
suite. Test output and failed traces/screenshots are ignored by Git and Docker.
The fixture uses public schemas rather than a parallel undocumented response
contract. These tests are **not** evidence of real AI, database persistence,
audio synchronization or successful video rendering.

### Remaining slices

1. Extend fixture workflow coverage for generation failure/retry, editing,
   regeneration review/approval, prepared media/preview and export history.
2. Fresh real local topic-to-video runs in both 1080p orientations, including
   scene edit/regeneration and failed-stage recovery. Keep the acceptance
   database/fixtures isolated when running the existing API acceptance script.
3. Verify MP4/SRT/VTT downloaded bytes, full playback and narration/caption
   synchronization, unrelated asset reuse and historical revision isolation.
4. Record actual results and remaining limitations in todo.md; close M4 only
   after the formal FP-030 criteria pass.

Maintainer installed Playwright 1.65.1 and Chromium, verified frozen-lockfile installation and formatting, and ran the four foundation tests on 2026-12-01. Three passed; error recovery failed because the global alert locator resolved the Next route announcer and the intended application alert was absent. Development-mode effect replay can consume a one-shot failure; the fixture now holds the outage until the test restores service and scopes alerts to the project library region. The revised foundation suite passed 4/4 in 5.9s; frozen lockfile, formatting, lint, typecheck, 415/415 Vitest tests across 49 files, build and API smoke all passed. Maintainer synchronized dependency/lockfile and formatting in 3f83cbe.

## Slice 2a: generation lifecycle

Four additional Playwright cases exercise queued/running status, progress and stage navigation, reload while active, successful storyboard publication at version 2, durable-style failed state and explicit retry with a distinct job ID, immediate queued cancellation and running cancellation awaiting acknowledgement across reload. The fixture validates submissions/cancellation responses with public schemas, keeps previous generation records, and requires explicit worker-like transitions controlled by the test; GET/poll counts do not advance state. Repeated/invalid submissions fail the fixture. Scene-proposal listing returns an empty schema-valid response so the real editor can mount after completion. These are browser simulations, not evidence of actual queue persistence, provider output or cancellation of a real process. Maintainer verified 8/8 browser tests in 23.2s, formatting passed; synchronized at dc9e75a. Full application regression rerun deferred until slice 2d. No production code, dependency or database change.

## Slice 2b: storyboard editing

Four additional cases cover narration/visual editing, stage navigation and declined destructive refresh, versioned save/reload, duplicate/reorder/delete/insert with unchanged scene equality and unique IDs, two-tab stale save conflict and explicit reload recovery, and approval review guards for unsaved or blank narration. The fixture validates PATCH inputs and revision/brief consistency with public schemas, returns an actual version-dependent 409 for stale writes, and records requested versions. It preserves the prior generated job and other workflow state. Browser tests do not approve or fork yet; those transitions belong to slice 2c. Initial run at 90a8025: formatting passed and 9/12 browser tests passed, including the two-tab conflict/recovery case and all eight earlier cases. Three failures waited for the exact Narration label when the textarea was populated; the scene operations case had already passed both versioned writes, unique ID and unchanged-scene assertions. A likely cause is the nested textarea initial text contributing to Playwright's label matching. The test now scopes the narration label by its text prefix and selects its textarea, preserving all value and workflow assertions. No application change or relaxed acceptance checks. Focused rerun at e9cd8df passed 3/4 editor tests: scene operations, two-tab conflict recovery, and approval guards. The remaining case progressed past narration/headline editing but timed out at the exact Animation label locator. Scoped the animation label/select for both selection and reload assertion; nested option text is a likely contributor. All workflow assertions retained. Maintainer verified the remaining case (1/1) and full suite (12/12 in 33.4s), formatting passed, synchronized ae5e6f8. No production code, dependency or database changes.

## Slice 2c: proposals, approval and fork isolation

Four additional cases cover persisted-style proposal review across reload, explicit accept/decline confirmation and selected-scene-only replacement, rejection without revision change, stale proposal after a saved edit, active/current-version proposal approval guards, explicit immutable approval and child draft editing/reload without parent mutation. Fixtures use public proposal/job/revision schemas, explicit worker transitions, version guards and multiple revisions per project. Approval increments the version; fork starts at version 1 with copied storyboard, separate identity and no prepared media. Health reports explicitly mark providers untested/unavailable; voice preview recovery returns no job. No actual inference, database transactions, speech or rendering is performed. Maintainer verified 4/4 new tests (28.3s), full 16/16 suite (58.7s) and formatting, synchronized at 6f0f842. No production code, dependency or schema changes.

## Slice 2d.1: prepared media and preview

Four additional browser cases exercise failed media preparation and explicit retry with persisted voice/speed, frozen snapshot recovery, measured preview seeking and scene selection in both formats, and subtitle-only edit validation, discard, immutable snapshot publication and reload. The fixture supplies real synthetic silent PCM WAV bytes with matching size, duration and SHA-256 metadata, and supports single-range media reads. It does not synthesize narration or verify speech/caption synchronization. The actual player and timeline are exercised through deterministic paused seeks; full real playback remains a separate gate. Caption updates use the shared schema replacement function and preserve the prior snapshot, audio and approved script. Initial focused run at f57a5db: formatting passed and 3/4 media cases passed (both preview orientations and subtitle snapshot isolation). Retry case reached the completion checkpoint but timed out waiting for the Media region. Source inspection shows that after reload, with no explicit stage selection, the default stage changes from Media to Preview when the manifest becomes available. The revised test asserts the running retry checkpoint, expects the automatic Preview stage on completion and explicitly returns to Media before inspecting the snapshot; original completion and persistence assertions retained. This diagnosis is consistent with the failure but has not been confirmed from the saved browser trace. Maintainer verified corrected retry (1/1, 13.4s) and full 20/20 suite (1.4m), formatting passed; synchronized at 8208f83. Slice 2d.2 covers render/export and history; no production code, dependency or database change.

## Slice 2d.2: render and export history

Four further cases cover declined render confirmation, versioned snapshot submission, running state recovery, failed render and explicit retry on the same frozen snapshot, subtitle editing lock after render submission, completed output recovery, download link attributes and browser HTTP response/header/byte integrity checks for synthetic SRT/VTT sidecars, two-tab stale snapshot preflight rejection, mismatched export job identity rejection and refresh, and historical export navigation from a forked draft without changing the approved parent. The fixture uses public render history/export schemas and explicit worker transitions. Export metadata is simulated; only subtitle sidecar bytes are materialized, and MP4 requests explicitly return 503 rather than fake video. Actual render verification, playable MP4, speech/caption synchronization and production file integrity remain real acceptance requirements. Initial focused run at d975356: formatting passed after a second targeted Prettier pass; 1/4 export cases passed (mismatched identity/recovery). Two history tests timed out because the relative `filter({ has })` locator included the outer history region. Use an unscoped heading locator relative to the candidate list item. The stale snapshot test timed out waiting for the actionable message: source inspection shows the local preflight throws an ordinary Error, which errorMessage() replaces with generic service guidance. Keep the preflight guard and reconciliation, but set the fixed user-facing message directly before returning; do not expose arbitrary exception messages. Strengthen the test to assert the original visible manifest before submission and zero render requests after reconciliation. Maintainer reran b5da220: formatting passed and 3/4 export tests passed (stale preflight warning with zero render submissions, mismatched identity/recovery, historical export isolation). The remaining render retry case passed lifecycle, snapshot and history assertions; the native download event had the expected filename but download.path() reported canceled. No production transfer was involved. The exact reason for cancellation has not been established. Replace the native download transfer assertion with Chromium fetch of each visible link target through the isolated fixture, asserting status, attachment filename, content type, content length, cue text and global time offsets, actual byte count and SHA-256. Retain all link identity/download attributes and other workflow assertions. Native download completion is no longer claimed by the fixture suite and must be verified against the real endpoint in FP-030.4. Maintainer verified corrected retry/sidecar case (1/1, 13.9s) and consolidated gate at a9b4865 with local formatting: Prettier, workspace ESLint and TypeScript, 415/415 Vitest across 49 files (3.96s), 24/24 Chromium cases (2.0m), production build and all api:verify flags passed on framepilot_test with no migrations applied. Formatted sources synchronized at 4dc2796. Workspace recursive lint/typecheck does not independently cover root e2e files. Studio rebuilt and recreated without restarting worker or database; image identity matched, Studio and DB healthy, worker running, health ready at 2026-12-01T11:32:56.714Z, qwen3:4b installed, all ten diagnostic checks ok, no queued/running managed jobs before deployment. Kokoro/Whisper prerequisite checks do not execute synthesis/alignment.

## Slice 3 and 4: deployed application acceptance protocol

Run in the existing local Docker deployment with the native Ollama provider and one worker. Use new projects; do not reset volumes, mutate approved revisions directly, alter provider configuration during active jobs, or run the separate native acceptance harness concurrently. Keep one production job active at a time. Save IDs and actual observations rather than interpreting health as a successful render.

### A. Landscape baseline

- Create a fresh project named MVP acceptance — Landscape, topic How active recall helps you learn, audience Beginners, 30 seconds, landscape 1920 × 1080, English, default theme. Generate via the Script workspace and record model/prompt provenance and scene count.
- Review factual content and visual properties. Make one meaningful narration edit, save and reload to verify persistence. Approve explicitly. Use Sarah at 1.0x for media preparation.
- Wait for all scenes and captions; record revision ID, frozen manifest ID, measured timeline duration and per-scene audio/cue metadata. Play the whole preview with audio enabled; note alignment, intelligibility, missing words, clipping or visual issues.
- Render once. Record render job and export IDs, dimensions, fps, actual duration, and output status. Download MP4, SRT and VTT from Studio to an isolated folder; retain the originals. Play the downloaded MP4 fully with audio and review sidecars. File fingerprints and ffprobe verification follow in slice 4.

### B. Landscape child revision

- Fork the approved landscape revision, choose one scene, request a replacement that improves the explanation without changing the subject. Review before accepting, save any needed manual correction, approve the child. Retain the same voice and speed.
- Prepare media again. Compare parent/child frozen manifests and worker cache evidence. Require equality of unrelated approved scenes, audio asset IDs and caption cues; changed narration should produce changed audio and realigned captions. Do not infer reuse solely from elapsed time. Render and verify parent history/downloads remain accessible.
- Do not accept a proposal solely to satisfy the test if the generated content is inaccurate or unrelated; reject and retry with a clearer instruction.

### C. Portrait baseline and recovery

- Create a fresh project named MVP acceptance — Portrait, topic Why short breaks help concentration, audience Beginners, 15 seconds, portrait 1080 × 1920, English, default theme. Review and approve, prepare with Sarah at 1.0x, play preview and render; download and play the three outputs as above.
- Exercise a real failed-stage recovery only using a bounded, isolated procedure to be selected after inspecting the actual job/provider state. Cancellation is useful but does not replace the required failed-stage evidence. Do not deliberately damage stored files or change shared model configuration. Document job IDs, failure reason, retry and completed output.
- Report measured durations as observed, not exact targets. Document deviations and factual/editorial defects; do not close the M4 gate on fixture evidence alone.

### Evidence still required

For each real export, preserve metadata and download bytes for hash comparison, verify video/audio stream dimensions/codecs/duration/frame count, and record human playback and caption synchronization observations. Native browser download completion and real media quality remain open. This protocol defines test inputs and sequencing, not completed execution.

### Observed landscape acceptance — 2026-12-01

Project: `6a19a1a0-7d30-4c45-a1c9-67029bdc1284` (MVP acceptance — Landscape). Real Studio screenshots show generation completed on attempt 1/3 using qwen3:4b, storyboard prompt 1.6.0, three scenes, 30s estimated target, generated draft version 2, approved version 3. Media completed 3/3 caption checkpoints on attempt 1/3 using af_sarah at 1x; measured narration 29.66s, timeline 30.20s (906 frames, 1920 × 1080 at 30fps), within ±3s tolerance. Preview screenshot shows active playback with a caption and measured timeline. Render completed on attempt 1/3; Studio reports verified output, H.264/AAC, 1.67 MiB. Full playback and independent downloaded file checks are still pending.

Revision lineage, confirmed by read-only deployed API requests:

| Revision | ID                                   | Source     | Approved version | Frozen manifest                      | Export                               |
| -------- | ------------------------------------ | ---------- | ---------------- | ------------------------------------ | ------------------------------------ |
| 1        | 53804435-b46a-4dd2-a3c5-d2bf6d32c254 | None       | 3                | ec6ad500-ecf9-421b-820e-aaaf3fc2ea56 | b0dd3aa6-d39f-4459-89cc-19cec6588713 |
| 2        | aee5a20d-eeb0-4cf0-9eb0-2d1a1848b232 | Revision 1 | 3                | None                                 | None                                 |
| 3        | a3c81698-7d73-4d81-b6fa-806d3b9bc2d1 | Revision 2 | 3                | 6aed15b0-f45c-40d4-9c19-0c0a0b33ed89 | None at observation                  |

All three use af_sarah at speed 1. The actual changed scene is intro, rather than the originally planned second scene. Screenshots show the real scene proposal (qwen3:4b, scene-1.3.0, one inference attempt) replacing typography with a three-node horizontal diagram (Close notes → Recall from memory → Check answer), explicit acceptance, and manual narration editing/saving. The final prepared revision shows the edited script. The intermediate approved revision has no media. The current revision is outside the duration tolerance; no further correction is required for the isolation test. The direct-parent-only measured comparison correctly has no prepared parent snapshot for revision 3.

The maintainer compared scene objects, audio asset IDs and caption arrays from the deployed revision 1 and 3 frozen-manifest endpoints:

| Scene      | Storyboard equality | Audio identity equality | Caption equality | Original audio ID                    | Current audio ID                     |
| ---------- | ------------------- | ----------------------- | ---------------- | ------------------------------------ | ------------------------------------ |
| intro      | False               | False                   | False            | 4ca010e1-25fa-446d-88bc-c3e3b4652e34 | c6882cc6-37d5-48d9-a812-fd398cbc7248 |
| how        | True                | True                    | True             | 515c98a8-80d7-4736-86bc-307227dd0d0c | 515c98a8-80d7-4736-86bc-307227dd0d0c |
| conclusion | True                | True                    | True             | d7b4913b-f0d4-4b77-9bab-57019e4fe1dd | d7b4913b-f0d4-4b77-9bab-57019e4fe1dd |

Unchanged-scene reuse acceptance is satisfied (2/2 identical audio identities and caption arrays; modified scene has new audio and captions), including across an unprepared intermediate revision. This is direct API evidence of asset reuse, not a claim that worker cache logs were inspected. The original revision still reports its original manifest and export IDs. Remaining: render revision 3 and inspect historical export availability; fresh portrait workflow; controlled real failed-stage recovery; native downloads, independent checksums/FFprobe and human audiovisual review. No destructive fault injection or additional duration correction.

### Observed portrait and landscape history acceptance — 2026-12-01

Landscape revision 3 preview screenshot confirms the changed three-step diagram, 1920 × 1080 at 30fps, 26.333s measured timeline, scene 1 range 0–8.400s, 8.138s narration and four caption cues, active playback state. The selected revision 3 Export workspace shows revision 1 completed in history with its MP4/SRT/VTT controls and open-revision action. Revision 3 was ready to render in that screenshot; no terminal render result was supplied.

Fresh portrait project `fdb52784-030c-4a07-845a-000913c7e1ba` (MVP acceptance — Portrait), topic Why short breaks help concentration, audience Beginners, educational tone, 15s target, Warm Paper theme (user-selected rather than default), English, 1080 × 1920 at 30fps. Screenshots show real generation in progress, approved revision 1 version 3, media completed on attempt 1/3 with af_sarah at 1x and 2/2 caption checkpoints. Measured narration 10.62s; frozen timeline 10.933s (328 frames), 4.07s short of target, outside ±2s review tolerance. Preview shows active playback with portrait typography and subtitle overlay, scene 1 range 0–5.966s, narration 5.684s, two cues. Export submission running at 5%, attempt 1/3, at observation. No additional duration correction planned for this orientation test.

Maintainer reports downloads working. This is positive native download evidence but the specific files, byte counts, checksums, complete playback and synchronization are not yet independently established. Some supplied screenshots are black and provide no evidence. Next: read-only deployed API confirmation of terminal render states and export IDs for landscape revision 3 and portrait revision 1, independent downloaded-file hashes and FFprobe, and real failed-stage recovery evidence. Investigate existing durable failure/retry history before choosing a safe isolated fault-injection procedure; do not damage stored files, change shared provider settings or interrupt active production jobs.

### Manual audiovisual acceptance — 2026-12-01

The maintainer explicitly reports six passing manual checks on downloaded landscape and portrait videos: complete playback with narration in each orientation, subtitles matching spoken words, appropriate subtitle timing, uninterrupted narration across scene transitions, and no visible clipping or missing visual elements. This establishes human playback and synchronization acceptance for the reviewed videos and confirms native MP4 download completion in both orientations. The precise landscape revision reviewed and the downloaded SRT/VTT identities are not specified; do not infer that every revision or sidecar was individually checked. Independent file fingerprint and FFprobe evidence, terminal API export identities for landscape revision 3 and portrait revision 1, and durable real failed-stage recovery evidence remain open.

### Terminal export and historical recovery evidence — 2026-12-01

The maintainer's deployed API diagnostic confirms the two fresh baseline renders are completed at 100%, attempt 1/3, with verified artifact metadata. Landscape revision 3 is still prepared with no render or export; revision 2 has no media. No output is claimed for either of those revisions yet.

| Field              | Landscape revision 1                  | Portrait revision 1                   |
| ------------------ | ------------------------------------- | ------------------------------------- |
| Revision ID        | 53804435-b46a-4dd2-a3c5-d2bf6d32c254  | 9e380df9-2e8b-46ca-b7be-b02e04ac37e9  |
| Manifest ID        | ec6ad500-ecf9-421b-820e-aaaf3fc2ea56  | 47edf859-35d6-4f27-92a3-eeab31ee8080  |
| Render job ID      | 3456414e-f6ae-4f41-94bb-635ca6bf4cd1  | f40544c0-56db-4fe6-ada0-82fb71748181  |
| Export ID          | b0dd3aa6-d39f-4459-89cc-19cec6588713  | 73a3d33e-e21c-4863-b84a-55ad9c3107c3  |
| Finished UTC       | 2026-12-01T11:45:07.081Z              | 2026-12-01T12:11:57.934Z              |
| Video              | H.264, 1920 × 1080, 30fps, 906 frames | H.264, 1080 × 1920, 30fps, 328 frames |
| Video duration     | 30.2s                                 | 10.933333s                            |
| Audio              | AAC, 48kHz, 2 channels, 30.208s       | AAC, 48kHz, 2 channels, 10.944s       |
| Container duration | 30.208s                               | 10.944s                               |

Expected fingerprints from verified export metadata (not yet independently measured on downloaded bytes):

| Export      | File         |   Bytes | SHA-256                                                          |
| ----------- | ------------ | ------: | ---------------------------------------------------------------- |
| Landscape 1 | video.mp4    | 1750759 | 3ad25af232f46676c53301e148e0a3e3534695b1502054d7a86c33cd46cc987d |
| Landscape 1 | captions.srt |     935 | 1426dc2fb1db27b88688c6da80d1b4fecd21c65b53572a41ba5d0a94531db262 |
| Landscape 1 | captions.vtt |     913 | 27e19102d6c3f11402f7a9fca78e458bfcaa75cdc059d89958a19cbdcdc68fde |
| Portrait 1  | video.mp4    |  681430 | 6a823cae880967be6393ec243692fdd301a2115d7ede900bec0027cb03ee0e36 |
| Portrait 1  | captions.srt |     311 | 61843621e8334436eb50d8dafe6f1e832994b4d385ef6a1319bcb8b619e3f7c0 |
| Portrait 1  | captions.vtt |     311 | de038d9dfba1eb5b076982193943a6861b1909ecb5536ce0f5e91347dc2045e0 |

Read-only SQL in the deployed framepilot database joined failed jobs to later completed jobs of the same revision and kind. Seven pairs, five distinct completed jobs, four stage kinds:

| Revision ID                          | Stage               | Failed job ID                        | Later completed job ID               |
| ------------------------------------ | ------------------- | ------------------------------------ | ------------------------------------ |
| d8178eff-228f-43b7-a591-24a598d7fb73 | regenerate-scene    | 0f1d69d0-caad-4ae4-90d4-b5fb82972159 | cf89370a-121d-45f3-b60f-31e467e78096 |
| 9cb859c6-5f1f-428b-8293-7889466e0693 | regenerate-scene    | 29497b75-0e66-41f0-af84-38cf4ff73883 | 5c9e30db-ec95-46f1-a667-87f2c2102c69 |
| 9cb859c6-5f1f-428b-8293-7889466e0693 | regenerate-scene    | bb336fb9-cebb-4cb8-b161-dbe592a44426 | 5c9e30db-ec95-46f1-a667-87f2c2102c69 |
| ee930840-3cac-455d-be2e-7b410a5a9f2e | prepare-media       | 5cd39813-70cc-41b4-bd4d-295aebaf220e | 21b508bf-9b25-4f90-8f81-671e9d89c1e3 |
| ee930840-3cac-455d-be2e-7b410a5a9f2e | prepare-media       | 9a83558f-2282-4460-8277-91881cf3c037 | 21b508bf-9b25-4f90-8f81-671e9d89c1e3 |
| e3f0e4aa-b084-46e7-82fc-44b53571d52d | generate-storyboard | 24e9aff4-f817-47c3-9a46-fb7286f65b03 | 0a38c717-0174-4c2e-a415-8101c72cc6ed |
| ec7e5b62-963c-4d73-b871-03fe6ec10901 | voice-preview       | 2babf6fd-1f1b-4c32-90fd-b3b5b847cb22 | aa9df4a0-ffb2-4cbe-94fa-e09d8ac736d0 |

These are historical real failures and subsequent stage completions, not failures injected during FP-030. The SQL does not establish identical request inputs, error reasons, or whether each later completion was a direct retry; the previously exercised real media/scene recovery and deterministic browser retry coverage supplement this evidence. Use these existing recovery records for the MVP gate instead of deliberately disrupting working production services. Remaining acceptance: render landscape revision 3, check its immutable export identity, and independently retrieve and verify all three exports' MP4/SRT/VTT bytes and video/audio stream properties. Baseline human audiovisual acceptance already passed. Do not claim file-level verification until actual results are returned.

## Final artifact verification and M4 closure — 2026-12-01

The maintainer completed the final read-only HTTP retrieval and native FFprobe/FFmpeg diagnostic against the deployed Studio. It asserted that all three render jobs were completed, each export ID/job ID/manifest ID matched the revision, and each MP4/SRT/VTT response matched its published byte count and SHA-256. FFprobe counted decoded frames and verified H.264/AAC, expected dimensions, 30fps, audio sample rate/channels and duration within the diagnostic tolerances (one video frame and 50ms audio). FFmpeg decoded the entire video and audio streams with `-xerror` and no failures for each export. All nine files were retained in a separate temporary acceptance directory on the maintainer machine; no runtime files are committed.

| Export               | Resolution  | Frames | Video duration (s) | Audio duration (s) | Full decode |
| -------------------- | ----------- | -----: | -----------------: | -----------------: | ----------- |
| Landscape revision 1 | 1920 × 1080 |    906 |               30.2 |             30.208 | Pass        |
| Landscape revision 3 | 1920 × 1080 |    790 |          26.333333 |             26.347 | Pass        |
| Portrait revision 1  | 1080 × 1920 |    328 |          10.933333 |             10.944 | Pass        |

Revision 3 final render: revision `a3c81698-7d73-4d81-b6fa-806d3b9bc2d1`, manifest `6aed15b0-f45c-40d4-9c19-0c0a0b33ed89`, render job `0aa07892-bee6-4cd8-b524-dbccf4448edb`, export `fbd1efcd-07e8-4fba-baaa-57dda744c64a`. Both baseline export identities and all six original baseline fingerprints match the preceding terminal API evidence. The independently measured revision 3 fingerprints are:

| File         |   Bytes | SHA-256                                                          |
| ------------ | ------: | ---------------------------------------------------------------- |
| video.mp4    | 1530194 | e2d560936b1c347c845cd538265dad4622a83e076680848f079b2cc8af3b08e3 |
| captions.srt |     838 | 90cddbb293f6a2ecc0fa2f8483abc80cbc53ee5dc3bd82615af57d058e942589 |
| captions.vtt |     819 | 828ace6f39e88c52fce63641b901e514d1f2987d5030b0b7bad940be6902a553 |

### Gate verdict

FP-030 complete; M4 passed. The demonstrated local single-user creator workflow includes fresh topic-to-storyboard generation, editing, reviewed scene regeneration, immutable approval, narration, caption alignment, preview and playable export in both 1080p orientations. The changed scene had new audio and captions; both unrelated scenes retained identical scene objects, audio asset IDs and caption arrays, and original export bytes remained unchanged. No mandatory paid cloud AI API was used. Historical durable failure-to-completion evidence and previously verified real retry behavior satisfy the recovery criterion without introducing a new production outage. The maintainer passed all six manual audiovisual checks on downloaded baseline-format videos; exact landscape revision reviewed was not specified. Independent HTTP byte verification is distinct from manual browser playback, and full decode alone does not establish semantic or synchronization quality.

Consolidated code verification at 4dc2796: formatting, workspace lint/typecheck, 415/415 Vitest (49 files), 24/24 Playwright, build and all API smoke checks on framepilot_test passed. Studio image identity and health verified; real acceptance followed on the same production implementation. Documentation-only closure does not require rebuilding Studio or worker. No release tag created.

### Remaining M5 work and limitations

- Duration is not guaranteed: the landscape baseline is within tolerance, the edited landscape and portrait are outside tolerance. Preserve measured warnings and editorial control; FP-051 covers model benchmarking and guidance.
- FP-031: strengthen clean-checkout automated coverage, including explicit root e2e static checks and representative visual regression; current root Playwright fixtures are not independently covered by recursive workspace lint/typecheck.
- FP-032/033/034: security/privacy review, reproducible performance benchmarks including longer videos, licensing/accessibility and editorial review. Remotion and other third-party commercial usage conditions are not certified by the MVP gate.
- FP-052: factual/editorial safeguards; schema validity and passing playback tests do not prove factual correctness or publish-ready content.
- FP-035: clean setup, CI, backup/restore and release documentation. M5 release gate and maintainer approval remain required before tagging a release candidate.
