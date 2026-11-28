# Workflow orchestration (FP-019)

First implementation slice: migration 004 adds per-revision workflow runs, job links and per-scene speech/caption checkpoints. WorkflowService creates projects, validates and submits stages, checks approval prerequisites, tracks the current job per stage and allows resubmission of failed/cancelled stages. Generation publication requires the original draft version. Queue completion accepts a database transaction callback: job completion and the result commit or roll back together. Checkpoints use a current lease token and a row lock. Frozen manifests and historical exports keep existing DB protections.

The worker remains test-only in this slice. Real Ollama, Kokoro, Whisper and narrated-render handlers, actual file validation, render subprocess isolation and a full real workflow are the next slice of FP-019. Do not submit production jobs yet. Checkpoint methods are internal trusted infrastructure; callers must validate media bytes and records before writing. No cross-revision cache reuse (FP-020), active cancellation or orphan cleanup (FP-021).

## Verify foundation

```bash
pnpm install --frozen-lockfile
pnpm format && pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @framepilot/storage db:verify-workflow
pnpm --filter @framepilot/worker verify:queue
```

Test database only. Expect migration [4] then [], invalid transitions/duplicate submission rejected, deliberate publication failure rolls back both job and workflow result, new stage job accepted after failure. No application migration until the full FP-019 acceptance. Status: first slice pending local verification.
