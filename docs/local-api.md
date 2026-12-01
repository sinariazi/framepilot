# Local application API (FP-022)

Slice 1: project and revision read/create foundation. The existing Next.js Studio owns the versioned HTTP API. No additional HTTP process, migrations or AI calls are required. The existing dev/start scripts bind to 127.0.0.1. This single-user API is not an authentication boundary; do not expose it to a network or reverse proxy.

| Method | Path                                  | Result                                                             |
| ------ | ------------------------------------- | ------------------------------------------------------------------ |
| POST   | /api/v1/projects                      | Create project and workflow draft; body {title, brief, theme}; 201 |
| GET    | /api/v1/projects?limit=50&after=ID    | Project list and nextCursor                                        |
| GET    | /api/v1/projects/ID?limit=50&after=ID | Project and revision summaries                                     |
| GET    | /api/v1/revisions/ID                  | Workflow revision, edit version, theme and safe stage status       |

Pagination is by ascending ID (C collation), limit 1–100; not chronological. Legacy records without a workflow can appear in project lists but do not have workflow revision detail. Requests use strict JSON schemas and a 64 KiB streaming body cap for create. Unknown or duplicate query parameters are rejected. Errors use {error:{code,message}} with sanitized text. Host and Origin checks restrict requests to HTTP loopback, cross-site fetches are rejected, no CORS is enabled. Local CLI callers may omit Origin. Responses are not cached. Pool is lazy and reused within the Studio process.

Slice 1 verified on macOS at 4b61946: frozen install, formatting/lint/typecheck/build and 232 tests in 25 files passed; real handler smoke project 00881ddb-03eb-40ab-9e87-efdf659d4541. Production Next.js HTTP returned 200, 400, 404 and 403 for list, invalid limit, missing project and cross-origin respectively. Application DB read only; empty project list expected. Build succeeded; collapsed build output prevents confirming absence of warnings.

Verification (repeat for each slice):

```bash
pnpm install --frozen-lockfile
pnpm format
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/studio api:verify
```

The smoke invokes the actual route handler core with framepilot_test and real database repositories, testing creation, readback, pagination, validation, request guard, size limits and missing resources. It leaves dedicated test records and does not touch application projects. No M3 closure until full API acceptance.

## Slice 2 — Revision editing and approval

| Method | Path                          | Request / result                                      |
| ------ | ----------------------------- | ----------------------------------------------------- |
| PATCH  | /api/v1/revisions/ID          | {expectedVersion, storyboard}; updated revision state |
| POST   | /api/v1/revisions/ID/approve  | {expectedVersion}; approved state                     |
| POST   | /api/v1/revisions/ID/fork     | {} or {theme}; 201 new draft                          |
| GET    | /api/v1/revisions/ID/manifest | Frozen manifest and checksum; 404 before preparation  |

The brief is immutable through this API slice. Editing requires generated or forked draft content; optimistic concurrency uses exact integer editVersion. Approval requires reviewed nonblank narration and matching version; forks require approved source and no existing project draft. Strict schema failures return 400, missing resources 404, known state/version conflicts 409; unexpected database/internal failures remain sanitized 500. Storyboard PATCH has a 2 MiB streamed limit; other JSON requests retain 64 KiB. Shared response contracts cover revision state, stage summaries and manifest; raw generation results and worker lease details are omitted.

Slice 2 verified on macOS at 41f83a5: full format/lint/typecheck/build and 232 tests in 25 files passed; real handler smoke project 51de08fd-6ae5-49b5-a401-24cee3b7c927, approved revision 3a58cb6a-3977-4eeb-acbc-db471a22add7 and fork a0572515-7fe6-4449-8b84-a38d664594fe. All reported revision assertions passed. The expanded smoke publishes a synthetic storyboard via real queue completion, races two writers, tests stale and invalid edits/approval, approves, forks, edits the fork and verifies source immutability. It checks 404 for unavailable manifests; successful frozen manifest retrieval will be exercised with media preparation in the full lifecycle acceptance. No actual AI/media calls in this slice. Job management and asset/export retrieval remain separate.

## Slice 3 — Durable job API

| Method | Path                      | Request / result                                 |
| ------ | ------------------------- | ------------------------------------------------ |
| POST   | /api/v1/revisions/ID/jobs | {kind}; 202 with jobId, revisionId, kind         |
| GET    | /api/v1/jobs/ID           | Safe job detail and progress                     |
| POST   | /api/v1/jobs/ID/cancel    | {}; 200 queued cancellation, 202 running request |
| GET    | /api/v1/jobs/ID/events    | Job ID and chronological durable events          |

Kinds: generate-storyboard, prepare-media, render. The API uses the existing default of three attempts. Submitting the same stage after failure or cancellation creates a new job; completed or active stages conflict. Running cancellation retains the slot until acknowledgement; repeated requests on an already terminal job return 409. Only managed jobs linked to a workflow are exposed. No lease token, worker ID, raw input or exception text is returned. Events use stored transition order; their size is bounded by monotonic integer progress and bounded attempts. No migrations or new worker implementation.

Slice 3 verified at 2b0f47d: format/lint/typecheck/build and 232 tests in 25 files passed; real handler smoke project b4d15b4c-5d27-40f9-b2e5-6d7846b201c4, revision 9bb44cb9-0516-4522-8fbb-bbd594c6a7f8, completed generation job 4494c0ca-105d-4e4f-8e3b-03661e869801. All job and previous revision assertions passed. Build warnings not fully visible. Verification coverage: handler smoke submits and cancels queued/running jobs, checks fencing, retries failed and cancelled stages, completes synthetic generation, checks event order and safe fields, rejects duplicate/illegal stages and hides non-workflow queue records. Actual worker execution through HTTP and asset/export reads remain later acceptance steps.

## Slice 4 — Asset and export retrieval

| Method | Path                          | Result                                                  |
| ------ | ----------------------------- | ------------------------------------------------------- |
| GET    | /api/v1/assets/ID             | Registered asset metadata                               |
| GET    | /api/v1/assets/ID/content     | Verified asset bytes                                    |
| GET    | /api/v1/exports/ID            | Export record, manifest and nullable verified artifacts |
| GET    | /api/v1/exports/ID/files/NAME | Allowlisted published file                              |

The existing asset store checks regular files, paths, signatures and hashes against its local metadata; the API also matches DB metadata. Assets are bounded to 64 MiB and buffered. Export reads require registered verification metadata (legacy records remain readable but file delivery returns 409). Each export request hashes the requested file using a bounded 64 KiB buffer before streaming from the same open file descriptor, checks inode/size/timestamps and rejects symlink/hardlink paths. Only eight known filenames are accepted, with fixed MIME types and content disposition for downloads. The configured data directory is trusted operator configuration. This does not defend against an adversarial local filesystem owner racing path changes or arbitrary writes. Hashing the entire export per range request trades latency for integrity; optimize only after measurement. Single bytes ranges, suffix/open-ended ranges, 206 and 416 supported; multipart ranges rejected. If-Range only matches the strong SHA-256 ETag. No cache, no arbitrary path reads.

Slice 4 verified at 8b4f883 (type correction 18973bc): frozen install, format/lint/typecheck/build and 232 tests in 25 files passed; real handler smoke project db1bdaba-4a36-4372-a790-a67d5dbb6bdb, approved revision 87017664-ba3b-4c27-999e-3de405f2ab0f. All asset/export/range/corruption/path and prior checks passed. Expanded smoke uses a temporary data directory and dedicated synthetic test DB records, WAV and MP4-signature fixture bytes, not a playable movie. Tests full/ranged bytes, missing/invalid paths, corruption, symlink and legacy metadata rejection. The temporary directory is removed, dedicated test DB records retained. Real rendered output and HTTP byte delivery were subsequently verified in slice 5.

## Slice 5 — Production HTTP acceptance runner

After building the workspace, stop any existing Studio and workers (including test workers). PostgreSQL, Ollama, Kokoro/Whisper models and FFmpeg must be available as in M2/FP-021.

```bash
pnpm --filter @framepilot/studio api:acceptance
```

The runner uses the actual built Next.js server on an automatically selected loopback port, with a test database URL derived from the local application URL. It asserts the database name and creates a unique marker, then confirms the marker via HTTP before any HTTP mutations. It starts the existing production worker with --test-workflow scoped to the new project. No test-only routes or production configuration changes. Both processes share the operator-configured data directory; dedicated random IDs preserve existing exports. No credentials printed.

The runner exercises invalid input and cross-origin rejection, creates a project over HTTP, cancels a queued generation and resubmits, waits for real Ollama generation, edits and approves an exact test revision, restarts the worker before media preparation, downloads and verifies registered real assets and the frozen manifest, renders, checks every published artifact hash over HTTP, checks 206 and 416, restarts Next.js and verifies persistence and MP4 hash again. The explicit approval is test automation, not a subjective editorial review. Polling is bounded to 30 minutes per stage; failures retain test records and output for diagnosis. SIGINT/SIGTERM aborts and stops only children started by the runner. Successful output includes project/revision/job/export identifiers, metadata, SHA-256 and a local video path for manual playback. Test records and the rendered export are retained. Existing application database is not modified. Worker crash recovery was tested separately in FP-021.

Slice 5 verified across initial and resumed executions; see final evidence below.

### First real run and resume

At 3643e64 (local formatting), the workspace and handler smoke passed. Real HTTP project 8c207793-7b59-4374-940a-8974fe306770, revision 88dc8ce8-3ebb-4d70-ae41-38007cb2c7f2: generation 2493b727-a50d-48de-a807-1bff5301ad86 completed attempt 1 (qwen3:4b, three scenes); edit/approval and worker restart succeeded; media a7112f07-a1cd-4797-8f29-89a7b87d129b completed attempt 1, all three cache misses generated new audio. Post-preparation assertion failed before render. Exact assertion was not logged. Resume mode validates persisted completed stages and queued cancellation on a dedicated acceptance project, does not repeat generation/approval/media, and checks HTTP bytes using identity encoding and explicit diagnostics. Resume subsequently succeeded; see final evidence below. Run only after no other test worker is active:

```bash
pnpm --filter @framepilot/studio api:acceptance --resume-prepared 88dc8ce8-3ebb-4d70-ae41-38007cb2c7f2
```

Resume is allowed only before rendering has been submitted. Prior-run flags refer to evidence from the first run, not actions repeated in resume. If an assertion fails, retain the exact stage and reason; do not regenerate automatically.

The first resume at 0c57e2b confirmed approved revision version 4, three prepared scenes and frozen manifest 8b240757-dcdf-4dc3-8aad-1f5df9e689b5. The first WAV response had the expected SHA-256 ETag but no Content-Length or Content-Encoding header (registered size 482252 bytes). The runner stopped on its overly strict header assertion before consuming the response. Content-Length is now optional, but if supplied must match; received byte count and SHA-256 remain mandatory. Range response Content-Range and actual bytes remain mandatory. No production API changes or media regeneration are required for this correction. The next resume completed successfully.

## Final acceptance — 2026-11-28

Verified at [16fb17e](https://github.com/sinariazi/framepilot/commit/16fb17e23bb56898aeb6a5330be913f7b7cb840b). Resume at 2c1d764 passed all three audio byte counts and SHA-256 hashes, real Remotion rendering, all eight export file hashes through actual HTTP, single byte ranges (206 and 416), Next.js restart and persisted revision/manifest/export readback including repeated full MP4 hash. The initial run had already verified HTTP creation, cancellation, generation, exact-version editing/approval and worker restart. The successful final event reported status verified and resumedPrepared true. All three jobs completed on attempt one.

| Evidence                   | Value                                                            |
| -------------------------- | ---------------------------------------------------------------- |
| Database                   | framepilot_test                                                  |
| Project                    | 8c207793-7b59-4374-940a-8974fe306770                             |
| Approved revision          | 88dc8ce8-3ebb-4d70-ae41-38007cb2c7f2 (v4)                        |
| Frozen manifest            | 8b240757-dcdf-4dc3-8aad-1f5df9e689b5                             |
| Canonical manifest SHA-256 | 3bd5ce4c205b1ccfbee9c701bd391e4117432e89dd922b625d6d41e66557a7f8 |
| Render job                 | 1464c10a-e0e7-44d5-bbe1-3ac0b3312a2f                             |
| Export                     | b457b66e-322a-4ea1-85eb-a4bda0205ada                             |
| MP4 SHA-256                | 89ed235e16dec3fac28e6223f1f6b510d08e2e32923565326309bb4546c95c08 |
| MP4 bytes                  | 1561255                                                          |
| Video                      | H.264 1920x1080 30 fps, 814 frames, 27.133333 s                  |
| Audio                      | AAC 48 kHz stereo, 27.136 s, peak -6.8 dBFS                      |
| Render elapsed             | 46842 ms                                                         |
| Model release              | not-loaded                                                       |

Independent verification: workflow --test export-info rechecked eight files; historical FP-020 checksum list eight OK; manual playback confirmed audible narration, synchronized captions, correct animations and complete playback. Final format:check, lint, typecheck, test and build all passed, 232 tests in 25 files. Build output was partially collapsed; no warning-free claim. No new migrations. M3 gate passed with FP-021 crash-recovery evidence. The application API is verified, not a network authentication boundary; full-file checksum cost and local filesystem trust limitations remain as described above. Acceptance passed across resumed runs, not one uninterrupted run.

## FP-032 diagnostics boundary

The separate /api/health endpoint uses the same local-origin predicate as the versioned API. Unauthorized origin or authority is rejected before probes. Concurrent accepted diagnostics share active work; later refreshes execute new probes. See [security review](security-review.md) for limitations and acceptance. These checks do not replace authentication or loopback network binding.

## FP-032 — JSON request resource limits

Existing 64 KiB and 2 MiB JSON body limits are supplemented by a 10-second total body-read deadline and a 16,384-chunk cap, including empty chunks. A stalled body returns HTTP 408 (REQUEST_TIMEOUT); exceeding byte or chunk limits returns 413; caller cancellation returns sanitized 400 when a response can still be delivered. The deadline starts when the handler begins reading, not when the underlying HTTP socket opens. Cancel rejected streams without awaiting their underlying cancellation callback, release the reader lock, and remove abort listeners and timers. These are per-request application safeguards, not socket-level slowloris protection, process-wide concurrency quotas or global rate limits. Some existing revision routes perform bounded database lookups before reading their bodies. No new public network exposure is supported.
