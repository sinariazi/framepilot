# Studio export

Slice 1: after preparing an approved revision, review its video preview and choose Render MP4. The current frozen manifest ID is checked under the workflow lock. Rendering locks media editing for the revision; cancelled or failed renders may be resubmitted. Format is inherited from the approved storyboard. The existing renderer produces MP4 with embedded captions and SRT/VTT sidecars.

Start the local worker with `pnpm --filter @framepilot/worker start`. Studio polls the durable revision state; reload recovers the current render. On completion the export detail and file endpoints provide verified metadata and range-enabled playback/download. Legacy exports without verified metadata are not downloadable through this panel.

Acceptance still pending: real UI render in both 1080p orientations, playback, sidecar downloads, cancellation/retry and restart recovery; project history added in slice 2: GET /api/v1/projects/:id/render-history?limit=20 with optional after job ID, newest-first; only durable workflow render submissions appear, and each entry shows attempt count and verified-metadata downloads. Refresh history to reload other revisions' statuses. No migration is required for slice 1.
