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

The first slice keeps existing native CSS (no Tailwind/shadcn dependencies are currently installed), uses shared tokens, semantic HTML, explicit focus states, native controls and responsive navigation. Tailwind integration is a separate reviewable step before task closure; shadcn components may be adopted where useful. No new migrations, external API or dependencies. No browser or local checks have been executed by the implementation agent.

## Verification

```bash
pnpm format
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/studio api:verify
pnpm --filter @framepilot/studio start
```

Open http://127.0.0.1:3000. Navigate Overview, Projects, Diagnostics and Configuration. Create a deliberately named real local project (e.g. Studio shell smoke), with a meaningful topic and audience. Confirm redirect to project detail, draft revision 1 and matching brief; reload the detail and project library. No worker is needed for creation. Check empty and loading states if visible, keyboard navigation, a narrow viewport, actual readiness and refresh. Do not stop the database while production jobs are active. Project creation creates a persistent application DB draft; no automatic deletion. Report actual browser observations and command output.
