# Studio media preparation (FP-026)

## Slice 1

Approved revisions expose the existing prepare-media job with status, checkpoint count, progress, cancellation and retry; no automatic submission. The panel polls persisted state during active jobs and reconciles uncertain mutations. On completion it reads the existing frozen manifest, verifies approved scene identity/order and displays per-scene native audio controls and read-only caption cue timing. Playback uses the existing verified same-origin asset-content endpoint, preload none, one playing scene at a time within the panel. No editable caption data or mutation of a frozen manifest is introduced. Default voice remains af_sarah, speed 1. Failure codes and setup guidance are shown; specific model readiness and configurable voice selection are later slices. No new dependencies or migrations.

## Verify

Stop old Studio/worker. Run format, lint, typecheck, test, build and api:verify. Start Studio and worker. Open project 50bedb9e-194b-4821-a850-5fd43e762d31 and select approved revision 1 (7a302ec0-137a-4bc9-9552-d0bdccb2edd5, version 8). Click Prepare narration and captions. Refresh during processing, confirm checkpoint progress persists and final status 100%. Play each of the three scene audio clips; check speech audible and caption text/timestamps. Read the workflow summary and frozen manifest. Do not render yet. Real browser and local checks pending.

## Next slices

Add validated voice settings and provider readiness, then editable caption records and selective regeneration using versioned immutable media snapshots. Do not overwrite historical manifests or exports. Existing cache identity and worker slot are retained. Acceptance includes real caption editing and regeneration of only affected media from Studio.

## Browser reconciliation correction

The project detail originally reused the same React key for sibling generation, media and editor panels. Distinct stage-prefixed revision keys prevent ambiguous sibling reconciliation during approval or revision switching. Maintainer screenshots showed duplicated storyboard panels and old approval copy; the served build may also be stale. Restart the actual Studio server after a clean production build, hard-refresh the page, and verify a single generation panel and a single media panel for the selected approved revision. No database mutation or migration is needed. Browser verification pending.
