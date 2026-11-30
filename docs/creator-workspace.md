# Creator workspace (FP-050)

Slice 1 separates Script, Media, Preview and Export within the existing project route. The stage buttons show revision-scoped summaries; project history remains available independently of a prepared revision. Initial selection derives from durable revision state. The creator can choose another stage without remounting the draft editor, media preparation or render controller. Revision selection and project refresh retain the existing discard confirmation. Approval advances to Media. Script-edit links navigate to Script.

The preview player intentionally unmounts on leaving Preview, so playback stops. Slice 3 retains a lightweight manifest-scoped preview host across stages. Native audio and rendered video are paused on stage changes; prepared narration and voice samples are mutually exclusive in Media. Hidden job controls remain mounted. The project brief and revision list are collapsible. No API, schema, database or worker changes. This is stage consolidation, not a new timeline editor. Slice 2 shares scene IDs within the selected revision. Draft selection resolves against the local storyboard, not the saved copy. Approved Script shows read-only narration; Media renders one prepared scene inspector and shares the regeneration selector. Preview follows the current playback scene. Changing revision clears selection. Deleted or invalid IDs fall back to a valid scene. Opening subtitle editing locks stage, scene, revision and refresh navigation until save or discard; regeneration is unavailable during the edit. Caption editing is unavailable while regeneration is recovering, active, or awaiting snapshot refresh. This intentionally allows only one open subtitle editor, rather than retaining multiple unsaved caption snapshots. Slice 4 replaces the basic scene navigation with measured tracks.

Slice 1 verification reported by the maintainer at 54ff82f: 347 tests across 43 files, formatting, lint, typecheck, build and local API checks passed. Slice 2 verification reported by the maintainer at 2efa465: 353 tests across 44 files, formatting, lint, typecheck, build and local API checks passed.

Slice 3 opens the Player in Preview by default (paused) and retains the last measured frame when leaving the stage or closing the Player. It resumes that exact position for the same selected scene and immutable snapshot; a different selected scene or snapshot starts at the selected scene boundary instead. The host is keyed by revision and manifest ID, so a different revision, replaced snapshot or full project reload discards the in-memory bookmark. The Player remains the only playback controller; no automatic playback on stage entry. Start, single-frame stepping, scene navigation, scrubbing and reload at the current position are available. Native rendered video is explicitly paused on detachment as well as stage changes. The lazy preview module may load before the Preview stage, but the actual Player is mounted only when visible and open.

Slice 3 verification reported by the maintainer at 686876c: 360 tests across 44 files, formatting, lint, typecheck, build and local API checks passed. Real browser acceptance remains pending, including exact frame restoration after stage navigation and closing/reopening the Player, changing selection outside Preview, replacement snapshots, revision isolation, active generation/media/render jobs, caption editing and regeneration, audio stopping on stage changes, portrait and landscape, history and narrow viewports.

Slice 4 adds a read-only production timeline beneath the Player. Scene clips use frozen start frames and durations; narration blocks end at the measured millisecond duration, leaving actual silence or frame rounding visible. Captions use absolute positions derived from scene-local millisecond offsets and seek to the first visible frame (ceiling conversion, matching the renderer). All tracks and the ruler use a shared proportional coordinate system. Click a clip or time marker to seek; the existing frame slider remains available for arbitrary keyboard and pointer seeking. Current-scene highlighting and the playhead follow the Player. The scroller is manual, with a Show playhead button rather than forced scrolling during playback. Clip text may truncate at small widths; full text and time bounds are available in accessible labels and tooltips. The final ruler marker seeks to the last playable frame. No simulated waveforms, trimming, drag-and-drop or snapshot mutations. The bounded timeline width compresses longer videos; zoom and virtualization are deferred. Eight regression cases added. Maintainer verified 368 tests across 45 files, formatting, lint, typecheck, build and local API checks at a44e405; browser acceptance pending.

Slice 5 consolidates Export around the current revision's snapshot, render submission and verified output. The render controller is revision-scoped and remains mounted even if manifest metadata is loading or unavailable; polling/cancellation do not depend on loading that metadata. New render or retry requires a matching prepared manifest and no outstanding media reconciliation, caption editing or regeneration lock. The API still independently enforces submission fences. Media and Preview review links use workspace navigation. The verified export is matched to the current job and manifest before its downloads are displayed; native video mounts only while Export is visible. History is project-wide, identifies earlier submissions of the selected revision versus other revisions, collapses the duplicate current entry while retaining its details and downloads, and opens other revisions directly in Export. History pagination is scoped to the latest fetch and refreshes when the selected render status or publication reference changes. Older revision jobs are not live-polled individually; refresh history to see changes. Five regression cases added. Maintainer verified 373 tests across 45 files, formatting, lint, typecheck, build and local API checks at 16c445b; browser acceptance pending.

## Slice 6 — responsive workspace

Persistent stage navigation includes the selected revision, format, target and edit locks; short viewports use normal flow instead of sticky navigation. Explicit stage changes return to the top and focus the requested stage button. Revision loading and errors appear outside the collapsible brief. A read-only scene inspector beside Preview on wider content areas and below the player on narrower ones shows timing, narration duration, subtitle count and approved narration; selecting a scene seeks through the same Player. Portrait and landscape dimensions remain manifest-owned, with viewport-aware preview size. Lists, timeline, captions and long metadata are constrained within their respective controls. Three stage summary regression cases added. No dependency, API, schema or worker changes. Verification pending.

## Consolidated deployment and browser acceptance

Run workspace checks and synchronize formatting before deployment. Record tested commit. Use existing production data and models; do not delete volumes or start a second worker. Ensure db and worker are running, confirm no active jobs, and stop native Studio on port 3000. Only Studio needs rebuilding.

```bash
git status --short
git log -1 --oneline
docker compose --profile app config --quiet
docker compose --profile app build studio
docker compose --profile app up -d --no-deps --force-recreate --wait studio
docker compose --profile app --profile worker ps
test "$(docker image inspect framepilot-studio --format '{{.Id}}')" = "$(docker inspect "$(docker compose --profile app ps -q studio)" --format '{{.Image}}')" && echo "Running Studio image matches built image"
curl -fsS http://127.0.0.1:3000/api/health
```

Image comparison assumes default Compose project name (framepilot); otherwise inspect actual built tag. Do not recreate db or worker for a Studio-only change. Health is not browser acceptance.

Use existing completed landscape and portrait projects for read-only checks, and a new disposable project or explicit editable fork for changes and new renders. Record project/revision IDs, viewport, expected and observed outcomes, console errors and relevant job/export IDs. Preserve historical artifacts.

| Area | Browser check | Acceptance |
| --- | --- | --- |
| Workspace | Switch stages at 1440x900, 768x1024 and 390x844; also 320px wide if available; use keyboard and pointer | Current stage/revision clear, no document-level horizontal overflow, clipped controls or lost focus |
| Draft | Create or fork disposable project, generate/edit/reorder, switch stages, attempt revision switch with unsaved edits | Edits and selection persist, discard guard works, generation/proposal status recovers |
| Approval | Save, review and approve | Advances to Media, approved script immutable |
| Media | Choose scenes, sample voice, prepare media, switch stages during active job | Job continues, shared selection, no simultaneous audio, measured duration visible |
| Subtitles | Open edit, attempt stage/revision/scene change and refresh; discard, then save | Navigation guarded, discard restores original, save creates successor manifest preserving audio and other scenes |
| Regeneration | Regenerate a scene on unrendered revision; attempt Export during job and before refresh | Submission blocked until current snapshot loaded, other scenes unchanged |
| Preview | Play and seek both formats; switch stages mid-scene; close/reopen; change scene outside Preview | No hidden audio, same snapshot resumes exact frame paused, changed scene starts at boundary, revision/snapshot isolated |
| Timeline | Seek all tracks, ruler, slider and frame steps; reveal playhead and scroll narrow viewport | Measured geometry, caption seeks first visible frame, inspector and playhead follow, no page overflow |
| Export | Submit disposable render; switch stages, cancel/retry if safe, complete and inspect | Progress persists, eligible retry creates new job, verified MP4 plays and all three downloads work |
| History | Open older revision in Export, expand current submission, paginate if available | Current/historical jobs distinct, old downloads available, selected revision and stage retained |
| Reload | Reload after completion | Persisted jobs and media recover, transient playhead reset expected |

Record real browser results separately from API/unit tests. Failed acceptance remains open with reproducible details. Only after successful acceptance update README and todo.md and move FP-050 to Implemented.
