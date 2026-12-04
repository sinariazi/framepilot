# Container deployment (FP-046)

## Slice 1 — opt-in Studio and worker image foundation

Native development remains supported. The default `docker compose up -d db` is unchanged. The existing PostgreSQL named volume and repository data directory are reused; no data migration or reset is intended. Use the same URL-safe hexadecimal POSTGRES_PASSWORD already configured in .env. Do not print the fully resolved Compose configuration because it includes the database password.

From repository root, stop native Studio (port 3000) and the native worker before starting containerized replacements. Ensure the existing data directory is present and writable by the container's node user; on Docker Desktop bind-mount permission behavior must be checked locally. Do not recursively change ownership of existing private assets as a first troubleshooting step.

```bash
docker compose --profile app config --quiet
docker compose --profile app build studio
docker compose up -d --wait db
docker compose --profile app run --rm --no-deps studio pnpm --filter @framepilot/storage db:migrate
docker compose --profile app up -d studio
docker compose ps
curl -s http://127.0.0.1:3000/api/health
```

Open http://127.0.0.1:3000 and verify existing projects, media and exports. Health may be degraded because Linux Kokoro and Whisper are not installed in slice 1. The healthcheck verifies HTTP responsiveness, not full production readiness. The worker foundation described in this slice has since been extended with Linux Python, Whisper and Chromium; follow the later slices before starting the worker. For now, the native worker can continue serving container Studio using the same database and data directory, provided only one worker is operated.

Ollama remains native on macOS. Docker Desktop uses host.docker.internal; if model discovery is unavailable, verify native Ollama reachability and configure DOCKER_OLLAMA_BASE_URL in .env. Do not expose Ollama to the public internet. Linux host networking may need separate configuration. No model weights, macOS virtual environments, secrets or media are copied into images.

Stop the container Studio with `docker compose stop studio`; then resume native development with `pnpm dev`. Never use `docker compose down -v` on the existing project database.

Status: initial images and profile configuration authored; actual build, permissions, connectivity and restart acceptance pending. Node and pnpm versions pinned; Debian packages are not digest-pinned. The worker's Linux media runtimes and actual render acceptance remain outstanding.

## Slice 2 — Linux media prerequisites

Both images now include a Linux Python virtual environment at /opt/kokoro, the existing pinned kokoro-onnx wrapper, espeak-ng and CPU-only whisper.cpp v1.9.6 built from source. The existing three model files are mounted read-only individually; the macOS virtual environment is never mounted. KOKORO_PYTHON_PATH overrides the default native Python executable for worker and readiness checks. Native defaults remain unchanged. Debian bookworm supplies Python 3.11, distinct from the native Python 3.12 setup; compatibility must be demonstrated by the image build and actual synthesis.

Before building, confirm all three model paths are regular nonempty files. Missing bind source paths can otherwise become directories.

```bash
test -s models/kokoro/kokoro-v1.0.onnx && test -f models/kokoro/kokoro-v1.0.onnx
test -s models/kokoro/voices-v1.0.bin && test -f models/kokoro/voices-v1.0.bin
test -s models/whisper/ggml-base.en.bin && test -f models/whisper/ggml-base.en.bin
docker compose --profile app --profile worker build studio worker
docker compose --profile app up -d studio
curl -s http://127.0.0.1:3000/api/health
docker compose --profile worker run --rm --no-deps worker /opt/kokoro/bin/python -c 'import kokoro_onnx; print("Kokoro import OK")'
docker compose --profile worker run --rm --no-deps worker whisper-cli --help
```

For a slice-2-only image, do not start the worker until Chromium integration (slice 3). These checks establish prerequisites, not speech/alignment success. A real synthesis/alignment smoke will follow. Python transitive dependencies and upstream Whisper tag are not independently hash-locked; initial image build needs internet.

## Slice 3 — Chromium and real media smoke

The worker image includes Debian Chromium and Liberation/DejaVu fonts. The optional REMOTION_BROWSER_EXECUTABLE environment variable passes the trusted executable path to the narrated Remotion CLI. Native rendering keeps the existing default. The Chromium package version follows the Debian repository and is not independently pinned. Actual ARM64 rendering compatibility remains to be tested.

```bash
docker compose --profile worker build worker
docker compose --profile worker run --rm --no-deps worker chromium --version
docker compose --profile worker run --rm --no-deps worker node --import tsx src/container-media-smoke.ts
```

The smoke runs real Kokoro synthesis and Whisper alignment in a temporary directory, verifies PCM and caption timing and prints measurements. No production database or persistent asset changes are made by this smoke. Once it passes, stop any native worker and start the Docker worker for a real workflow test. Do not operate two workers against the same production database during the deployment transition.

```bash
docker compose --profile worker up -d worker
docker compose --profile worker logs --tail=80 worker
```

Real MP4 export and browser access to shared assets were subsequently confirmed by the maintainer; full restart recovery remains pending. No privileged container or extra host permissions are configured.

### Local API guard in containers

Compose enables FRAMEPILOT_CONTAINER_STUDIO=1 to accommodate Next.js constructing an internal request URL with the wildcard bind authority 0.0.0.0:3000. The guard still requires a loopback Host, HTTP, matching Origin when present, and rejects cross-site and same-site cross-origin fetch metadata. Native mode does not accept wildcard URLs. Do not publish Studio on non-loopback interfaces; this is a local single-user boundary, not authentication. Rebuild Studio and test the real project list after changing this setting.

Production cache fingerprints must use the same Python environment as synthesis. The container media smoke now also calls the production speech and caption fingerprint functions and synthesizes the real voice-preview sample with Heart at 1.15x. This catches the previously missed native Python path before starting production jobs.

## Production acceptance — 2026-11-30

At 762a8e9, all 306 tests and API regression checks passed. Linux ARM64 provider fingerprint and speech/alignment smoke passed. The maintainer confirmed real containerized narration, subtitles, Remotion preview, synchronized playback, MP4 export and playback, MP4/SRT/VTT downloads and render history. Full Compose recreation and post-restart retrieval passed on 2026-11-30. Stop services only when no jobs are active; never remove volumes. The history API confirmed revision 9, export c81c0db9-cf96-4531-b74e-605134301504, 1920x1080, 35.166667s, 2002581 bytes, completed first attempt. The maintainer confirmed post-restart project/revision access, narration playback, MP4 playback and all three downloads. Both older native and new container exports persisted. FP-046 acceptance is complete; portrait export remains a separate FP-029 acceptance check.

### Routine lifecycle

With native Ollama running, use `docker compose --profile app --profile worker up -d --wait` to start and `docker compose --profile app --profile worker stop` to stop. The full recreation test used `down` without `-v`, then `up -d --wait`. Never remove the production database volume. All services restarted and diagnostics returned ready; the worker logged Workflow worker ready.

## FP-032 — Local log retention

All three Compose services explicitly use the json-file logging driver with max-size 10m and max-file 3. This limits rotated container log files to approximately 30 MB per container, not a quota on database data, native logs or all Docker disk use. Docker applies logging configuration when containers are created; validate with config --quiet and inspect the running containers after the planned recreation, without printing resolved environment settings. Keep existing bind mounts and named database volume. Do not recreate services during active jobs. See [local data lifecycle](data-lifecycle.md).

## FP-032 — Dependency refresh (candidate)

At the FP-032 candidate checkpoint, the Dockerfile defaulted to the Node 22 Bookworm slim tag via NODE_IMAGE and applies available Debian upgrades in a shared base stage before installing additional packages. Pinning a reviewed image digest via NODE_IMAGE is supported for reproducible rebuilds; record resolved image IDs/digests and OS/runtime versions during acceptance. That historical default tag was deliberately mutable within Node 22/Bookworm to allow security refreshes; FP-053 supersedes it. Build with --pull and --no-cache for this audit, without replacing running services. Python venv bootstrapping pins pip 26.2 and setuptools 84.1.0, before installing the unchanged Kokoro wrapper requirement. Python transitive dependency locking, base system packages and bundled tooling remain separate audit concerns. Do not assume the available Bookworm FFmpeg package resolves the scanner findings. Re-scan both candidate images and run media and rendering acceptance before recreation. Refresh the official PostgreSQL 16 image separately without deleting the named database volume; actual database restart is deferred until coordinated acceptance and backup planning.

## FP-032 — Runtime installer reduction (candidate)

The runtime image removes global npm/npx and the Kokoro virtual environment's pip after frozen Node installation, Python dependency installation and pip check. pnpm remains necessary for the Remotion CLI, and Python remains necessary for Kokoro. Native development is unchanged. Do not install packages in running application containers; rebuild from the Dockerfile. Inspect installed Python distributions without pip using the venv Python and importlib.metadata. Verify pnpm, Kokoro import, real speech/captions, real rendering and final Scout reports. Earlier image layers and build stages may retain installer bytes; this change removes runtime access, not all supply-chain exposure.

### macOS host sleep during rendering

Keep the Mac awake with its lid open during active renders. The FP-032 container acceptance experienced three expired leases overlapping host idle/maintenance sleep; resuming the same frozen revision with caffeinate -i succeeded on the first attempt without changing the queue lease or heartbeat. Use caffeinate -i with a foreground acceptance command or while monitoring an active render; an assertion prevents idle system sleep only and does not guarantee protection from lid closure, manual sleep, power loss or VM suspension. After interruption inspect the existing job and manifest; retry a terminally failed render through the normal workflow instead of resetting the database or deleting assets. Do not extend lease duration merely to hide host suspension.

### Hardened deployment acceptance — 2026-12-01

FP-032 final acceptance at 135f076: Studio 922523f0f8e7 and Worker 64fbf35fac54 reused after successful isolated real workflow and controlled retry. Production containers recreated with the same database volume and existing media; health ready, worker ready, app non-root, remote/test opt-ins disabled, running json-file log policy 10m/3 files verified. Live origin/Host, payload validation and 10-second body deadline checks passed. Historical MP4/SRT/VTT persisted with matching local and HTTP fingerprints; production row counts unchanged. Native/container real export and playback checks passed. Residual upstream vulnerabilities and release risks remain in docs/security-review.md (FP-053); trusted single-user loopback use only. No public exposure or untrusted-media processing.

## FP-053 — Trixie build defaults and controlled local migration

The default NODE_IMAGE now pins the reviewed Node 22 Trixie slim index at sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6. Compose requests SBOM and maximum-detail provenance for both application builds. Use a current Compose/BuildKit and an image store that retains attestations; independently verify the attached SPDX and SLSA statements against the actual platform manifest. Do not pass credentials through build arguments or include private files in the build context. These settings request attestations, not signed provenance or a reproducible build guarantee. Debian/Python dependencies can change; every newly built image requires its own assessment and qualification. The reviewed runtime and tested architecture are Linux ARM64; no other-platform qualification is implied.

For the maintainer's already qualified local images, migrate without rebuilding. Verify exact indexes and the fresh backup, idle workflow, historical export baseline and rollback tags first (see [FP-053 evidence](dependency-security.md)). Use the existing Compose project name framepilot and service image aliases framepilot-studio:latest and framepilot-worker:latest. Point these aliases at the qualified local tags only after verifying their indexes and preserving the original image identities. Recreate only Studio/Worker with --no-deps --no-build --pull never; do not recreate PostgreSQL, change its volume, run migrations, or use down -v. Confirm the deployed identities, loopback exposure, non-root runtime, mounts and log limits, ready health, API boundaries, persisted export bytes and database/media integrity. Keep the qualified and rollback tags. If a check fails, stop application services, preserve evidence and inspect integrity before rolling back; do not automatically restore or overwrite the database or media. Revalidate restored services after any rollback. These local tags are not a distributable image release. The maintainer completed the exact-image migration on 2026-12-02 at 4460fe5; see the verified deployment record below.

The ordinary Compose build commands above remain available for development/fresh installations, but they produce new image identities and do not inherit the maintainer's bounded risk approval. Use explicit no-build/no-pull startup for the qualified local deployment. Base refreshes require a deliberate digest update and regression testing. FP-054 resource diagnostics and FP-055 distribution compliance remain required before release qualification.

### Verified FP-053 local deployment — 2026-12-02

Studio and Worker now use the qualified attested Trixie indexes 9148e4d0e75d and ad97645360c8 respectively; original PostgreSQL index ce8115080264, container and persistent volume unchanged. No new build/pull or migration. Fresh private database/media backup and isolated database restoration verified before cutover. Both Bookworm rollback tags retained. Studio health 10/10 and Worker readiness passed, runtime configuration and local-origin guards verified, historical MP4/SRT/VTT readback and range handling passed. Five-table database and 807 regular media fingerprints matched at all migration checkpoints. Full digests, scope, limitations and private evidence paths in [FP-053 verification](dependency-security.md). For routine startup of these exact local images use `docker compose --profile app --profile worker up -d --no-build --pull never --wait` only after verifying image aliases and existing database identity; for the qualified app-only replacement use the narrower procedure above. Do not rebuild or change image aliases without renewed qualification. FP-053 closed within bounded trusted-local scope, FP-054/FP-055/FP-035 pending.

## FP-054 — Resource diagnostic scope (implementation pending verification)

The data filesystem reading comes from statfs on the configured writable data directory. In Docker Desktop this can report VM, shared-filesystem or virtual capacity rather than actual physical host free space. In recognized container execution (existing Compose flag or common container marker), the storage check is always a warning: the host is not independently measured, even when the reported filesystem has ample space. A value below the existing 1 GiB worker minimum also produces a distinct low-space message; the worker's render gate is unchanged. Native execution labels its reading runtime-visible, not guaranteed physical capacity. Container detection is best effort outside the supported Compose configuration.

Memory diagnostics report OS/VM total/free separately from Node process.constrainedMemory() and process.availableMemory() readings. A finite process constraint is not the Worker budget or host RAM; zero constraint means unknown or unlimited. Available memory is a process-visible estimate, not current cgroup usage or measured render headroom. Unknown container constraint, invalid/inconsistent observations and less than 256 MiB process-visible available memory are surfaced; the latter is an advisory threshold, not a render admission requirement. No privileged mounts, Docker socket, shell probes, extra dependency or host agent. The API retains HTTP 200 for degraded reports (including expected container host-resource warning) and 503 for invalid configuration/diagnostic failure; Compose's HTTP healthcheck still tests responsiveness, not proof of capacity. Do not equate degraded solely from an unverified host with an unavailable application.

Check resources from the physical host, not docker exec:

```bash
df -h .
docker system df
docker stats --no-stream
```

On macOS also inspect Activity Monitor memory pressure, swap via `sysctl vm.swapusage`, and Docker Desktop Settings > Resources (VM memory, disk usage limit and disk image location). Check the filesystem containing the Docker disk image as well as the actual data/backup filesystem, especially when they are on different drives. Use the OS-appropriate disk and memory tools on other hosts. These are operator checks, not values reported through the health API. Avoid broad pruning, volume removal or deleting backups/media to recover space. Existing approved images remain deployed until a new image has been qualified; fresh build identities require reassessment under FP-053.

### FP-054 local verification — 2026-12-02

Maintainer verified at 51f91a6: formatting, full workspace/E2E lint and typecheck, 540/540 Vitest (56 files, 4.18 s), production build and diff checks passed. Focused diagnostics Chromium and full 34/34 Chromium each passed twice. Browser test uses a simulated health response, not actual container metrics. Remotion notice retained; FP-055 remains mandatory. Generated Next declaration restored, formatting commit pushed, tree clean.

Plan to qualify and replace Studio only; existing approved Worker and PostgreSQL identities remain unchanged. No new dependencies, rendering changes or database migrations. New Studio identity still requires FP-053 reassessment and explicit bounded disposition before deployment. Host capacity preflight: 19 GiB available, 91% utilization, 16 GiB RAM, 7479.75 MiB swap used of 8192 MiB allocated. Docker 11 images, three volumes and 72 cache records; shared 20.25 GB/private 1.466 GB. Do not equate total reclaimable cache with physical capacity gains. No cleanup or build performed; inspect actual host memory pressure and physical capacity before proceeding. Preserve qualified images, rollback tags, private evidence and backups.

### FP-054 incremental Studio candidate — 2026-12-02

Capacity inventory confirmed 19 GiB free, 38% system-wide memory free percentage and 7827.88 MiB swap used of 8192 MiB allocated before the build. Retained existing images, shared cache, volumes and private evidence; no cleanup. Chose a derived local maintenance candidate rather than reinstalling the runtime; conditional 18 GiB starting and 12 GiB post-build physical capacity gates are operational estimates, not proven minima. Git archive overlay restricted to 12 changed tracked files between dfd8e77 and 366daa4 (338.70 kB build context); no dependency installation; Next.js 16.4.6 build step network disabled, compile 3.6 s, TypeScript 4.3 s, total step 10.5 s. Three existing Turbopack tracing warnings retained. Exact qualified parent index sha256:9148e4d0e75d16b96aba415825b041b43a52566e913c927ed45436bd6702c22a resolved by BuildKit. All 16 parent layers preserved, three additional layers; candidate tag framepilot-studio:fp054-incremental-366daa4, index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493, platform manifest sha256:29ac0d4b67fa36a3815b759efd7d4beaf75162b5fedd6b565459c8e6c4a2887a, config sha256:985e2826ee440a563074b2d3e5026a07262e712724e81b052c8ab1ddb3fef499, attestation manifest sha256:84be736aa42d5cfe3e1f89a89234263045202904f0281931263a56b6db1f3b97. SBOM generator emitted attestation, actual statements not yet inspected. Production identities unchanged; post-build 19 GiB host free and 6994.75 MiB swap used. Private evidence tmp/security/fp054-incremental-mnupt9jd. Parent-layer preservation is not full filesystem equivalence or automatic security approval. Reconcile exact candidate scans and runtime inventories, verify actual attestation subjects and live isolated diagnostics, obtain renewed bounded disposition before Studio-only migration. Worker and PostgreSQL stay unchanged. Canonical full-build, fresh-install and distribution qualification remain separate.

### FP-054 exact candidate security and live diagnostic qualification — 2026-12-02

Maintainer verified at a1baa9a. Attached SPDX 2.3 and SLSA v1 statements both identify platform manifest sha256:29ac0d4b67fa36a3815b759efd7d4beaf75162b5fedd6b565459c8e6c4a2887a. SPDX 1115 packages/6141 files, provenance includes exact FP-053 parent index, Dockerfile frontend and pinned Syft generator. Unsigned provenance; no authenticated build claim. Read-only network-disabled runtime inventories and selected fingerprints match parent, 12 overlay source hashes verified. Scout counts and selected SARIF records reconcile, see [dependency security](dependency-security.md). Twenty retained evidence checksums passed twice.

Disposable exact candidate with existing Compose 2 GiB memory limit, no published host ports, verified test database sentinel (1/1 test, 0/0 production), separate copy of acceptance media and three read-only model mounts. Live HTTP 200, no-store/nosniff, degraded solely from storage warning; nine other checks ok. Storage 9207.9 GiB container-visible with explicit unverified physical host and host-command guidance; actual host df 36 GiB available (82% utilization). Memory report OS/VM 7.7 GiB total/6.2 GiB free, Node constraint 2.0 GiB/1.8 GiB available, explicitly not host or Worker budget. Independent Node constraint and cgroup memory.max both 2147483648 bytes; availableBytes 1980596224, osTotalBytes 8319438848, osFreeBytes 6672740352, filesystemAvailableBytes 9886863720448. Readings are separate observations, not simultaneous exact physical capacity. Actual Docker health healthy. Page routes, test project readback, all eight registered export artifact hashes, invalid pagination, foreign Origin/cross-site guards and production export isolation passed. Original and copied acceptance media unchanged; disposable container removed, production identities unchanged, tree clean. Private evidence tmp/security/fp054-incremental-mnupt9jd/qualification-z_xv43jv and live-diagnostics-jesqj_pe. No new rendering workload, production cutover or canonical full build performed. Await explicit renewed bounded approval before Studio-only deployment, then check production health and persistence with Worker/DB retained.

### FP-054 verified Studio-only deployment — 2026-12-02

Maintainer verified at ec4af2f: synchronized clean tree, formatting/diff passed, twenty qualification evidence checksums and two backup checksums passed. Original FP-053 backup reused only after exact current five-table and 807 regular media fingerprint match. Idle Studio/Worker paused; approved local Studio alias activated and only Studio recreated without build/pull or dependency recreation. Exact runtime user, mounts, 2 GiB limit, loopback binding, log configuration and remote/test opt-ins verified against previous configuration. Original Worker resumed, not recreated; original PostgreSQL container/image/volume unchanged.

Deployed identities:

- Studio container 549b97e16364ed518a28299f713a831b4de2200adc3124cbdf257a7273caf240, index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493.
- Worker container 8ac73d795e32fbb2eb8c6f9a9b9a11af1ab6572f45361f59a98b4dd3ed0ae888, index sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a.
- PostgreSQL container 20b03fc9fc392a3000166318bba3e975cc5bea18e07e9b77947b54b06271dc69, index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a.

HTTP 200 degraded solely from container storage-scope warning, other nine checks ok, Docker Studio/DB healthy and Worker running. Final storage 8961.2 GiB container-visible, physical capacity unverified, host 35 GiB free (83% utilization). Memory OS/VM 7.7 GiB total/6.3 GiB free, Node constraint 2.0 GiB and process-available 1.9 GiB. Page/API, foreign Origin/Host/cross-site guards, invalid pagination, test export isolation passed. Historical export c81c0db9-cf96-4531-b74e-605134301504 MP4/SRT/VTT (2002581/965/943 bytes) and 206/416 range handling passed before and after cutover. Five-table database and 807 regular media fingerprints matched at all three integrity checkpoints. Immediate rollback image remains framepilot-studio:fp053-attested-dfd8e77; both older Bookworm rollback tags also retained. Private evidence tmp/security/fp054-incremental-mnupt9jd/production-migration-4bsanom4. For qualified local startup verify current aliases against these indexes; use no-build/no-pull procedure. FP-054 complete. No new rendering workload or canonical full build; FP-055 and FP-035 remain mandatory.

## FP-051/FP-052 — Consolidated Studio qualification

Source acceptance at fc8689884fcca72a3d79a100e07585538a298925, CI run 46916491046 successful (559 Vitest, five comparator tests, 37 Chromium and workspace build). Comparison against the deployed FP-054 source 366daa4 shows six changed Studio source/test files: scene-proposal-panel.tsx, storyboard-editor.tsx, correction-review.ts and its test, editorial-review.ts and its test. Other changes are documentation, CI, browser fixtures and the native benchmark harness. No dependency manifest/lockfile, runtime Worker handler, database migration or Compose changes. Plan a restricted Studio-only Git archive overlay from the accepted source onto exact approved FP-054 parent index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493 (local tag framepilot-studio:fp054-incremental-366daa4), with network-disabled Studio rebuild and attached SBOM/provenance; retain original deployment and rollback images. This is a proposed maintenance qualification, not a canonical full build. Check physical capacity and exact parent/alias/deployed identities before building. Compare actual attestations, package inventories, source fingerprints, scanner findings and policies against the parent; verify isolated live Studio and existing export/API integrity and exercise the new advisory UI. No automatic transfer of residual-risk approval. Renew exact-image disposition before any cutover; verify current backups and data integrity, preserve Worker and PostgreSQL identities. At this planning checkpoint no new image had been built or deployed. FP-055 remained deferred; no public hosting, publication or release tag was authorized.

### FP-051/FP-052 verified Studio-only deployment — 2026-12-03

The maintainer explicitly approved the exact derived Studio index for trusted private single-user local operation. Source acceptance at fc8689884fcca72a3d79a100e07585538a298925; deployment qualification executed from aaf9f6080c1eaa5bc9fa511527e7223a1c787fce. No dependency installation, canonical full-image build, database migration or Worker image replacement during deployment.

The isolated compiled-image runtime matched the existing production diagnostics and resource configuration. HTTP 200 degraded solely from the documented container storage-scope warning; nine other diagnostics OK. The 2 GiB Node/cgroup constraint, non-root UID/GID 1000:1000, three read-only speech model mounts, bounded logging and loopback publication were verified. All eight host-side health origin checks passed. The API/export qualification passed 406/406 checks, including all ten projects, 26 revisions, 15 registered exports, 120 HTTP artifacts, 105 range and 15 If-Range assertions. The feature-browser qualification passed 36/36 checks, including three accepted synthetic browser tests against the compiled image and one real database-backed editorial exercise on an isolated fork. Two explicit narration saves advanced version 1 to 3; approved source, assets, exports, jobs and media were preserved.

#### Deployed identities at FP-051/FP-052 checkpoint

- Studio container f510c403a347d8e9923cd92c1370172d2a9a15aa697a6b58e41c2e516543eb4e, index sha256:c15625ac39f996af53a9fd3860c1667b4710bcf378c60eb84fff55c2afa361bd, tag framepilot-studio:fp051-fp052-incremental-fc86898.
- Worker container 8ac73d795e32fbb2eb8c6f9a9b9a11af1ab6572f45361f59a98b4dd3ed0ae888, index sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a; original container stopped and restarted, not recreated.
- PostgreSQL container 20b03fc9fc392a3000166318bba3e975cc5bea18e07e9b77947b54b06271dc69, index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a; original persistent volume and container preserved without restart.
- Immediate Studio rollback: framepilot-studio:fp054-incremental-366daa4, index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493. All previously recorded rollback and candidate tags retained.

The controlled deployment passed 198/198 checks. Idle Studio and Worker were stopped, fresh private database/media backup created, exact candidate alias activated and only Studio recreated with --no-deps --no-build --pull never. Original Worker then restarted and readiness observed. Studio and PostgreSQL Docker healthy, Worker running, loopback ports unchanged. Studio runtime environment, command, entrypoint, working directory, healthcheck, mounts, security settings, memory and log configuration matched the previous deployment.

Before and after cutover, all ten projects, 26 revisions and 15 export metadata records were read successfully. All 120 registered historical HTTP artifact bytes matched the saved SHA-256/size metadata and on-disk files at each checkpoint. All 120 range/If-Range assertions passed at each checkpoint. Health and versioned API local-origin boundaries, invalid pagination and invalid artifact name guards passed. Five-table database fingerprints, 807 regular media fingerprints and three model fingerprints remained unchanged. No unexpected jobs were created.

#### Backup and evidence

- Fresh pre-deployment backup: `backups/fp051-fp052-predeploy-i7c41tqw`. Both checksum entries verified, database custom dump 183641 bytes, archive table inventory inspected, all 807 archived regular media fingerprints verified. Physical host free space at backup preflight: 35.50 GiB.
- Previously restore-tested backup retained: `backups/fp053-migration-lZoS15ac`. The fresh dump itself was not independently restored; no claim of a new full recovery exercise.
- Runtime evidence: `tmp/security/fp051-fp052-incremental-4Gk5kAym/runtime-equivalent-qualification-sbhxvhfs`; earlier isolated runtime parity passed but the obsolete unversioned API route assertion failed. Corrected API qualification subsequently passed.
- API/export evidence: `tmp/security/fp051-fp052-incremental-4Gk5kAym/api-export-qualification-lv0cbsow`.
- Feature-browser evidence: `tmp/security/fp051-fp052-incremental-4Gk5kAym/feature-browser-qualification-vul9qqyf`.
- Final deployment evidence: `tmp/security/fp051-fp052-incremental-4Gk5kAym/production-deployment-rjk1br6m`; 53/53 evidence checksums verified.

Those exact indexes describe the FP-051/FP-052 checkpoint; use the later FP-036 identities for routine no-build/no-pull startup. Historical FP-053 and FP-054 records above remain historical evidence, not the current Studio identity. See [private local operation](local-operation.md) and [dependency security](dependency-security.md).

No fresh production generation, rendering workload, real provider failure or canonical full-build equivalence was established by this deployment. FP-051/FP-052 deployment closure is restricted to the approved private local Linux ARM64 scope. FP-055 remains deferred and mandatory before public packaged distribution.

## FP-036 — Coordinated deployment gate (historical preparation)

The exact derived Studio sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b and Worker sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d passed isolated compiled-runtime qualification, including native reservation enforcement, browser publication and actual render/export. See [provider qualification](comfyui-provider.md) and [security reassessment](dependency-security.md). The deployed Studio c15625ac39f996af53a9fd3860c1667b4710bcf378c60eb84fff55c2afa361bd, Worker ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a and PostgreSQL are unchanged; production remains on migration 11. No deployment authorized yet.

The coordinated migration/cutover must preserve existing images, DB container/volume, media, model files and original exports. Before any mutation, require explicit exact-image risk acceptance and migration/cutover approval, idle queue and exclusive maintenance window, fresh verified consistent DB/media backup, isolated restore plus migration-12 rehearsal and historical artifact readback. Stop both old application services before migration, keep native generation and illustration editing disabled through regression, validate the additive singleton reservation table, and replace both app containers without build or pull. Do not mix old Worker with native-enabled operation. Preserve old image aliases as explicit rollback tags. A schema-aware rollback must distinguish untouched migration 11 from applied migration 12 and use the verified backup restore procedure if reverting schema; never blindly drop the reservation table or overwrite newer production data. Deployment still requires live post-cutover checks, data and artifact integrity and recorded acceptance. No public release or packaged distribution.

### FP-036 Slice 4k4 — Predeployment backup and restore rehearsal

Maintainer authorization received 2026-12-04 for both exact candidates and coordinated migration 12, subject to the gate above. Keep the application closed during the maintenance window; no concurrent host CLI, database clients, native generation or other writers. The rehearsal script checks prior exact evidence and current production identity, snapshots historical APIs and all public tables, stops the existing Studio and Worker without recreation, checks idle queue/no external database clients, creates a private PostgreSQL custom archive and regular-file-only media tar archive, checks the database archive listing and source fingerprints, then resumes the original exact services without changing aliases or schema. Independently extract and hash every archived media file. Restore the dump into an isolated nonce-bound database on an exclusively owned disposable network with no published database port; compare every original public-table fingerprint. Apply the actual candidate migration command twice (expect only 12 then no changes); confirm old rows and migration ledger preserved and new table empty. Start exact candidate Studio on loopback port 3102 with restored media readonly and illustration disabled, no host Ollama or real inference; verify historical project/revision/export JSON, full artifact bytes and byte ranges against production baseline. Verify final original production database, media/model fingerprints, .env digest, images and containers unchanged. Preserve private backup and rehearsal evidence; only remove explicitly owned disposable containers/network and exclusive anonymous database volume. No automatic restore to production or production migration. Cutover must reverify the fresh backup and unchanged data immediately before mutation; changed data requires a new consistent backup/rehearsal. Local execution pending.

#### Slice 4k4 rehearsal correction

Initial local attempt at 49e15d7 passed source checks, 159 prior checksums and historical readback of 10 projects, 26 revisions, 15 exports, 120 files/ranges, then stopped at the overly restrictive zero-sequence assertion before database/media archives were created or a disposable database started. Migration 006 defines job_events.id as bigserial. Capture all public sequence definitions and exact last_value/is_called without advancing them; require SEQUENCE SET archive entries, compare restored and migrated sequence state and unchanged original sequence state after backup/rehearsal. Retain the failed evidence directory backups/fp036-predeploy-4jqr1xmx. A corrected repeat is permitted only after validating that failed outcome/checksums, confirming no archives or retained infrastructure and matching the original production baseline. No production migration or cutover from the failed attempt. Corrected local verification pending.

#### Slice 4k4 exact backup reuse and migration entrypoint correction

At c1bdcd1 the corrected backup and restoration succeeded (database.dump 183641 bytes, media.tar.gz 154870574 bytes), all original public tables, job_events_id_seq last_value 477/is_called true and restored media matched. The disposable candidate migration failed at process launch with exec /usr/local/bin/pnpm: exec format error, not a reported SQL failure. Follow-up read-only diagnostics verified original production fingerprints, migration 11, idle queue and no retained containers, with original applications running. Retain backups/fp036-predeploy-61kkkmnf unchanged. The explicit reuse mode verifies its evidence manifest, archives, restored data and exact current production state, copies verified backup bytes into a new private evidence directory and repeats only isolated restore/migration/readback. No production service stop or new production dump in reuse mode. Invoke the same migration CLI using the candidate's existing Node/tsx runtime rather than executing pnpm as Docker entrypoint; no image change. Local repeat pending.

#### Slice 4k4 acceptance and Slice 4k5 cutover

At 075c4f3 the exact retained database/media backup was reused without modification or additional downtime. 20 retained and 27 new evidence checksums passed locally; Node/tsx ARM64 preflight passed. Restored all 17 public tables, one sequence (job_events_id_seq last_value 477/is_called true), 807 media files. Actual candidate migration CLI returned applied [12] then []; every prior row and sequence preserved and native reservation table empty. Readback matched 10 projects, 26 revisions, 15 exports and all 120 files/ranges. Clean disposable teardown, original production unchanged on migration 11. Evidence backups/fp036-predeploy-su6g16wd (source backups/fp036-predeploy-61kkkmnf). Transcript only; no independent byte inspection here. Final host free 43 GiB, swap 5197.06 MiB, no loaded Ollama model.

The approved production cutover script is explicitly gated by --apply-approved-fp036. Keep browser tabs closed and exclude all external writers/native workloads. Revalidate exact candidate and old image identities, backup/rehearsal manifests and all original table/sequence/media/model/config fingerprints. Verify old runtime settings against resolved Compose configuration without emitting credentials. Preserve both parent image tags. Stop original Studio then Worker, confirm exclusive idle DB, execute actual candidate migration via Node/tsx against the existing Compose DB, verify the migration ledger and repeat no-op. Retag only the two application aliases; recreate only those services with no build/pull/dependencies. Check exact image and runtime parity, loopback, non-root, existing DB container/volume, expected diagnostics, disabled illustration capability, local-origin boundaries, 120 historical artifact/range checks, all 17 original table data (except additive ledger entry), sequence, 807 media/model/config fingerprints, empty reservation and idle queue. On failure after maintenance starts, stop only known old/new application containers; preserve backup, database, tags and evidence. Do not automatically revert schema, overwrite data, drop tables, restart old Worker against an ambiguous schema or erase any evidence. Inspect saved phase and ledger before choosing schema-aware recovery. No native generation, new inference or public distribution. Local cutover execution pending.

### FP-036 verified production deployment — 2026-12-04

Maintainer transcript at 0a25dc3 confirms phase accepted, no failure or cleanup errors, 14/14 cutover evidence checksums, 27/27 rehearsal and 20/20 original backup checksums. Migration 12 applied via the exact candidate Node/tsx CLI and repeated with no changes. Original PostgreSQL container and volume retained; both app containers recreated, exact image identities and runtime parity verified. Local-origin, disabled illustration capability and API boundary checks passed. Original table data, sequence and media/model/config fingerprints preserved (migration ledger only additive), historical 10 projects, 26 revisions and 15 exports matched, all 120 files and range checks passed. Zero active jobs, reservations, retained qualification infrastructure or new inference. No automatic restore.

Current exact private-local image indexes:

- Studio: sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b (framepilot-studio:fp036-candidate-637d5b42cb45 and latest).
- Worker: sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d (framepilot-worker:fp036-candidate-637d5b42cb45 and latest).
- PostgreSQL: sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a (postgres:16, original container and volume).

Retain original Studio framepilot-studio:fp051-fp052-incremental-fc86898 and Worker framepilot-worker:fp053-attested-dfd8e77 as rollback image identities. Keep all earlier rollback tags. Because migration 12 is now applied, do not treat retagging as schema rollback. Do not restore over newer data automatically; use a separate reviewed recovery procedure if required. Retained backups backups/fp036-predeploy-61kkkmnf and backups/fp036-predeploy-su6g16wd; cutover evidence tmp/fp036/production-cutover-zq8t9_5r. Evidence based on maintainer local transcript, not independently inspected backup bytes here.

Studio and PostgreSQL healthy, Worker running. HTTP health 200 degraded solely from expected container storage-scope warning, other nine checks OK; actual synthesis/alignment not exercised by health. Final host indicator 42%, swap 5101 MiB, disk 43 GiB available, no loaded Ollama model. Routine no-build/no-pull startup uses the exact current aliases above. Do not rerun the cutover. Native illustration editing remains disabled; no public distribution, canonical full-build equivalence or sustained workload qualification.

Slice 8B1 derived candidate build

At 0187ac6, 767/767 tests in 83 files, formatting/lint/typecheck passed; both expanded browser fixtures and all 44 full-suite Chromium tests passed. All 18 approved legacy reference comparisons report zero decoded RGB pixel differences (all four metrics zero); this establishes exact pixel equivalence for those sampled legacy scenes only, not for every historical export or the illustrated static path. 41/41 integration evidence checksums, 29/29 prior movement checksums; production fingerprints unchanged and no inference or deployment. Final host free-memory indicator 47%, swap 758.69 MiB, disk 47 GiB. Evidence tmp/fp037/integration-wD2O182h and tmp/fp037/legacy-visual/run-yYSxzm. Transcript evidence only; browser screenshots and reference PNGs not independently inspected here. Remotion licensing notice remains a distribution consideration under FP-055.

Slice 8B1 derives new Linux ARM64 Studio/Worker images from the exact deployed FP-036 parents, with the accepted runtime source at 0187ac6. Verify prior evidence, idle production fingerprints, migration 12 and empty reservation before build. Overlay only tracked added/modified app/package sources and three registry examples; reject dependency/configuration/migration changes. Build with no pulls or build-step networking, new private tags, provenance and SBOM; verify source hashes, parent layer prefix, runtime configuration and unchanged selected dependency inventory. No production retagging, recreation, inference or migration; the prior FP-036 approval does not extend to new images. Local candidate build pending; exact-image security, mixed live database/Worker export and static illustration parity remain subsequent gates.

### FP-037 Slice 8B4a1 — Fresh backup and isolated historical readback

Following both mixed runtime passes and explicit exact-image approval (see [dependency security](dependency-security.md)), run `python3 -B scripts/fp037-predeploy-qualification.py --approved-maintenance-window` only with browser tabs closed and all external writers excluded. Production is already on migration 12; no migration command or image cutover. The script reuses the FP-036 database, sequence, media, archive and historical API helpers, checks both compiled evidence sets and approved/rollback image identities, temporarily stops only the original app services for a fresh consistent backup, resumes those same containers, restores into nonce-bound disposable PostgreSQL, and checks historical readback against exact patched Studio with read-only restored media. Local acceptance pending. Static illustration parity is a separate outstanding gate; do not infer it from historical byte readback. No cutover until both gates pass. Immediate rollback retains FP-036 tags; after FP-037-specific writes, require schema-contract compatibility inspection and preserve newer data; never automatically restore over production. No inference or public release.
