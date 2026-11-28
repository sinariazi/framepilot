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

Slice 3 verification pending: handler smoke submits and cancels queued/running jobs, checks fencing, retries failed and cancelled stages, completes synthetic generation, checks event order and safe fields, rejects duplicate/illegal stages and hides non-workflow queue records. Actual worker execution through HTTP and asset/export reads remain later acceptance steps.
