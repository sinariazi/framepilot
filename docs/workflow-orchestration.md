# Workflow orchestration (FP-019)

Migration 004 adds workflow runs, job links and per-scene media checkpoints. Foundation verified locally on 2026-11-28: 213 tests/22 files, migration [4] then [], invalid/duplicate submissions, atomic publication rollback, stage resubmission and killed-worker regression. Production workflow verified on 2026-11-28: real 25.77-second MP4, failed render followed by successful retry with unchanged media, eight output files, all six playback criteria, all regressions and application migration 004.

New workflow projects use English (en/en-us), matching theme and up to 120 seconds target. FP-020 adds workflow revision forks; see [artifact caching](artifact-caching.md). Stages are submitted explicitly. Generation publishes a storyboard only if the original draft version is unchanged. Approval is explicit. Media preparation checkpoints speech before captions and validates stored WAVs and caption binding before compilation. It freezes the manifest when the job completes. Render uses only the frozen snapshot, invokes the existing narrated renderer in a separate process, copies its verified export into configured data root exports/<id>, then registers the export and completed job atomically in PostgreSQL. Completion callbacks and checkpoints are lease-fenced. Failed stages can be submitted again; media checkpoints for the same approved revision survive. FP-020 introduces verified cross-revision media cache reuse. Workflow defaults to af_sarah, speed 1, 250 ms pauses, burned-in captions plus sidecars. Generated captions require playback review; automatic freeze uses raw Whisper cues; caption editing workflow is not yet exposed.

The worker claims only explicitly linked workflow jobs (legacy queue test mode is isolated by project). File outputs use unique attempt/export IDs. A crash between file publication and DB commit can leave orphan files; cleanup, stronger artifact integrity and active cancellation/process-tree termination are FP-021. No claim of exactly-once external side effects. FP-020 introduces cache-miss rebuilds without mutating historical artifacts. CLI render attempt directories use workspace data/cli; final exports use configured data root. No production HTTP API yet.

## Verify

```bash
pnpm install --frozen-lockfile
pnpm format && pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/storage db:verify-workflow
pnpm --filter @framepilot/worker verify:queue
pnpm --filter @framepilot/worker workflow --test create "Workflow acceptance" examples/creative-brief.json examples/theme.json
```

Use returned revision/project IDs. In a separate terminal:

```bash
pnpm --filter @framepilot/worker dev --test-workflow-fail-render <project-id>
```

In the original terminal:

```bash
pnpm --filter @framepilot/worker workflow --test submit <revision-id> generate-storyboard
pnpm --filter @framepilot/worker workflow --test summary <revision-id>
```

After generation completed, inspect storyboard via workflow --test storyboard <revision-id>. Edit if needed using workflow --test edit <revision-id> <edit-version> <storyboard-json>. Explicitly approve the reviewed version, submit prepare-media, and inspect status until completed. Use workflow --test manifest <revision-id> to record frozen hash and assets. Submit render while the intentional-failure test worker is running, verify failed status, unchanged manifest and preparedScenes, then stop that worker and start dev --test-workflow <project-id> in its place. Submit render again; confirm new job completes and same manifest is retained. Inspect configured data root exports/<export-id>/verification.json and play video.mp4. Stop worker with Ctrl+C. Run db:verify-lifecycle, db:verify, db:check <project-id returned by db:verify>. Only after full acceptance apply migration 004 to application DB. Never use intentional-failure mode on application DB.
