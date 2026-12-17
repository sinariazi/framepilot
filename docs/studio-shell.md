# Creator Studio shell (FP-023)

First functional slice. Actual Next.js routes share a responsive navigation shell and existing loopback API.

| Route         | Purpose                                             |
| ------------- | --------------------------------------------------- |
| /             | Overview, project subset and runtime health         |
| /projects     | Cursor-paginated project library                    |
| /projects/new | Create project and initial immutable brief          |
| /projects/ID  | Inspect saved project and revision data             |
| /diagnostics  | Existing runtime health report                      |
| /settings     | Read-only configuration guidance and runtime report |

All project data comes from the existing versioned API; no fake project cards or counts. The project list sorts only the fetched page set by update timestamp, not the entire DB. Initial creation uses English, Minimal Ink, 30 fps, landscape/portrait, 5–120 seconds and a validated topic/audience/tone. The brief is immutable after creation, so fields must be meaningful. On an uncertain create failure the form prevents immediate resubmission and links to the project library. Generation, editing, preview and export controls are intentionally not implemented yet. Configuration does not expose environment values or credentials. Health checks do not establish worker or Kokoro/Whisper readiness.

The first slice used native CSS and semantic HTML. Tailwind CSS 4.3.5 and its PostCSS plugin are now integrated with shared design tokens and layout utilities. Preflight is deliberately excluded to preserve existing controls and appearance. shadcn/ui is deferred until a component is needed. No new migrations or external API.

## Verification

```bash
pnpm format
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/studio api:verify
pnpm --filter @framepilot/studio start
```

Open http://127.0.0.1:3000. Navigate Overview, Projects, Diagnostics and Configuration. Create a deliberately named real local project (e.g. Studio shell smoke), with a meaningful topic and audience. Confirm redirect to project detail, draft revision 1 and matching brief; reload the detail and project library. No worker is needed for creation. Check empty and loading states if visible, keyboard navigation, a narrow viewport, actual readiness and refresh. Do not stop the database while production jobs are active. Project creation creates a persistent application DB draft; no automatic deletion. Report actual browser observations and command output.

## Final verification — 2026-11-28

At 64a5ae9 and c57ffe9, all workspace checks passed (241 tests, 26 files). API regression passed before the styling integration; real application project 50bedb9e-194b-4821-a850-5fd43e762d31 was created in the browser, redirected to its persisted detail, and displayed draft revision 1. The maintainer confirmed all seven browser checks after Tailwind integration: existing project in dashboard, detail reload persistence, diagnostics, configuration, 390px layout, keyboard navigation/focus and unchanged desktop appearance. PostCSS anonymous export lint warning was corrected in the closure change; retest pending. Build logs partially collapsed, so no warning-free claim. Browser acceptance was manual. FP-023 complete.

## Consolidated creator navigation (source staged)

Creator mode uses five primary destinations: Overview, Channels, Videos, Styles & themes, Settings. All/Standalone are views of one video library; existing `/standalone` and `/projects` routes are retained. The channel workspace owns channel identity, theme assignments, saved read-only editorial style and channel videos. Shared style editors remain at their original paths, accessible through `/styles`; legacy profiles are visibly distinguished and feature-gated. Diagnostics lives under Settings. Global creation offers clear channel/standalone destinations and retains all existing forms and Fast/Manual modes. Project Script/Media/Preview/Export behavior is untouched. The legacy shell is preserved when creator mode is disabled. Local browser qualification and safe activation are pending.

## Shared video management (staged)

Every video card in channel, standalone and all-video views exposes Rename and Delete, using one shared component and the same project ID. Rename changes only the library title; approved script, manifest, and export titles are immutable. Delete requires confirmation and moves a video to recoverable Trash, hiding it from normal libraries and revision/job routes. Queued or running jobs block deletion; finish or cancel them first. Trash is a view inside Videos, not another sidebar destination; Restore reinstates original membership and revisions. No media or immutable history is purged, and deletion does not free disk space. Migration 027 adds a separate tombstone table and guards new work. Previously built rollback images do not understand Trash visibility; restore or use the new application before managing trashed videos. Isolated storage and browser qualification, migration and deployment pending.
