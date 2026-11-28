# Job reliability and cancellation (FP-021)

## Slice 1: durable cancellation and transition events

Migration 006 adds cancel_requested_at and job_events. Queued cancellation is terminal immediately; running cancellation records a request and retains the global slot. Workers check the request on heartbeat (at most one second between checks, subject to database latency), abort their handler and acknowledge cancellation after it settles. Completion, progress and checkpoint writes require an unexpired lease without a cancellation request. Failure resolves to cancelled rather than retrying if a request is pending. Expired requested jobs become cancelled rather than requeued. The database constraint prevents a requested job from becoming completed, and the request timestamp is immutable. If completion commits before a request, cancellation is rejected rather than rewriting the completed export.

Job events are persisted transactionally for claims, actual progress changes, cancellation requests, retries and terminal transitions. No raw exception text, paths, secrets, prompt contents or subprocess output are stored. Claim/terminal timestamps support timing reconstruction; earlier jobs are not retroactively backfilled. Export-specific metadata and process-tree supervision are subsequent slices.

```bash
pnpm --filter @framepilot/worker workflow --test cancel <job-id>
pnpm --filter @framepilot/worker workflow --test events <job-id>
pnpm --filter @framepilot/worker workflow --test summary <revision-id>
```

Cancel takes a **job ID**, not a revision ID. Omit --test only for intended application jobs. A running request is not yet terminal; inspect summary until status is cancelled. A cancelled stage can be submitted again as a new job against the same immutable input. Never edit terminal job rows.

## Slice 2: renderer process supervision

The worker spawns an independent Node watchdog which launches the render subprocess in a dedicated POSIX process group. The watchdog remains responsive while the renderer uses synchronous subprocesses. Parent stdin EOF (including worker SIGKILL), timeout and abort cause process-group SIGTERM followed by SIGKILL after 500 ms. Output is discarded rather than persisting untrusted raw logs; terminal errors remain sanitized. macOS and Linux only. Descendants that deliberately establish another session or process group are outside this guarantee; real Chromium behavior must be verified. Ordinary render attempts clean their staging directories in finally after the watchdog exits. A hard worker kill may leave directories and unpublished export files; crash reconciliation remains a subsequent slice.

## Verification (slice 1 passed; slice 2 pending)

Stop any previous test worker. From the workspace root:

```bash
pnpm install --frozen-lockfile
pnpm format
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/worker verify:queue
pnpm --filter @framepilot/storage db:verify-workflow
```

The queue smoke applies 006 to framepilot_test, verifies repeat migration, cancellation of an active lease, publication/checkpoint/progress fencing, retained global slot, cancelled expiry without retry, a real synthetic worker observing the request, durable event order, and existing queue crash recovery. All use dedicated test records; no actual provider/render invocation in this slice. Leave the application database at migration 005 until FP-021 acceptance. Do not run the new worker against an unmigrated application database.

## Remaining FP-021 work

- Supervise the real renderer and descendants on abort, timeout and worker loss.
- Track render attempt staging and safely recover unpublished artifacts without deleting registered historical exports.
- Persist verified output metadata and meaningful execution timings; bound resource use and verify model release where applicable.
- Demonstrate real cancellation/retry, worker restart and a verified completed export, then run all regressions and apply the final migration to the application DB.

Slice 1 verified 2026-11-28 at 8aeccfc: 218 tests, workspace checks, migration 006 [6] repeat [], active cancellation, fencing, expiry, worker cancellation, durable events, queue crash recovery and workflow regression all passed. Slice 2 adds five watchdog tests including real descendant and parent-kill cases. Full FP-021 acceptance remains pending.
