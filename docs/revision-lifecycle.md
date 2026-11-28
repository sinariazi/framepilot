# Project revision lifecycle (FP-017)

Migration 002 is additive; never edit migration 001. It adds a unique draft index, draft edit version, optional model/prompt version metadata, frozen manifests and database triggers. Existing FP-016 records are preserved; legacy single drafts get a pointer. Migration fails transactionally if duplicate drafts already exist; resolve those explicitly before retrying. New render jobs require a frozen manifest; old FP-016 test-only jobs without one remain readable but cannot be resolved through the new rendering service. No automatic CLI import.

Use ProjectLifecycle from @framepilot/storage. createProject creates a project and first draft in one transaction. editDraft requires the current revision ID and editVersion; it replaces the complete brief and optional storyboard (omitting storyboard clears it). Omitted provenance preserves previous values; callers may explicitly clear or supply model/prompt version. approve requires the current version and storyboard, clears the pointer and approves without changing content. forkDraft copies an approved revision into the next numbered draft; one draft per project. Project row locks serialize lifecycle actions and edit_version prevents stale edits. Low-level repositories are infrastructure primitives, not the editor API; updateDraft requires an expected version. Approved rows are immutable via DB triggers, including direct SQL update/delete.

Compile a manifest from the approved storyboard via existing timeline tools, using its project/revision IDs. freeze checks exact title, format, theme ID and ordered scene content, validates manifest and registered asset metadata, then stores a canonical parsed compact JSON checksum. The same ID/content is idempotent; ID reuse with different content fails. Component version is embedded in the manifest. The actual theme values, audio/caption metadata and seed are frozen with the snapshot, but content-level approval of those media is a later workflow step. No file bytes are verified here; real file integrity and publication belong to FP-019/021. manifestForJob reads the frozen snapshot and checks checksum/identity, not current draft. New render job inputs are immutable and exports must exactly match the completed job snapshot. This is metadata-level isolation; no new renderer invocation or worker yet. Direct database owner operations (TRUNCATE, dropping triggers, etc.) are outside the trusted local runtime boundary.

## Verification

```bash
pnpm --filter @framepilot/storage db:verify-lifecycle
pnpm --filter @framepilot/storage db:verify
```

The first command uses only framepilot_test, applies migration 002 if needed, checks stale/concurrent edits, approval, provenance, fork, immutable approved and frozen rows, rejected missing snapshot, altered export and changed job input, and preservation of running and completed snapshots across later edits. Synthetic fixture; no actual media export. The second repeats FP-016 CRUD/rollback verification with the updated snapshot prerequisite. Existing legacy db:check records remain readable. Test runs leave unique records. After verification:

```bash
pnpm --filter @framepilot/storage db:migrate
pnpm --filter @framepilot/storage db:migrate
```

Expected [2] then [] for an existing v1 application database. Fresh DB applies [1,2]. Status: verified 2026-11-28 (206 tests, real PostgreSQL lifecycle and FP-016 regression verification, migration 002 and repeat, clean push). Subsequent migrations may apply additional versions.
