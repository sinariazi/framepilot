# Local application API (FP-022)

Slice 1: project and revision read/create foundation. The existing Next.js Studio owns the versioned HTTP API. No additional HTTP process, migrations or AI calls are required. The existing dev/start scripts bind to 127.0.0.1. This single-user API is not an authentication boundary; do not expose it to a network or reverse proxy.

| Method | Path                                  | Result                                                             |
| ------ | ------------------------------------- | ------------------------------------------------------------------ |
| POST   | /api/v1/projects                      | Create project and workflow draft; body {title, brief, theme}; 201 |
| GET    | /api/v1/projects?limit=50&after=ID    | Project list and nextCursor                                        |
| GET    | /api/v1/projects/ID?limit=50&after=ID | Project and revision summaries                                     |
| GET    | /api/v1/revisions/ID                  | Workflow revision, edit version, theme and safe stage status       |

Pagination is by ascending ID (C collation), limit 1–100; not chronological. Legacy records without a workflow can appear in project lists but do not have workflow revision detail. Requests use strict JSON schemas and a 64 KiB streaming body cap for create. Unknown or duplicate query parameters are rejected. Errors use {error:{code,message}} with sanitized text. Host and Origin checks restrict requests to HTTP loopback, cross-site fetches are rejected, no CORS is enabled. Local CLI callers may omit Origin. Responses are not cached. Pool is lazy and reused within the Studio process.

Verification (pending local execution):

```bash
pnpm install --frozen-lockfile
pnpm format
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/studio api:verify
```

The smoke invokes the actual route handler core with framepilot_test and real database repositories, testing creation, readback, pagination, validation, request guard, size limits and missing resources. It leaves dedicated test records and does not touch application projects. HTTP server wiring still needs a separate local smoke. Editing, approval, job submission/cancellation, assets and exports will be added in subsequent slices. No M3 closure until full API acceptance.
