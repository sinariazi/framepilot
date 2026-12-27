# Local data lifecycle and privacy

> **Post-cleanup safety:** local CLI/temp MP4 deletion on 2026-12-27 removed historical reference renders despite absent database references. Do not repeat this heuristic. Require ownership and reference coverage across the database, filesystem manifests, CLI receipts, channel evidence and backups before any deletion; preserve anything ambiguous or still required for reproducibility. Git source preservation is not a media backup. See [the recorded outcome](development-handover.md#2026-12-27--active-production-handoff-after-preservation-and-cleanup).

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

Recoverable deletion (migration 027) hides a video without erasing any media. Migration 028 adds explicit permanent deletion for ordinary trashed projects, including native creator projects, plus an Empty Trash action (1–50 projects, all-or-none database transaction). It is **qualified and active in the local application** (image source 1fbc09ee; activation 3798c89d, backups/main-deployment-7j2en9vz). Isolated destructive tests passed; the release itself removed no live videos. Only idle workspaces can proceed. Review the exact project roster and measured logical export bytes, then type `DELETE PERMANENTLY`. A stale roster, restored/re-trashed project, changed fingerprint, active job/native reservation, incomplete worker staging cleanup or unrecognized export content blocks confirmation. Branded/channel-profile, hosted-generation and modular histories are deliberately blocked, preserving protected provenance and authorization evidence.

The database transaction removes project-owned revisions, job history, workflow/cache pointers, standard export metadata and channel/native membership; existing immutable snapshot guards allow only the confirmed trashed project in the receipt-creating transaction. Foreign keys remain enabled. The registered asset pool (including generated narration, shared artwork and previews), presets/styles, backups, native CLI directories, journals and unrelated data are **not** erased in this slice. No automatic GC or reclaimable-byte claim is made for those locations. The receipt stores the exact registered export bundle IDs and measured per-file hashes, plus candidate referenced registered asset IDs so later ownership review does not lose the association when project metadata disappears. Only known regular export files under the configured media root are eligible; no recursive removal, symlinks, hardlinks, mount crossings, arbitrary paths or unknown files. Cleanup happens after the database commits; an interruption leaves a pending receipt with an explicit Retry cleanup action. Logical file bytes are not an estimate of actual SSD free space or backup retention. After permanent deletion, project recovery requires a separate backup restore; no secure-erasure guarantee.

The next storage-management slice must establish explicit project asset ownership and reference auditing across retained revisions, manifests, jobs, previews, cache records, exports, CLI artifacts and backups before deleting registered media. No automatic deletion by age, missing row, or apparent directory name. Add archive-final-output and read-only Settings storage inventory separately. Do not run Docker volume prune, `docker compose down -v`, or recursively delete data to resolve low space.

For a full installation retirement, stop all native/container writers, identify the actual database volume, media root, workspace CLI data, temporary leftovers, backups and logs, then plan and explicitly authorize removal of each owned location. No destructive command is provided here. Removing one directory or database alone does not erase all copies, and SSD/cloud backup erasure is not guaranteed.

## Backups

Use the private, uniquely named dump procedure in the README. Coordinate database and filesystem copies with jobs stopped; a database dump does not contain media bytes. Preserve relevant configuration securely and verify a restore in an isolated database and media location before relying on it. Existing backup permissions must be checked separately; restrictive defaults for new files do not repair old files. Rotate private backups according to the operator's chosen retention policy.

## Coordinated recovery procedure (FP-035)

### Create a consistent backup

Use the actual configured media root and database, not assumed paths when overrides exist. For the verified default Compose layout, close creator sessions, wait until all jobs are terminal (inspect the jobs table and UI), stop native writers and stop only the application services. Confirm there are no other database client connections before copying. Keep the database running for the logical dump. Never copy a live PostgreSQL volume as a substitute for a logical backup. Record deployed image IDs and the source revision, configuration location, database/media fingerprints and at least one known export's metadata and byte hashes. Preserve the environment file and model acquisition information separately in private encrypted storage; do not print credentials.

From the repository root, after those checks, use a private unique backup directory. The following default-layout example deliberately does not automatically resume writers if a command fails. Review storage capacity first and stop if a symlink, special file or alternate data root needs separate handling.

```bash
(
  set -euo pipefail
  umask 077
  mkdir -p backups
  backup_dir="$(mktemp -d backups/framepilot-XXXXXXXX)"
  printf 'Private backup: %s\n' "$backup_dir"
  docker compose stop studio worker
  test "$(docker compose exec -T db psql -X -U framepilot -d framepilot -Atqc "SELECT count(*) FROM jobs WHERE status IN ('queued','running')")" = 0
  test "$(docker compose exec -T db psql -X -U framepilot -d framepilot -Atqc "SELECT count(*) FROM pg_stat_activity WHERE datname='framepilot' AND pid<>pg_backend_pid() AND backend_type='client backend'")" = 0
  test -d data && test ! -L data
  test -z "$(find data ! -type d ! -type f -print -quit)"
  docker compose exec -T db pg_dump -Fc -U framepilot -d framepilot > "$backup_dir/framepilot.dump.partial"
  mv "$backup_dir/framepilot.dump.partial" "$backup_dir/framepilot.dump"
  tar -cf "$backup_dir/data.tar.partial" data
  mv "$backup_dir/data.tar.partial" "$backup_dir/data.tar"
  (cd "$backup_dir" && shasum -a 256 framepilot.dump data.tar > SHA256SUMS && shasum -a 256 -c SHA256SUMS)
)
```

This is the documented core backup sequence, not a fully automated backup/restore utility. Record independent database and media manifests while writers are still stopped, then resume the same qualified containers with `docker compose start studio worker` and check readiness. If a step fails, retain partial evidence and investigate; do not treat a partial backup as recoverable. Keep backup copies off the workstation on trusted encrypted storage if protection from device loss is required. No off-device backup verified here.

### Recover without overwriting production

1. Verify dump/archive checksums against trusted saved manifests. Create a new private recovery directory; validate every archive entry before extracting: only expected relative paths below data/, regular files/directories, unique normalized names, no traversal, symlinks, hardlinks or special files. Match expected regular-file sizes and SHA-256 after extraction. Do not extract into the production workspace data root.
2. Start a uniquely named disposable PostgreSQL instance from the exact approved compatible image, new storage, new credentials and an isolated internal network. Publish no ports and mount no production volumes. Use temporary storage only for a test; a permanent recovery requires separate durable storage and capacity planning. Wait for readiness and restore the custom-format dump to the empty database using pg_restore --exit-on-error --no-owner --no-privileges. This assumes a newly initialized compatible role; recover any separately required privileges/configuration explicitly.
3. Compare restored table fingerprints with the backup's baseline. Start the qualified Studio image on the isolated network with a fresh DATABASE_URL targeting only the restored database. Mount the recovered data directory read-only, publish no ports, start no Worker and disable external Ollama access. Verify project list and historical export metadata, file bytes, range behavior and local-origin guards. Health will have additional warnings without writable data and models; do not treat this readback sandbox as render-ready.
4. Recheck database and media fingerprints after readback. Remove only the uniquely identified disposable containers/network; retain private evidence and verify production identities unchanged. A real cutover to recovered durable data is a separate operator-approved procedure, not an automatic overwrite or volume reset. Revalidate all relevant app/database/model settings and perform functional checks before resuming creation.

### Verified recovery evidence — 2026-12-02

Maintainer verified at af7fe80 using existing coordinated backup backups/fp053-migration-lZoS15ac. Both archive checksums passed; paths, types, uniqueness and sizes validated before extraction; all 807 regular-file hashes matched. Internal network, disposable exact approved PostgreSQL index ce8115080264... with tmpfs and no published ports; restored five-table fingerprints matched. Exact approved Studio index 53c8aa321794... used non-root runtime, only recovered read-only media bind mount and no published ports. Historical export c81c0db9-cf96-4531-b74e-605134301504 MP4/SRT/VTT (2002581/965/943 bytes) matched registered and backup fingerprints; project listing, range 206/416 and foreign-Origin guard passed. Recovered database and media unchanged after readback; disposable containers/network removed and production identities unchanged. Private evidence tmp/verification/fp035-recovery-dnboggad. No production restore or whole-machine disaster recovery performed. This demonstrates recovery of the tested snapshot, not ongoing validity of later backups. The documented core backup example above is a consolidation of the verified approach, not a separately executed new backup in this slice.
