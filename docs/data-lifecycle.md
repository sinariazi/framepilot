# Local data lifecycle and privacy

FramePilot is a single-user local workstation application. Local storage is not encrypted by FramePilot; use OS disk encryption, restricted local account access and private backups. The configured local roots and operator are trusted. Do not expose Studio or the database to a network. Local origin checks are not authentication.

## Persistent data inventory

| Location                                                            | Data and retention                                                                                                                                                                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PostgreSQL database (Compose named postgres_data volume by default) | Project titles, briefs, storyboards, revisions, job inputs/results/events, frozen manifests, export metadata and cache pointers. Persistent until an explicitly managed removal.                                               |
| Configured FRAMEPILOT_DATA_DIR/assets                               | Immutable media bytes and metadata, including narration and voice previews; potentially shared by cached or historical revisions. No automatic asset garbage collection.                                                       |
| Configured FRAMEPILOT_DATA_DIR/exports                              | Published MP4, captions, manifest, approval and verification metadata. Published historical exports are preserved.                                                                                                             |
| Workspace data/cli                                                  | Standalone CLI draft and render artifacts, scripts, event logs and worker render-attempt staging. Registered retired worker attempts are reconciled after a grace period; standalone CLI history is not automatically removed. |
| Local OS temporary directory and .pending-* directories             | Media provider intermediate files, staged assets and exports. Normal cleanup uses finally; hard crashes may leave unregistered leftovers. Do not assume every pending directory is orphaned.                                   |
| Workspace .env, model files, backups, container/native logs         | Credentials, local model artifacts, copied content and operational metadata. Native terminal and backup retention is operator-managed.                                                                                         |

Native and container installations can share the database and bind-mounted data. The default repository data, backups, models and environment files are gitignored. Custom data locations must also be kept private and excluded from source control. Some integration tests use a separate database but may leave local fixtures; a database label alone is not proof that a filesystem artifact can be deleted.

## Logging and disclosure

Reviewed API and worker production error paths return or log sanitized messages, codes and operational identifiers rather than raw driver errors, prompts or narration. Job/scene/asset IDs, timing, provider/model details and cache outcomes may still be sensitive metadata. Explicit developer smoke commands and direct CLI tools can print generated content, paths or full media results; do not treat their output as safe to publish. Renderer watchdog discards subprocess output in worker mode; native CLI may print subprocess output. Logs are not encrypted. Do not share resolved Compose configuration, environment files, database dumps, raw logs or private generated content without review.

Compose json-file rotation is set to 10m and three files per container. It does not delete project data or bound native logs, database WAL, Docker images or external logging systems.

## Non-destructive capacity inspection

The health report checks writable configured media storage and warns below 1 GiB free, matching the worker's existing minimum before rendering. The worker also checks workspace CLI storage. A warning is not a disk reservation, cumulative quota or proof that a render will fit. Database volumes and temporary storage may be on different filesystems.

For the default repository layout, inspect sizes manually from the repository root:

```bash
df -h data
du -sh data
docker system df
docker compose exec -T db psql -U framepilot -d framepilot \
  -c 'SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size;'
```

Use the actual configured media root if different, and inspect workspace data separately. These commands do not remove files or print project records. Directory size calculation may be expensive; do not put it on the frequently polled health endpoint. Database size and filesystem allocation are different metrics and may overlap.

## Retention and deletion policy

MVP retention is indefinite for project data, revisions, published exports and reusable assets. There is no project deletion API, per-project erase workflow, automatic asset collection, cumulative storage quota, encryption-at-rest implementation or verified secure erasure. This is not a GDPR deletion guarantee. A single file can be referenced by multiple historical or cached records; deleting by age or apparent directory name is unsafe.

Before any future deletion implementation, enumerate references across revisions, manifests, jobs, previews, cache records, exports and backups; stop or fence active work, dry-run the candidate set, require explicit confirmation, preserve unrelated references, and test recovery. Do not delete assets based solely on the absence of a matching database row. Do not run docker compose down -v, prune volumes, or recursively delete data to resolve low space.

For a full installation retirement, stop all native/container writers, identify the actual database volume, media root, workspace CLI data, temporary leftovers, backups and logs, then plan and explicitly authorize removal of each owned location. No destructive command is provided here. Removing one directory or database alone does not erase all copies, and SSD/cloud backup erasure is not guaranteed.

## Backups

Use the private, uniquely named dump procedure in the README. Coordinate database and filesystem copies with jobs stopped; a database dump does not contain media bytes. Preserve relevant configuration securely and verify a restore in an isolated database and media location before relying on it. Existing backup permissions must be checked separately; restrictive defaults for new files do not repair old files. Rotate private backups according to the operator's chosen retention policy.
