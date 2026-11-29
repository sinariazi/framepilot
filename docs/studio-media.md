# Studio media preparation (FP-026)

## Slice 1

Approved revisions expose the existing prepare-media job with status, checkpoint count, progress, cancellation and retry; no automatic submission. The panel polls persisted state during active jobs and reconciles uncertain mutations. On completion it reads the existing frozen manifest, verifies approved scene identity/order and displays per-scene native audio controls and read-only caption cue timing. Playback uses the existing verified same-origin asset-content endpoint, preload none, one playing scene at a time within the panel. No editable caption data or mutation of a frozen manifest is introduced. Default voice remains af_sarah, speed 1. Failure codes and setup guidance are shown; specific model readiness and configurable voice selection are later slices. No new dependencies or migrations.

## Verify

Stop old Studio/worker. Run format, lint, typecheck, test, build and api:verify. Start Studio and worker. Open project 50bedb9e-194b-4821-a850-5fd43e762d31 and select approved revision 1 (7a302ec0-137a-4bc9-9552-d0bdccb2edd5, version 8). Click Prepare narration and captions. Refresh during processing, confirm checkpoint progress persists and final status 100%. Play each of the three scene audio clips; check speech audible and caption text/timestamps. Read the workflow summary and frozen manifest. Do not render yet. Real browser and local checks pending.

## Next slices

Add validated voice settings and provider readiness, then editable caption records and selective regeneration using versioned immutable media snapshots. Do not overwrite historical manifests or exports. Existing cache identity and worker slot are retained. Acceptance includes real caption editing and regeneration of only affected media from Studio.

## Browser reconciliation correction

The project detail originally reused the same React key for sibling generation, media and editor panels. Distinct stage-prefixed revision keys prevent ambiguous sibling reconciliation during approval or revision switching. Maintainer screenshots showed duplicated storyboard panels and old approval copy; the served build may also be stale. Restart the actual Studio server after a clean production build, hard-refresh the page, and verify a single generation panel and a single media panel for the selected approved revision. No database mutation or migration is needed. Browser verification pending.

## Slice 1 verification — 2026-11-28

At 2643ae2, workspace checks passed (271 tests/30 files; build output partially collapsed), API smoke all flags true (test project 029969b6-0982-44bd-a380-75d539188644). React stage keys fixed at b079a15 and browser rendered the media panel once. Application project 50bedb9e-194b-4821-a850-5fd43e762d31 revision 3 c3fbfc92-1ccf-4003-9f6d-fe030d6e07dd, media job 0f187d8a-9fae-43d2-b475-82a9fa260dba completed attempt 1 at 100%, frozen manifest cefa2822-fe75-4e80-ba35-87dd95a3bdce. Screenshot showed 3 audio clips (11.73/10.39/12.51 seconds) and 13 cues, timeline 35.17s; playback audible confirmed. Caption timestamps visible. In-flight refresh, cancellation/retry not independently verified in this browser panel. Keep this manifest unchanged.

## Slice 2a — narration settings

Sarah and Heart, speed 0.75–1.25, validated in request and immutable job input; new submissions include explicit settings. Old jobs without settings resolve to Sarah/1. An omitted setting on retry inherits the previous job, explicit settings can change a cancelled/failed job. New submission resets scene checkpoints but retains validated project-scoped cache. Worker uses submitted settings for synthesis and existing cache key; completed snapshots cannot be replaced. Safe revision response includes current media job settings (optional for backward compatibility). No migration. Selection before submission is local UI state; submission persists settings. Separate voice sample and model readiness are slice 2b. No claim of direct preview synthesis in this slice. API smoke tests invalid options, explicit settings, readback and inherited retry. Real preparation verification must use an approved revision without a frozen manifest (revision 1 or 2); record revision 3 frozen manifest hash before and after to confirm isolation. Do not start older workers with new job input.

## Slice 2b — prerequisite diagnostics (partial)

Health API and media panel expose Kokoro and Whisper file/executable prerequisites without loading models or submitting jobs. These checks do not establish Python dependency, voice archive, model validity or synthesis readiness. They use the current worker's native workspace paths and WHISPER_PATH process environment convention. No database mutation or dependency added. Voice sample synthesis remains pending.

Local verification: run workspace checks and api:verify, restart Studio and worker, inspect GET /api/health for kokoro/whisper, and open an approved revision's media panel. Both should report available on a configured machine. Temporarily rename an unused model file only while worker is stopped, refresh prerequisites, confirm unavailable and restore the file before restarting the worker. Do not delete models. Unit tests use temporary fixture files, not real providers.

## Slice 2c — durable voice sample (initial)

Migration 009 extends the queue with voice-preview jobs and an immutable result mapping. Approved revisions can request a fixed English sample with validated voice/speed. Active identical requests return the same job; conflicting active settings return 409. The existing global worker slot, cancellation and transactionally published results are used. Samples are separate from workflow scene checkpoints and manifests. No custom text or new dependencies. Completed samples are not yet cached across submissions; reload recovery and orphan asset cleanup are not yet implemented. Verify with workspace checks and api:verify, apply migration 009, restart Studio and worker, generate Heart at 1.15x on an approved revision without prepared media, listen, cancel another sample, and confirm the revision and frozen manifest remain unchanged. Real execution pending.

## Slice 2d — preview cache and recovery

Migration 010 adds replaceable project-scoped cache pointers, separate from immutable voice_previews results. The worker fingerprints speech files and Python package versions, then keys fixed text, language, settings and provider. It verifies stored WAV bytes and registered metadata before reuse. Each submission still has a durable job; no historical preview result changes. Old preview results are readable but are not backfilled into the cache. Missing/corrupt audio causes a miss on a new request. GET /api/v1/revisions/:id/voice-preview returns the latest preview (active first) or null. The Studio restores active/completed/cancelled status when its narration settings panel mounts; manual refresh is available. Existing caption fingerprints retain their original identity. Preview recovery is scoped to revisions where preparation is available; completed production media has its own playback UI. No orphan cleanup is introduced.

Local acceptance: apply migration 010 after test database checks. On revision 6 select Heart 1.05, generate twice; first request should miss (unless already cached), second should hit with same asset ID and different job IDs. Refresh during a job and after completion. Change speed or voice and expect a miss. Cancel a queued job and reload to confirm terminal state. Check worker voice-preview.cache logs, SQL voice_previews and unchanged historical manifest hash. Tests are not yet run.

## Slice 3a — caption editing

For completed, unrendered media, edit scene cue text and millisecond boundaries. POST /api/v1/revisions/:id/captions requires the expected current manifest ID. Under the workflow row lock, validate the replacement, create a new frozen manifest with the same approved storyboard, audio assets and scene ranges, and advance the workflow pointer. Old frozen manifests are never rewritten. Stale requests and any existing render job block editing (fork for already rendered work). Generated caption checkpoints and shared caches remain unchanged. Initial UI edits existing cues only; insertion, deletion, regeneration and carry-forward of edits into later media revisions are not included. No migration. Local acceptance: edit text and timing on one scene, verify the other scenes and audio IDs unchanged, refresh and confirm persisted edit, compare old and new hashes, verify stale requests and invalid timing rejected. Tests pending.

## Slice 3b — cue operations

The editor can split an existing valid cue at a word-count-proportional estimated timing boundary, delete a cue while retaining at least one, and insert an empty cue into the first available gap that spans a visible frame (up to two seconds). New IDs are unique within the current scene. Fill the empty text and adjust timing before saving. Existing server-side validation and immutable successor publication remain authoritative. Splits are estimates, not forced alignment. No schema or migration changes. Local acceptance: split a cue, save and reload; delete a cue, insert into its gap, enter text and save; confirm old manifests and audio references remain intact. Tests pending.

## Slice 4a — selective media regeneration

Migration 011 adds a durable regenerate-media job and one-active-per-revision constraint. Requests bind the current frozen snapshot, scene and mode. Caption-only uses existing verified audio and Whisper; narration mode runs Kokoro with original preparation settings then Whisper. Other scenes retain their audio, captions and frame lengths; narration changes shift later starts and preserve the selected scene's existing trailing frame allowance. Publication is lease-fenced and atomic; existing manifests are never modified. Active regeneration blocks caption save and render submission at the service boundary. The Studio polls latest job, supports cancel and explicit refresh after completion; no automatic snapshot refresh yet. Original generated checkpoints and caches remain unchanged; the manifest is authoritative. No per-scene voice override, orphan cleanup or retry button (resubmit after failure). Verify migration, worker execution, both modes, cancellation, old/new asset IDs and caption isolation. Not yet executed locally.

## Slice 4b — script, voice and subtitle UX

The approved script is the canonical speech source, not the manually edited subtitle cues. Studio now labels the locked script, generated voice and subtitle editor separately, links to the existing editable-revision action, previews the selected scene script before regeneration and explains the distinct consequences in confirmation dialogs. Subtitle saves explicitly say they do not modify speech. No backend, schema or migration changes in this slice. New revision preparation does not promise to carry forward manually edited subtitles; that remains separate work. Local verification pending.

## Initial FP-027 video preview

Open the preview from prepared media. It is lazy-mounted in the browser and uses MasterComposition with burned-in subtitles and manifest-derived dimensions, duration and fps. In the Player environment only, narration uses the existing same-origin verified asset-content endpoint; offline rendering continues using staged static WAV files. A new manifest ID remounts the preview so stale media is not retained. Native controls and scene navigation support seeking; no export action or timeline editing yet. Install the pinned Player dependency locally and regenerate the pnpm lockfile before verification. Real playback, audio alignment and representative exported-frame comparison remain outstanding.
