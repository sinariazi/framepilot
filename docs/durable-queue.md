# Durable queue and worker (FP-018)

Use PostgreSQL, not a separate broker. Migration 003 adds queue fields and indexes without altering migrations 001/002. Earlier repository-created jobs remain unmanaged for legacy integration checks; new processing jobs must use DurableJobQueue.enqueue. Legacy updateStatus cannot modify managed jobs. Job input is immutable. Terminal managed rows cannot be updated through normal SQL. No reset or migration of historical smoke jobs into real processing.

Claim is a transaction: a database-wide advisory lock serializes stale recovery and the single heavy-workload slot check, then a candidate is selected using FOR UPDATE SKIP LOCKED ordered by availability/creation/ID. Supported kinds filter selection, not the global slot. Each claim increments attempt and sets a fresh lease token, worker ID, heartbeat and expiration using database time. Default lease 30 s, heartbeat approximately every third of lease, default 3 attempts, max 5. Retryable handler failures back off 1/2/4/8 seconds as applicable; expired claims requeue immediately unless attempts exhausted, in which case they fail. Progress is 0–99 while running and 100 on completion. Retry clears progress. Every owner write requires the current unexpired token. Queued cancellation is supported. FP-021 adds running cancellation requests and durable job events; local verification is pending. See [job reliability](job-reliability.md). SQL errors are not exposed by the CLIs.

Worker loop in apps/worker/src/worker.ts uses injected async handlers with AbortSignal, progress reporting, heartbeat and cooperative shutdown. It aborts on lost ownership and does not complete that lease. Lease fencing protects database status, not arbitrary external side effects: a paused or uncooperative old process may continue after lease expiry. Stage-specific artifact fencing/idempotency, subprocess termination and recovery are FP-019/021. The global slot limits valid managed leases, not unmanaged legacy jobs or standalone CLI commands. FP-019 adds production handlers; default dev/start claims only jobs explicitly linked to workflow runs. Test smoke mode remains isolated. Worker scripts use tsx (existing workspace dependency) and typechecked source, rather than emitting JS that cannot resolve source-only workspace packages. Deployment bundling is deferred to FP-046.

## Verification

```bash
pnpm install --frozen-lockfile
pnpm format
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/worker verify:queue
```

The integration command derives the separate local framepilot_test database, runs migrations and repeat, and exercises competing claims using two pools, shared slot, persisted progress, wrong token, legacy update guard, completion, queued cancellation, retries and expired final attempt. Then it starts a separate test-only worker process, waits for persisted progress and heartbeat renewal, SIGKILLs it, waits for lease expiry, restarts a new process and checks the same job completes at attempt 2 with progress 100. No fake completion of application jobs; no actual AI/render stage is called. Unique test records are retained. A prior interrupted test can hold the single slot until its lease expires. No destructive reset.

Repeat db:verify-lifecycle and db:verify from @framepilot/storage, then db:check for the existing legacy project. Only after success apply db:migrate twice to the application DB (expected [3], then []). Status: verified 2026-11-28 (211 tests, real database and killed/restarted worker verification, regression checks and main migration 003).
