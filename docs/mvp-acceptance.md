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

Four further cases cover declined render confirmation, versioned snapshot submission, running state recovery, failed render and explicit retry on the same frozen snapshot, subtitle editing lock after render submission, completed output recovery, download link attributes and browser HTTP response/header/byte integrity checks for synthetic SRT/VTT sidecars, two-tab stale snapshot preflight rejection, mismatched export job identity rejection and refresh, and historical export navigation from a forked draft without changing the approved parent. The fixture uses public render history/export schemas and explicit worker transitions. Export metadata is simulated; only subtitle sidecar bytes are materialized, and MP4 requests explicitly return 503 rather than fake video. Actual render verification, playable MP4, speech/caption synchronization and production file integrity remain real acceptance requirements. Initial focused run at d975356: formatting passed after a second targeted Prettier pass; 1/4 export cases passed (mismatched identity/recovery). Two history tests timed out because the relative `filter({ has })` locator included the outer history region. Use an unscoped heading locator relative to the candidate list item. The stale snapshot test timed out waiting for the actionable message: source inspection shows the local preflight throws an ordinary Error, which errorMessage() replaces with generic service guidance. Keep the preflight guard and reconciliation, but set the fixed user-facing message directly before returning; do not expose arbitrary exception messages. Strengthen the test to assert the original visible manifest before submission and zero render requests after reconciliation. Maintainer reran b5da220: formatting passed and 3/4 export tests passed (stale preflight warning with zero render submissions, mismatched identity/recovery, historical export isolation). The remaining render retry case passed lifecycle, snapshot and history assertions; the native download event had the expected filename but download.path() reported canceled. No production transfer was involved. The exact reason for cancellation has not been established. Replace the native download transfer assertion with Chromium fetch of each visible link target through the isolated fixture, asserting status, attachment filename, content type, content length, cue text and global time offsets, actual byte count and SHA-256. Retain all link identity/download attributes and other workflow assertions. Native download completion is no longer claimed by the fixture suite and must be verified against the real endpoint in FP-030.4. Corrected run and consolidated regression pending. This corrective change affects production Studio UI only, not worker, dependencies or database schema. Deploy updated Studio after the verified regression gate, before real acceptance.
