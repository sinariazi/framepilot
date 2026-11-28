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

## Slice 3: registered attempts and verified publication

Migration 007 registers each render attempt under a unique UUID before creating files. The same ID names the private CLI staging directory, pending export and eventual published export. After rendering, exactly eight regular files are copied to pending output, bounded and SHA-256 hashed. The worker independently probes the copied MP4, decodes both streams, compares the frozen snapshot and checks the renderer's timing/peak report. A second fingerprint detects changes during verification. The 512 MiB video limit applies to output verification; free disk space is checked before rendering (1 GiB minimum), not continuously reserved. The queue completion transaction fences publication, renames pending output, creates the export and records its metadata. If the commit fails or its result is ambiguous, the registry reconciles the output based on committed export existence rather than deleting it blindly.

Maintenance runs every ten seconds between jobs and can be invoked explicitly with workflow reconcile. It retires attempts whose lease is no longer owned and waits at least 60 seconds before cleaning their registered paths. Published export directories are always preserved. No arbitrary directory scanning, no historical asset deletion, no pre-007 orphan removal. Use the same workspace/data directory for each database. This is process-crash recovery, not a power-loss/fsync guarantee. External session descendants remain a limitation.

```bash
pnpm --filter @framepilot/worker workflow --test attempts <job-id>
pnpm --filter @framepilot/worker workflow --test reconcile
pnpm --filter @framepilot/worker workflow --test export-info <export-id>
```

export-info rechecks the eight published file hashes against recorded metadata. Earlier exports lack this new metadata and remain unchanged.

## Slice 4: model release coordination

Before starting a render, the worker checks Ollama /api/ps, unloads only the configured model if it is running, and checks /api/ps again. Discovery and unload requests use the bounded diagnostic timeout. The structured status is logged and included in successful export metadata. If Ollama is unavailable or release cannot be confirmed, rendering a frozen snapshot can proceed; no other model is unloaded, no model is loaded solely to unload it. Cancellation remains interruptible. This is a best-effort memory optimization, not an exclusive reservation of memory.

## Verification (slices 1–3 workspace and migration checks passed; real render acceptance pending)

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

Slice 1 verified 2026-11-28 at 8aeccfc: 218 tests, workspace checks, migration 006 [6] repeat [], active cancellation, fencing, expiry, worker cancellation, durable events, queue crash recovery and workflow regression all passed. Slice 2 verified at 7a3733e: 5 watchdog tests and 223 total tests in 24 files, full workspace checks passed. Slice 3 verified workspace checks and 228 tests in 25 files plus test migration 007 [7], repeat [], queue/workflow regressions at 07a8a17. Actual database-backed reconciliation and publication still require real rendering. Slice 4 adds four model release tests; local verification pending.
