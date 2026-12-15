# FramePilot — Private local operation

> **Historical procedures:** this file preserves earlier deployment and qualification evidence. For current feature availability and read-only installation checks use the [capability catalog](capability-catalog.md) and [frozen foundation](frozen-creator-foundation.md). Do not use the old candidate image IDs, migration levels, rebuild or cutover commands as instructions for the current Mac. New activation requires exact-image security, backup/rollback and approval; the latest branded candidate is not activated.

Status: 2026-12-04, FP-035 private local qualification retained; FP-036 coordinated production deployment verified on migration 12. Intended for the maintainer's own trusted local workstation. The current deployment is usable; public installer/image distribution remains blocked by FP-055. No public hosting, untrusted media, employer/client licensing assumption or distribution clearance.

## Supported and tested environment

- Maintainer environment: Apple Silicon M4, 16 GiB unified memory, macOS ARM64, Node 22.15.1 and pnpm 12.25.1; native Ollama (historical Qwen qualification; Gemma cutover pending), native FFmpeg 9.1. Docker Desktop Linux ARM64 containers, PostgreSQL 16, Studio 2 GiB and Worker 6 GiB memory limits, render and inference concurrency one. Native and container topic-to-video workflows previously verified.
- GitHub-hosted Ubuntu 24.04 source CI: Node 22.23.5, pnpm 12.25.1, 540 Vitest, five comparator tests, 34 Chromium fixture tests and workspace build verified at 2c91195. This is not a Linux desktop/production renderer support claim.
- Other platforms, a fresh machine, a fully offline installation and canonical rebuilt images are not qualified by the current evidence. Dependency caches were reused in the fresh local clone test. Initial installation needs network access. The 16 GiB Mac is a tested baseline, not a minimum or guarantee.
- Keep one heavy workload at a time. Check real host storage and memory pressure, not container statfs capacity. Do not increase default concurrency on the strength of the diagnostics display.

## 1. Existing verified installation: preferred daily workflow

Use the current qualified local images, not a rebuild. Start native Ollama first, verify the model and three media files, and check aliases against the approved indexes:

```bash
ollama list
shasum -a 256 -c docs/model-checksums.sha256
docker context show
docker image inspect --format '{{.Id}}' framepilot-studio:latest
docker image inspect --format '{{.Id}}' framepilot-worker:latest
docker image inspect --format '{{.Id}}' postgres:16
docker compose config --quiet
df -h .
docker system df
```

Expected approved indexes:

- Studio: sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88
- Worker: sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da
- PostgreSQL: sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a

Check existing database container/volume and data mounts against [container deployment](container-deployment.md). If anything differs, stop and investigate; do not retag an unknown image or automatically rebuild. Ensure no native Studio/Worker is running, then start the qualified local stack:

```bash
docker compose --profile app --profile worker up -d --no-build --pull never --wait
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health | python3 -m json.tool
docker compose logs --tail=40 worker
```

Open http://127.0.0.1:3000. HTTP 200 with diagnostic degraded solely from the physical-host-storage-unverified warning is expected in the current containerized Studio; Docker healthy does not mean all dependency checks passed. Check the other nine diagnostics and Worker readiness. When done, allow jobs to finish and use `docker compose stop studio worker` (or stop db as well if no other local clients need it). Do not use down -v. Keep the approved images, both previous application image tags and database volume. FP-037 introduced no database migration; migration 12 remains applied. Before reverting to FP-036, inspect compatibility with any new scene values and preserve newer production data; never automatically restore a stale backup or restart the old Worker with native generation enabled. See [container deployment](container-deployment.md) for exact identities and rollback procedure.

## 2. New source checkout: setup path

Use only a new isolated environment or an intentional new installation; the default Compose project name and ports are shared with the existing workstation installation. Do not start a second default Compose stack against existing volumes. Do not copy production credentials or data into a test checkout. On the existing workstation, use the previously tested disposable-instance verification procedure instead.

Install Git, Node 22 LTS (at least 22.13, below 23), Docker with Compose, native Ollama, Python 3 and FFmpeg as appropriate from trusted upstream sources. For native media execution install the dependencies in [local speech](local-speech.md) and [caption alignment](caption-alignment.md) including Python 3.12, espeak-ng and whisper-cli. For locally built container execution the Dockerfile supplies Linux media runtimes; no native Python venv is mounted. A new build needs exact-image security/functional reassessment before deployment.

```bash
git clone https://github.com/sinariazi/framepilot.git
cd framepilot
npm install --global --ignore-scripts pnpm@12.25.1
pnpm --version
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

For browser checks install Chromium with `pnpm test:e2e:install` then run `pnpm test:e2e`; use the isolated fixture port 3101. On Linux the CI workflow installs browser OS dependencies as well. See [test strategy](test-strategy.md) for coverage boundaries. Generated Next declaration changes are not to be committed as source.

For the new installation only, copy .env.example to .env if it does not exist. Generate a random hexadecimal password with openssl rand -hex 24, replace both password placeholders with the same value privately, restrict file permissions (chmod 600 .env), and keep DATABASE_URL consistent with POSTGRES_PORT. Never overwrite an existing .env or print resolved Compose secrets. Changing .env does not rotate a previously initialized DB password.

Start native Ollama, disable its cloud features using its documented configuration and explicitly obtain `gemma4:12b` from the official registry. Confirm `ollama list` and `curl -fsS http://127.0.0.1:11434/api/tags`. Keep remote opt-in off. Obtain the two exact Kokoro assets and Whisper model using the linked setup docs and check `shasum -a 256 -c docs/model-checksums.sha256`. Stop on missing files, directories in place of files or hash mismatch. No weights or private data should be committed or built into images.

For a new default local database with no conflicting stack:

```bash
docker compose config --quiet
docker compose up -d --wait db
pnpm --filter @framepilot/storage db:migrate
pnpm --filter @framepilot/storage db:migrate
```

Review the database image before first startup. A new empty application schema at this source baseline applies migrations 1–12, then []; existing databases apply only pending versions after a coordinated backup and isolated upgrade test. The fresh database verification used the already approved PostgreSQL index, not an arbitrary new pull. See [database persistence](database-persistence.md). For integration smokes use a separate framepilot_test database in an isolated instance; never point test commands at a remote or production database.

For native operation, prepare writable data and the native speech environment, then launch `pnpm dev:worker` and `pnpm dev` in separate terminals; check diagnostics at the same local URL. Do not simultaneously operate container replacements. To build Linux app images locally, follow [container deployment](container-deployment.md), with capacity checks, new image identities, fresh SBOM/security assessment and actual isolated media/render acceptance before use. The current Studio and Worker are specifically approved local derivatives, not distributable images or proof that a canonical rebuild has the same dependencies.

## 3. First real creator project

Use the Studio project creation form with the example brief in [examples/creative-brief.json](../examples/creative-brief.json): English, educational tone, 30-second target, 1920x1080 at 30 fps. Generate a draft, check factual claims, edit scenes and narration, preview a voice, approve the revision, prepare media, review captions and timeline, preview, then render. Review the actual MP4 and SRT/VTT including narration timing, visual legibility and claims before publishing a video. A target duration is best effort; do not treat generated facts as verified. This is a recommended first project procedure based on the verified workflow, not a fresh run of this example in FP-035.

## 4. Data protection and upgrades

Follow [local data lifecycle and privacy](data-lifecycle.md) for coordinated database/media backup and isolated restoration. The tested backup restored five-table fingerprints, 807 regular media files and a historical MP4/SRT/VTT through qualified Studio. Maintain recent private backups, independently verify hashes and test restoration before relying on them. No automatic deletion or garbage collection, no default encryption at rest by the app. Protect credentials, media and evidence using OS access control and encryption.

Before updating source or dependencies, finish active jobs, take a coordinated verified backup, record exact deployed image identities, compare changes and test any new build/migrations away from production. Do not edit applied migrations. Retain the current approved images and parent rollback; new image identities and relevant changes require renewed assessment. Stop on failure and inspect integrity before rollback; never automatically restore over current data.

## 5. Troubleshooting

- Database not reachable: check `docker compose ps`, local port 5433, matching initialized credentials and migration status. Native uses loopback; containers use db:5432. Do not print credentials or reset the volume.
- Ollama unavailable: confirm native service and configured model; Docker Desktop uses host.docker.internal with the existing explicit host-bridge opt-in. Do not expose Ollama to an untrusted interface or enable remote access to bypass a local problem.
- Missing speech/alignment models: check all three file paths and recorded hashes; do not mount a macOS venv into Linux. Inspect provider diagnostic labels and versions. Do not replace weights silently.
- Degraded diagnostics: inspect each check. Storage scope warning alone is normal for the verified container; check df -h ., Docker disk image location/settings, docker system df and Activity Monitor separately. Node memory constraint is not the physical host or Worker budget.
- Render fails or lease expires: inspect sanitized job state/events, Worker logs, actual disk/memory and sleep state. Keep concurrency one; on macOS prevent idle sleep during long renders and keep the laptop awake. Retry through the documented workflow only after addressing the cause. Do not weaken validation or lease fencing.
- Export missing/corrupt: keep original files and database, review registered hashes, do not edit immutable artifacts or bypass download verification. Use isolated recovery from a known good backup.
- Port already occupied: ensure only one native/container Studio owns port 3000 and the fixture server owns 3101. Do not expose Studio on a public interface. Local-origin guards are not authentication.

## 6. Private qualification notes

M4 real video workflows and M5 security/reliability/diagnostic tests passed within their recorded scope. FP-035 has evidence for a successful initial source CI run, fresh clone with cached dependencies, empty-schema migrations and five database suites, and isolated recovery with actual historical export readback. Existing approved local deployment remains unchanged. Final synchronized documentation review and live diagnostics passed at 93964be; CI run [46902760022](https://github.com/sinariazi/framepilot/actions/runs/46902760022) completed successfully (540 Vitest, five comparator tests, 34 Chromium, build and source integrity). FP-035 private local qualification accepted on 2026-12-02. No new release tag, installer, image publication, canonical full build or all-platform certification. Public redistribution remains deferred (FP-055), Remotion retained for eligible individual use; review actual content rights before publishing finished videos. See [dependency security](dependency-security.md), [licensing review](licensing-review.md), [distribution compliance](distribution-compliance.md) and [editorial review](editorial-review.md).

### Maintainer acceptance

> I approve FramePilot's private local qualification within the documented tested scope. Retain the current approved deployment, security restrictions and known limitations. FP-055 remains deferred. No public release, installer distribution, image publication or release tag is authorized. Verify the latest CI result and close FP-035 when all remaining criteria pass.

This qualification records the tested existing deployment and source baseline, not a new binary release. Further relevant changes require renewed qualification; FP-055 remains deferred. The documentation closure commit has its own subsequent CI execution.

## FP-051/FP-052 maintenance checkpoint — 2026-12-03

At that historical checkpoint Studio was the exact locally approved derived image sha256:c15625ac39f996af53a9fd3860c1667b4710bcf378c60eb84fff55c2afa361bd. Original Worker and PostgreSQL remain unchanged. The previous FP-054 Studio image was retained as the rollback for that checkpoint. See the latest FP-036 checkpoint below.

Controlled deployment passed 198/198 checks, with verified historical artifact readback, runtime diagnostic parity, local API boundaries and unchanged production database/media/model fingerprints. Studio and PostgreSQL Docker healthy, Worker ready; the expected container storage-scope warning remains. Fresh pre-deployment backup `backups/fp051-fp052-predeploy-i7c41tqw` and earlier restore-tested backup `backups/fp053-migration-lZoS15ac` retained. Evidence `tmp/security/fp051-fp052-incremental-4Gk5kAym/production-deployment-rjk1br6m`.

Editorial arithmetic findings are deliberately limited advisories. Technical approval is not publication approval. Failed narration correction guidance supplies the job ID and documented diagnostic steps, not an automatic provider root-cause determination.

Continue using the verified no-build/no-pull startup procedure above. Do not rebuild or retag images without renewed qualification. The subsequent FP-036 optional local illustration provider task has now been deployed; see below. Existing SVG-only production must remain usable without ComfyUI. FP-055 remains mandatory before any public packaged distribution.

## FP-036 production checkpoint — 2026-12-04

Exact deployed Studio sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b, Worker sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d, PostgreSQL sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a. Both app containers replaced together, existing database container and volume preserved. Migration 12 applied once, repeat no-op. Illustration editing disabled; native generation remains explicitly controlled and is not part of routine startup. Historical project/revision/export metadata, 120 files/ranges, 17 original tables (additive migration ledger entry only), one sequence, 807 media files, model and environment fingerprints verified. Evidence tmp/fp036/production-cutover-zq8t9_5r; original backup backups/fp036-predeploy-61kkkmnf and verified rehearsal backups/fp036-predeploy-su6g16wd retained. Old app tags framepilot-studio:fp051-fp052-incremental-fc86898 and framepilot-worker:fp053-attested-dfd8e77 retained. Do not mix old Worker with native reservation operation; schema rollback requires separate recovery planning and verified data preservation. The expected container storage warning remains. No public distribution or automatic native generation authorized. See [provider operation](comfyui-provider.md) and [deployment record](container-deployment.md).

## FP-037 production checkpoint — 2026-12-04

Current exact Studio sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88, Worker sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da, PostgreSQL sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a. Both app containers replaced together without migration, existing database container and volume preserved. The bounded approval covers trusted private single-user Linux ARM64 only; illustration editing remains disabled. Verified fresh backup `backups/fp037-predeploy-3ki61pbx` and cutover `tmp/fp037/production-cutover-yf18x32b`. Immediate rollback tags framepilot-studio:fp036-candidate-637d5b42cb45 and framepilot-worker:fp036-candidate-637d5b42cb45. Do not rerun the cutover or automatically restore over current data. Use the no-build/no-pull daily workflow above. See [deployment record](container-deployment.md) and [dependency security](dependency-security.md). FP-036 and earlier checkpoints are historical, not current aliases.
