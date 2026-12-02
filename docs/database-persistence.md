# PostgreSQL persistence (FP-016)

Use the existing node-postgres driver (pg) and SQL rather than adding an ORM. Queue claim/lease work will need explicit PostgreSQL transactions. The storage package is server-only; no DB client in browser components. Pool max 4 per process, 5 s connection timeout and 15 s statement timeout. Always close CLI pools. Runtime loads DATABASE_URL from the existing ignored .env. Do not print credentials.

Versioned SQL migrations are explicit, transactional, serialized by a transaction advisory lock and recorded with SHA-256 checksums. Do not modify an applied migration; add the next version. Run migration commands explicitly, never on browser requests. This initial migration expects an empty application schema. No automatic destructive reset/down migration.

Projects, revisions, immutable asset metadata, job inputs and export metadata are persisted in five tables with composite project/revision foreign keys and uniqueness/indexes. Domain schema parsing is at repository boundaries. Media remains on disk. Export paths are generated under exports/<export-id>/video.mp4 relative to configured data root; the repository records metadata only and does not publish files. Export manifest SHA is of canonical schema-parsed compact JSON (not the CLI snapshot file hash). Real file verification and durable publication are FP-021/019. The smoke uses synthetic metadata and creates no files. Draft pointers, approval lifecycle and immutable snapshot protection are implemented separately in FP-017 (verification pending); job leasing, heartbeats and retries are FP-018. Existing CLI files are not imported automatically.

## Verify locally

```bash
docker compose up -d db
docker compose exec -T db pg_isready -U framepilot -d framepilot
docker compose exec -T db psql -U framepilot -d framepilot -tAc "SELECT 1 FROM pg_database WHERE datname='framepilot_test'"
```

If the last query returns no row, create the separate test database:

```bash
docker compose exec -T db createdb -U framepilot framepilot_test
```

```bash
pnpm --filter @framepilot/storage db:verify
```

This runs migrations on framepilot_test only, repeats migration (no changes), creates a project, revision, metadata, job and export in a transaction, updates draft and project, reads all five, verifies rollback on a failed foreign key, cross-project rejection, unique revision rejection and optimistic job status conflict. It leaves uniquely identified test records for restart verification; reruns use new IDs. No reset of application DB. Copy the projectId from its output, restart (not down -v), then check:

```bash
docker compose restart db
docker compose exec -T db pg_isready -U framepilot -d framepilot
pnpm --filter @framepilot/storage db:check <project-id>
```

Once these pass, explicitly migrate the local application database and repeat:

```bash
pnpm --filter @framepilot/storage db:migrate
pnpm --filter @framepilot/storage db:migrate
```

Expected: applied [1], then []. Existing installations may already have applied [1] after a previous run. Do not delete volumes. Run normal workspace formatting/lint/typecheck/test/build checks. Status: FP-016 verified 2026-11-28 (201 tests, real migration/CRUD/rollback, persisted records after database restart, clean application migration and repeat). Subsequent migrations may apply additional versions. See [revision lifecycle](revision-lifecycle.md) for migration 002 and updated smoke behavior.

## FP-035 — Fresh database verification (2026-12-02)

At 2c91195 the maintainer verified empty-schema installation on a disposable instance of the previously qualified PostgreSQL 16 image (index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a). Temporary database storage, fresh randomly generated credentials and dynamically assigned loopback port separated this instance from production. The application database and dedicated framepilot_test each applied migrations 1–11, and subsequent migration calls returned []. All five persistence, revision lifecycle, workflow, durable queue and API smoke suites passed in the test database. The application database project count remained zero. Production container/image identities unchanged. See [test strategy](test-strategy.md) for private evidence and scope. On a new installation at this source baseline expect eleven migrations, not only migration 001 as in the historical FP-016 instructions above. On an existing installation apply only pending migrations after coordinated backup and isolated upgrade verification; never edit applied migrations or reset production volumes to resolve migration errors. This verification does not establish a fresh-machine setup or full database/media disaster recovery.
