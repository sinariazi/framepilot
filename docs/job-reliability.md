# Job reliability and cancellation (FP-021)

## Slice 1: durable cancellation and transition events

Migration 006 adds cancel_requested_at and job_events. Queued cancellation is terminal immediately; running cancellation records a request and retains the global slot. Workers check the request on heartbeat (at most one second between checks, subject to database latency), abort their handler and acknowledge cancellation after it settles. Completion, progress and checkpoint writes require an unexpired lease without a cancellation request. Failure resolves to cancelled rather than retrying if a request is pending. Expired requested jobs become cancelled rather than requeued. The database constraint prevents a requested job from becoming completed, and the request timestamp is immutable. If completion commits before a request, cancellation is rejected rather than rewriting the completed export.

Job events are persisted transactionally for claims, actual progress changes, cancellation requests, retries and terminal transitions. No raw exception text, paths, secrets, prompt contents or subprocess output are stored. Claim/terminal timestamps support timing reconstruction; earlier jobs are not retroactively backfilled. Export metadata and process-group supervision are described below.

```bash
pnpm --filter @framepilot/worker workflow --test cancel <job-id>
pnpm --filter @framepilot/worker workflow --test events <job-id>
pnpm --filter @framepilot/worker workflow --test summary <revision-id>
```

Cancel takes a **job ID**, not a revision ID. Omit --test only for intended application jobs. A running request is not yet terminal; inspect summary until status is cancelled. A cancelled stage can be submitted again as a new job against the same immutable input. Never edit terminal job rows.

## Slice 2: renderer process supervision

The worker spawns an independent Node watchdog which launches the render subprocess in a dedicated POSIX process group. The watchdog remains responsive while the renderer uses synchronous subprocesses. Parent stdin EOF (including worker SIGKILL), timeout and abort cause process-group SIGTERM followed by SIGKILL after 500 ms. Output is discarded rather than persisting untrusted raw logs; terminal errors remain sanitized. macOS and Linux only. Descendants that deliberately establish another session or process group are outside this guarantee; the observed real-render process listing is not an exhaustive Chromium audit. Ordinary render attempts clean their staging directories in finally after the watchdog exits. A hard worker kill may leave directories and unpublished export files; the registered-attempt reconciliation below handles these paths.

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

## Verification — passed 2026-11-28

Verified source: 41dc35b. On the maintainer's macOS ARM64 machine, all workspace checks passed, including 232 tests in 25 files. Test DB migrations 006 and 007 were applied separately with empty repeat migrations.

```bash
pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/storage db:verify
pnpm --filter @framepilot/storage db:verify-lifecycle
pnpm --filter @framepilot/storage db:verify-workflow
pnpm --filter @framepilot/worker verify:queue
```

The final four database/queue regressions all returned verified on framepilot_test. Persistence project da0b84cb-86bd-4383-a0bb-4605935f6984; lifecycle project 329f52af-f763-43fb-a3a9-18dadc9cab16; workflow project 9230c6a1-60d9-49a5-9798-9a2cff948169; queue job 4212db61-dc32-480d-a19a-879c360d4106. All reported assertions passed, including cancellation fencing, expired cancellation, durable events, worker recovery and historical isolation.

### Real render acceptance

Test project b8bb72c0-de83-4d74-a8d3-3b4b459f265c. All timestamps in persisted events are UTC.

- Cancellation: job cd929205-1e93-4416-a027-65f7b72e298c cancelled while Remotion was active, progress 5%, acknowledgement in 1.084 seconds. No export, no completed event. Attempt a8ce5e3c-494c-4354-b16c-c44de2159af9 retired at 18:46:02.968 and cleaned at 18:47:03.985; all registered paths absent.
- Worker crash: SIGKILL of actual test worker during job 68c9d285-85c5-41f8-8b7b-ba2ec9b40157. No matching worker/watchdog or attempt-specific process in subsequent listing; abandoned staging existed, job still running and no export. Lease expiry persisted at 18:55:41.048, attempt 2 claimed, completed at 18:56:29.965. Same job and frozen manifest, three prepared scenes unchanged. Both attempts retired/cleaned; first attempt paths absent, published export preserved.
- Model release: qwen3:4b loaded with 10-minute keep-alive, Ollama reported 3.2 GB. Job c88c8fe7-2470-445d-8a58-2714a88a47e7 claimed from durable queue after worker start; worker logged released, ollama ps empty, completed attempt 1. Export metadata recorded released.
- Historical export ac465b7d-dcf7-431b-9535-72f9e991ec82: all eight SHA-256 checks passed before and after the tests.

| Verified export  | Crash recovery                       | Model release                        |
| ---------------- | ------------------------------------ | ------------------------------------ |
| Export ID        | 199d7edb-710c-4e28-9ae6-dc445f2980c0 | ccdef8c2-1ec9-4e1c-b44b-74075492a9cb |
| Video            | H.264 1920x1080 30 fps               | H.264 1920x1080 30 fps               |
| Frames / seconds | 837 / 27.9                           | 773 / 25.766667                      |
| Audio            | AAC 48 kHz stereo                    | AAC 48 kHz stereo                    |
| Decoded peak     | -6.3 dBFS                            | -6.3 dBFS                            |
| Render time (ms) | 48065                                | 44191                                |
| MP4 bytes        | 1777648                              | 1670901                              |
| Model release    | not-loaded                           | released                             |
| File integrity   | 8/8                                  | 8/8                                  |

Frozen manifest hashes: recovery 39f2e1c794cdfda15c437532e4d00a795c1e2eb802813c057f5be2372f8ac25b; model release 4043a03e9d56a5ef424c381fec5c02bbe7303303a44c0587923c788c9c385ac2. Both MP4s passed probe and decode and were opened by the maintainer. Explicit subjective playback confirmation was not reported; technical file validity is verified, not visual quality.

### Application migrations

After real acceptance, application database migration returned applied [6,7]; second run applied []. PostgreSQL container healthy. The final regression commands above ran against the separate test database, not production project records. Stop the worker before migrating; do not run code requiring migration 007 against an older schema.

### Boundaries

Cancellation and crash recovery have been tested on macOS; this does not prove termination of every independently detached descendant, hard disk quotas, exclusive model memory allocation or power-loss durability. Earlier exports without export_artifacts metadata remain unchanged. New API/UI integration is FP-022 and later tasks.

Narrated render deadlines now scale with the validated measured frame count: the renderer gets max(900000, 120000 + frames * 120) milliseconds, capped at 3600000; each decode gets max(120000, frames * 20) milliseconds, capped at 600000. The supervised renderer budget adds its render and audio-decode budgets plus 80000 ms for staging/probe/cleanup. Its absolute ceiling and the independent watchdog ceiling are both 4280000 ms. Short-input budgets stay unchanged; the worker's additional full decode uses its separate bounded decode budget. The 30-second queue lease, heartbeat, cancellation and parent EOF handling are unchanged. Metadata bounds accommodate the new hard cap. These are execution limits, not promised throughput, and long inputs can still time out. See docs/performance-benchmark.md.
