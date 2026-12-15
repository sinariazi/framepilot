# FP-053 — Residual dependency security and release risk disposition

Status: baseline collection started 2026-12-02 at 100df67. No new remediation or release approval.

## Scope and known evidence

FP-032 and FP-033 established a trusted local single-user workflow, not security certification. The most recent recorded ARM64 Studio/Worker image indexes are 1a26013dba2f and 8e0bca93110e (built from 308110a). The December 1 Scout 1.28.0 reports recorded 4 critical/95 high Studio, 4 critical/96 high Worker, zero fixable critical/high according to the scanner, and missing attestation and copyleft policy failures. The previous PostgreSQL scan reported 4 critical/30 high findings attributed to gosu; exact currently running database image and findings require new measurement. See [security review](security-review.md) and [performance benchmark](performance-benchmark.md). Do not carry those totals forward as current facts.

Source review: Dockerfile builds on node:22-bookworm-slim, upgrades Debian packages, installs FFmpeg, Python/venv, eSpeak NG and a source-built whisper.cpp v1.9.6; Worker adds Chromium/fonts. Both application runtimes retain the workspace installation, pnpm and Python speech runtime. The npm/npx and venv pip removals are already verified on the earlier images. Compose uses the official postgres:16 image, loopback ports and existing named volume. Python transitive packages are not fully locked; image tags are mutable. FP-034 subsequently changed Studio accessibility code without rebuilding the deployed images. Distinguish the deployed artifacts from the next candidate build. FP-055 must independently resolve packaged redistribution rights.

## Slice 1 — Collect exact deployed-image evidence

Run at repository root on the maintainer's trusted workstation with existing Docker services present. The commands below inspect the running container image identities, scan local images and run small non-networked version/inventory probes in disposable containers. No production service restart, image pull, build, database query, mount of private assets or package installation is requested. Docker Scout and pnpm audit can contact their advisory services; these scans are not an offline operation. Use only if that metadata disclosure is acceptable. Keep evidence in ignored tmp/ with restrictive permissions. Do not print .env, full container inspect (which contains secrets), or upload private media. Stop if a service is missing; do not start or recreate services just to satisfy this baseline without first checking current state.

See Docker's [cves reference](https://docs.docker.com/reference/cli/docker/scout/cves/) and [sbom reference](https://docs.docker.com/reference/cli/docker/scout/sbom/) for local:// artifact selection, SARIF and SPDX output. Never use --ignore-suppressed, blanket exceptions or a severity-filtered scan as the only evidence. Record actual scan errors separately from vulnerabilities; a failed scan is not a clean result.

```bash
(
  set -e
  set -o pipefail
  umask 077
  mkdir -p tmp/security
  log_dir=$(mktemp -d tmp/security/fp053-baseline-XXXXXXXX)

  {
    date -u
    git rev-parse HEAD
    git status --short
    docker version --format '{{.Server.Version}}'
    docker compose version
    docker scout version
    node --version
    pnpm --version
    df -h data
  } | tee "$log_dir/context.txt"

  capture() {
    name=$1
    shift
    rc=0
    "$@" > "$log_dir/$name" 2>&1 || rc=$?
    printf '%s exit=%s\n' "$name" "$rc" | tee -a "$log_dir/command-status.txt"
  }

  for service in studio worker db; do
    cid=$(docker compose --profile app --profile worker ps -q "$service")
    test -n "$cid"
    image=$(docker inspect --format '{{.Image}}' "$cid")
    test -n "$image"

    {
      printf 'service=%s container=%s\n' "$service" "$cid"
      docker inspect --format 'running={{.State.Running}} image={{.Image}}' "$cid"
      docker image inspect --format 'id={{.Id}} os={{.Os}} arch={{.Architecture}} size={{.Size}} created={{.Created}} repoDigests={{json .RepoDigests}}' "$image"
    } | tee "$log_dir/$service-image.txt"

    capture "$service-cves.txt" docker scout cves "local://$image"
    capture "$service-critical-high.txt" docker scout cves --only-severity critical,high --locations "local://$image"
    capture "$service-fixable.txt" docker scout cves --only-severity critical,high --only-fixed "local://$image"
    capture "$service-sarif-command.txt" docker scout cves --format sarif --output "$log_dir/$service.cves.sarif.json" "local://$image"
    capture "$service-sbom-command.txt" docker scout sbom --format spdx --output "$log_dir/$service.sbom.spdx.json" "local://$image"
    capture "$service-packages.txt" docker run --rm --network none --entrypoint sh "$image" -ec '
      cat /etc/os-release
      dpkg-query -W -f="${Package}\t${Version}\n"
    '

    if test "$service" = db; then
      capture "$service-runtime.txt" docker run --rm --network none --entrypoint sh "$image" -ec '
        postgres --version
        gosu --version
        command -v gosu
        sha256sum "$(command -v gosu)"
      '
    else
      capture "$service-runtime.txt" docker run --rm --network none --entrypoint sh "$image" -ec '
        id
        node --version
        pnpm --version
        ffmpeg -version
        whisper-cli --help 2>&1 | head -n 8
        /opt/kokoro/bin/python --version
        /opt/kokoro/bin/python -c "import importlib.metadata as m; print(*sorted((d.metadata.get(\"Name\", \"unknown\"), d.version) for d in m.distributions()), sep=\"\\n\")"
        if command -v chromium >/dev/null; then chromium --version; fi
      '
    fi
  done

  capture native-audit-all.json pnpm audit --json
  capture native-audit-production.json pnpm audit --prod --json

  echo "Evidence: $log_dir"
  cat "$log_dir/command-status.txt"
  ls -lh "$log_dir"
)
```

All commands and files are baseline evidence, not automatic acceptance. A scan might return nonzero or produce no SARIF/SBOM file; retain command diagnostics and investigate rather than substituting a zero count. If Docker Desktop cannot resolve a local image ID with Scout, use a unique local temporary tag pointing to that exact ID, verify the ID again, and record the fallback. Do not scan a mutable remote tag in place of the deployed artifact. Compare exact platform and image identity before interpreting results.

Return context, image identity, command status, runtime, critical/high and fixable text reports for the three services. Preserve unfiltered reports and JSON locally; supply relevant files if needed for package-level analysis. No need to upload entire SBOMs initially. A current scan is required before researching specific upstream fixes.

## Slice 1 — Observed baseline and initial triage (2026-12-02)

Maintainer executed baseline at bb212fd; private evidence tmp/security/fp053-baseline-cr22qzhK, Docker Engine 29.10.1, Compose 5.8.1, Scout 1.28.0, native Node 22.15.1 and pnpm 11.29.0, host 41 GiB available. All 21 image scan/inventory commands returned zero; all three SARIF and SPDX files were generated. Native full audit returned 1 and production audit returned 0; actual JSON was omitted from the supplied excerpt. No cause, severity or absence of production findings is inferred from exit status alone. No production service change reported.

Exact running image indexes: Studio sha256:1a26013dba2ff2f3571c42fbd558502637cd4a55ea40b077c7944dc0d09fdd39, Worker sha256:8e0bca93110e011a23f98eb9405d16d93b7fcee84b495157f2a5f3ac8f36a26b, PostgreSQL sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a. All Linux ARM64. PostgreSQL platform digest prefix d0205a117858 is distinct from its image index. Application images remain from 308110a.

The supplied report starts partway through the Worker critical/high output, so the complete Studio total, full native audit, runtime versions and tar location remain missing. Worker 4C/115H (119 findings in 16 packages); PostgreSQL 4C/30H (34 in one package). Studio and Worker each report 19 fixable high findings in three packages, no fixable critical. PostgreSQL reports all 34 as having upstream fixes in Go stdlib, not necessarily an available fixed official image. Counts across images overlap; not unique CVE totals.

| Component             | Observed version | Scout fixed version      | Initial disposition                                                                  |
| --------------------- | ---------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| tar (npm)             | 7.5.23           | 8.0.0, 8.0.2, one 7.5.24 | 17 high per app image; locate embedded owner before changing anything.               |
| ws                    | 8.21.0           | 8.23.0                   | 1 high per app image; inspect compatible renderer resolution.                        |
| http-proxy-middleware | 4.2.0            | 4.2.2                    | 1 high per app image; vendored under @rspack/core 2.3.0 compiled directory.          |
| Go stdlib in gosu     | 1.24.6           | multiple, up to 1.26.9   | 4 critical/30 high; check official candidate and actual binary symbol applicability. |

Upstream references for assessment (not proof of the installed artifact's applicability): [ws CVE-2026-140009](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr), [tar CVE-2026-140240](https://github.com/isaacs/node-tar/security/advisories/GHSA-7c32-79xj-j3jp), [proxy CVE-2026-140102](https://github.com/chimurai/http-proxy-middleware/security/advisories/GHSA-hvp5-3mrg-q5hg), [gosu security policy](https://github.com/tianon/gosu/security) and [official Postgres discussion](https://github.com/docker-library/postgres/issues/1324). These support investigating the reported fixes and actual binary reachability; they do not prove all findings exploitable or fixed in FramePilot.

Current pnpm-lock.yaml resolves ws 8.21.0 under @remotion/renderer 4.0.547. There is no independent tar or http-proxy-middleware resolution in the lockfile. Do not add global overrides for vendored packages or manually alter compiled files. Determine tar ownership, inspect compatible parent versions and verify the actual installed artifact. A targeted ws override is a candidate subject to registry integrity, lockfile regeneration and real render regression. No fabricated integrity hashes or unverified lockfile edits. Do not modify the official database entrypoint or swap gosu ad hoc; a version-only Go scanner is not a symbol-level applicability assessment. All original findings remain open, including Debian media/library findings not fully supplied.

Next collect a compact package summary, missing audit JSON and relevant locations from the existing private files, not another full scan. Resolve candidate registry metadata and official database image manifest without pulling/deploying it. Only then select the minimal dependency changes. No runtime remediation or risk acceptance in this slice.

## Slice 2a — Confirm package ownership and patch ws (2026-12-02)

Maintainer supplied the missing compact reports at 5dd3703. Studio 4C/114H (118 in 15 packages), Worker 4C/115H (119 in 16), PostgreSQL 4C/30H (34 in one). Both application images run as node UID/GID 1000, Node 22.23.5, pnpm 11.29.0, Debian 12 FFmpeg 5.1.9-0+deb12u1, Python 3.11.2; Worker Chromium 156.0.8078.114. PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1), gosu 1.20 built with Go 1.24.6 for linux/arm64; SHA-256 c216cb762520edb5ab0acb21cb9bc4bcc5f1544d365e8952a21514f04ea233ee. The current postgres:16 registry index matches the deployed ce8115080264 index exactly; its ARM64 manifest d0205a117858d3e6cb6b6a47fa4803c92cf14c393efd26dffb5d4f989ddd968c derives from official source ac9627dcf544a8454f212a12ddeebfcdc0803d3e, 16/trixie. Repulling that same index is not remediation.

Full native pnpm audit: exactly one high (advisory 1251030, GHSA-37g9-w4hg-h9qr / CVE-2026-140009) in ws 8.21.0, five paths through @remotion/cli/@remotion/renderer; production-only audit reports zero. The CLI is declared as a development dependency but used for actual renders, so the latter result alone does not establish operational safety. The [publisher advisory](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr), dated November 12, 2026, confirms 8.23.0 as the patched 8.x release (CVSS 7.5, availability impact). Maintainer's registry metadata confirms that exact release and its SHA-512 integrity; [tagged package manifest](https://github.com/websockets/ws/blob/8.23.0/package.json) confirms unchanged Node engine floor and optional peer dependencies, no regular dependencies. The available Remotion 4.0.548 [renderer manifest](https://github.com/remotion-dev/remotion/blob/v4.0.548/packages/renderer/package.json) still pins ws 8.21.0; its [bundler manifest](https://github.com/remotion-dev/remotion/blob/v4.0.548/packages/bundler/package.json) still pins Rspack 2.3.0. Keep all Remotion packages at the tested 4.0.547 release.

Add exact parent-scoped pnpm override @remotion/renderer@4.0.547>ws: 8.23.0 and corresponding minimal lockfile change using the maintainer-supplied registry integrity and confirmed peer metadata. Lockfile is authored from verified metadata, not generated by running pnpm in the remote editing environment. Validate frozen install and confirm one resolved ws version, regenerate/compare lockfile locally, rerun both audits, static checks, all unit/browser tests and build. No unrelated resolution changes, ignored advisory or renderer upgrade. Actual compatibility and container remediation are pending real render and image verification.

Remaining owners: tar 7.5.23 is located in /usr/local/lib/node_modules/pnpm/dist/node_modules/tar/package.json, the global package manager, not the workspace graph. Registry confirms tar 8.0.2 requires Node >=22, but installing it independently cannot patch pnpm's private copy. Rspack 2.3.5 is available; its embedded proxy version has not yet been inspected. The next candidate investigation should inspect actual pnpm and Rspack package contents and compatible releases without installing them globally or changing the production runtime. A package's version number or manifest alone does not prove its vendored code is patched. The 17 tar and one proxy findings per image, all 34 gosu findings and Debian findings remain open. No production service change or risk acceptance.

### Slice 2a — Verified workspace remediation

Maintainer verified at eb6e284 on 2026-12-02: frozen install passed with 730 lockfile entries accepted by supply-chain policies (7.1s install); lockfile-only install reported already up to date (182ms), no lockfile diff. Exactly one ws resolution, 8.23.0, under the unchanged Remotion 4.0.547 renderer. Full and production pnpm audits both report no known vulnerabilities. Formatting, workspace/E2E lint and typecheck, 530/530 Vitest (56 files, 4.18s), all workspace builds and 33/33 Chromium Playwright (2.3m) passed. License reminder retained. Diff check completed without error. The supplied log ends before a git status check; no claim of independently verified clean working tree. This resolves the recorded workspace audit finding; native real rendering and candidate image scans remain required. Deployed images still contain the original dependencies.

## Slice 2b — Inspect candidate package contents

The previous compact evidence establishes ownership of the remaining fixable JavaScript findings. Inspect published package archives rather than infer vendored code versions from their parent releases. Select a current stable pnpm 11.x candidate, compare the pinned 11.29.0 archive, and compare Rspack 2.3.0 with candidate 2.3.5. Retain registry version, engine and integrity metadata, archive hashes, bundled package paths and versions. Use private ignored tmp/ storage and archive member reads only; do not install candidate packages globally, execute their scripts or unpack untrusted archives over the repository. Archive metadata is evidence of declared bundled versions, not a guarantee of implementation integrity. Missing metadata is inconclusive, not a clean finding. No automatic major package-manager upgrade. If a candidate does not include the reported fix, consider a smaller runtime dependency boundary or wait for an upstream fix rather than overriding an embedded copy.

Compare node:22-trixie-slim manifest identity and availability for the later Debian runtime evaluation. Metadata retrieval alone does not demonstrate fewer vulnerabilities or media compatibility. Do not change Dockerfile, Compose, production services or database before reviewing results. Avoid repeating full scans until an actual candidate artifact exists.

### Slice 2b — Candidate archive evidence and selected next change

Maintainer verified clean synchronization at 002e029 and supplied candidate archive inspection on 2026-12-02. Private evidence: tmp/security/fp053-candidates-spp9xlfj. Latest stable pnpm 11.x remains 11.29.0 (bundled tar 7.5.23); registry latest-12/latest is 12.25.1. No newer stable 11.x candidate. Rspack 2.3.0 and 2.3.5 both declare Node ^20.19.0 or >=22.12.0. Published archive metadata shows compiled/http-proxy-middleware/package.json version 4.2.0 in 2.3.0 and 4.2.2 in 2.3.5, matching the scanner-reported patched version. Archive SHA-256 values recorded: pnpm 11.29.0 2910b640d6504f682a11b4b3bca9668ff812d41dd7a23cd1596944c44214db71; Rspack 2.3.0 c6946452cedee2e110f87464e02756dd7d770eaeccf068f809254451aeb9be2f; 2.3.5 ab8e4de6c4cc963e7e17a826ef7765d1ab137f4808a1aca4bd7c2684fda185d2. Registry integrity for Rspack 2.3.5: sha512-4TG6zGTemEU/FU7bymDgeFOO7CRdd7ucn0CmXo+3cG6EhYmY5+hpAFYBRgxDbDuL4Bwo/s5GsgUvZuI7rLqVbQ==. Archive hashes are observations, not independent signatures.

Select a parent-scoped override @remotion/bundler@4.0.547>@rspack/core: 2.3.5, retaining the existing ws override and Remotion version. Unlike the prior ws patch, this changes a native binding dependency family and peer-resolution keys. Generate the complete lockfile locally with pinned pnpm 11.29.0; do not hand-edit the native platform integrity entries or commit the override without its matching lockfile. Inspect the diff for unexpected dependency changes and verify core/binding versions and actual embedded proxy metadata before static/unit/browser checks and real rendering. This is a proposed candidate, not an applied or verified patch yet.

Inspect pnpm 12.25.1 archive and engine requirements separately; no package-manager major migration authorized by archive metadata alone. If its tar remains vulnerable or engine requirements are incompatible, evaluate eliminating the runtime package-manager dependency without removing required render tooling. Do not remove individual embedded tar files.

Official node:22-trixie-slim index sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6, ARM64 manifest sha256:8eed66e1bfd5380cc86d78b52f84e048fcc82fc3a080dc0c9d5eb735b90640b3, official source 1274f3ee37d4d0e59d308ea25b83d9e21e4db862, manifest creation 2026-11-24T04:47:12Z. Candidate metadata only; no build, scan or compatibility result. Retain Bookworm default until isolated candidate image and real media regression justify a change. PostgreSQL unchanged. No risk acceptance.

### Slice 2b — Verified native Rspack correction

Maintainer generated and inspected the matching lockfile locally with pnpm 11.29.0. Commit 4732942 contains only pnpm-workspace.yaml and pnpm-lock.yaml, 101 insertions/90 deletions. Frozen install and policy check passed; Rspack core and platform bindings resolved to 2.3.5, ws remained 8.23.0. The installed compiled proxy package reports 4.2.2. Dependency traversal from the Remotion CLI through bundler, core and binding and actual process shared-object reporting confirm that the Darwin ARM64 2.3.5 native binary loaded, despite stale 2.3.0 virtual-store directories. No manual deletion of package contents.

Known upstream peer conflict: optional @rspack/binding-wasm32-wasi 2.3.5 (cpu wasm32) pins @emnapi/core and @emnapi/runtime 2.0.0-beta.4 and @napi-rs/wasm-runtime 1.2.7. The latter declares ^1.7.1 or beta.2/beta.3, not beta.4, and registry latest remains 1.2.7. pnpm peers check reports these two unmet peers; Sharp's separate 1.11.3 optional runtime remains unchanged. This is not a clean peer graph. No global downgrade or suppression. WASM is outside the tested native scope; do not claim support for WASM or untested platforms. Revisit before any such distribution. Linux ARM64 binding/runtime still requires actual candidate verification.

Both audits report no known vulnerabilities; formatting, integrated lint/typecheck, 530/530 Vitest (56 files, 4.13s), workspace builds, 33/33 Chromium Playwright (2.3m) and diff checks passed. Generated next-env.d.ts restored; 4732942 pushed and clean. This is native dependency and automated regression evidence, not real render acceptance or a deployed-image fix.

## Slice 2c — Isolated pnpm 12 migration gate

Maintainer inspected pnpm 12.25.1 from the registry on 2026-12-02. Archive SHA-256 afbe1c8fc39c80df66d6ae92fb7454ef4849b51396dbdc0d21fd9c09680d6369, registry integrity sha512-psZ31wNNPXmvE28z2zPNbUEz1z+lZaBr1kqPCW0lN92HoI1o4Y/zd3cf9RwY4uwxvgO0RnDrGeJBiQ6uOu0Bag==. Published package declares Node >=18, but embedded tar 8.0.2 declares Node >=22, compatible with the project's existing Node 22.13+ constraint. The embedded version matches the highest scanner-reported tar fix; this is a candidate for all 17 reported tar findings, not a rescan result.

Use the [pnpm 11 to 12 migration guide](https://pnpm.io/migration-v11) as the compatibility reference. First test in a disposable detached worktree of the synchronized source, using the previously inspected archive and an isolated npm prefix (no global upgrade). Verify archive integrity against the observed registry SRI, preserve build-script allowlist and security policy settings, retain both targeted overrides, update candidate packageManager, Dockerfile installer pin and active README setup instructions together. Historical verification records keep their actual tool versions. Let pnpm generate any lockfile changes and inspect the complete diff; avoid resolution refreshes, broad overrides or weakening dependency security gates. Verify a fresh frozen install, actual candidate pnpm version and embedded tar metadata, both audits, peer diagnostics, static/unit/browser/build checks. Compare with the already recorded optional WASM conflict; any additional conflict requires assessment. No production service, database, model or global package-manager changes. No test env or private media copied to the worktree.

Do not merge until the migration results and lockfile diff are reviewed. Keep the candidate worktree and private evidence intact for review. Subsequent isolated real renders and exact-image scans must establish the actual operational and container results. Debian Trixie evaluation remains a separate change. No release risk acceptance.

### Slice 2c — Verified isolated package-manager migration

Maintainer verified on 2026-12-02 in detached worktree tmp/security/fp053-pnpm12-GlSpO9Hz/checkout at 19ae92f. Archive SRI matched; isolated npm installation used --ignore-scripts and pnpm 12.25.1 ran through Node.js, with embedded tar 8.0.2. Lockfile-only generation and fresh frozen installation passed supply-chain checks (572 packages reused from host store, esbuild side-effects cache reused). Both targeted overrides retained: one ws 8.23.0 and one Rspack 2.3.5. Peer diagnostics report exactly the two previously known optional WASM conflicts, exit 1; not suppressed.

Reviewed complete lockfile diff: 177 added lines, prepending a separate version-9 lockfile document for config/package-manager dependencies, pnpm 12.25.1 and sixteen optional platform executables with integrity metadata. Existing application lockfile document unchanged in the supplied diff; no new application resolution or build allowlist change. The lockfile inventory does not establish which executable packages are physically installed or executed. Both audits reported no known vulnerabilities; formatting, integrated lint/typecheck, 530/530 Vitest (56 files, 4.80s), all workspace builds, 33/33 Chromium (2.3m) and diff checks passed. Generated next-env.d.ts is excluded from integration. No fresh-machine or real render acceptance claimed; main checkout and deployed images unchanged.

Accept the tested source migration for integration. Carry the exact generated lockfile and packageManager pin from the worktree; align Dockerfile and README npm installer commands to --ignore-scripts, the tested Node.js execution mode. This flag applies only to installation of pnpm itself, not the workspace's existing dependency build allowlist. Do not remove optional executable entries or claim they are absent from candidate images without inspection. Use the isolated pnpm binary for the initial main frozen install, formatting and audits; no global installation required. Verify synchronized source and exact four-file diff before push. Native tool installation, Linux image build, pnpm execution mode after npm removal, actual bundled tar and native Rspack binding, real rendering and image rescan remain pending. No new deployed security claim. Retain the candidate worktree and evidence until integration is confirmed.

### Slice 2c — Main integration verified

Maintainer integrated the exact candidate lockfile at d271325 on 2026-12-02. Frozen install with isolated pnpm 12.25.1 and supply-chain policy check passed; cmp against the worktree lockfile succeeded; both native audits reported no known vulnerabilities, formatting/diff checks passed. Commit changes only Dockerfile, README.md, package.json and pnpm-lock.yaml (181 insertions, four deletions), aligning the npm bootstrap with --ignore-scripts. Clean pushed main; no global package-manager installation or production image replacement reported. The previous automated regression remains applicable to the unchanged application dependency graph; Linux build/runtime and real render verification still pending.

## Slice 3a — Isolated Trixie image candidate

Build both existing Dockerfile targets for linux/arm64 using NODE_IMAGE=node:22-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6 (reviewed ARM64 manifest 8eed66e1bfd5380cc86d78b52f84e048fcc82fc3a080dc0c9d5eb735b90640b3). Use distinct local candidate tags and record the clean checkout commit, UTC date, host available disk, build logs and exact image identifiers. No change to Dockerfile default or Compose service tags. Do not start, recreate or stop production services, publish images, mount the database volume or copy secrets into candidates. The Dockerfile already accepts this build argument. Check disk availability before building; retain existing deployed images and backups, never prune as part of this procedure.

Build Studio first and Worker second, sharing successful intermediate layers. A fresh base/package build can contact registry, Debian, npm, GitHub and Python package sources. The pinned base index does not pin subsequent apt or transitive Python dependencies. Preserve build errors and stop if a build fails; no unreviewed compatibility substitutions. Inspect each candidate using a disposable non-networked container with its default unprivileged user and no project data/model mounts. Verify Debian release, Node version, pnpm 12.25.1 and actual tar 8.0.2, absence of npm/npx and venv pip, Kokoro import, FFmpeg and whisper-cli, Worker Chromium and actual Linux ARM64 Rspack binding loading. Resolve ws through the Remotion renderer and compiled proxy through the active bundler; do not infer versions from a stale virtual-store directory. Record any pnpm executable packages and observed execution mode; do not claim they are absent solely from the lockfile. Run a small local synthetic H.264 encode/decode probe in Worker. These are preliminary runtime checks, not real narrated export acceptance.

Scan exact candidate image IDs with the same Scout version and full, critical/high, fixable, SARIF and SPDX reports retained in private ignored tmp/security. Compare findings with the December 2 baseline, including exact package paths and CVEs; distinguish advisory changes, new findings and remediation. A failed scanner or missing output is not a clean result. No suppression. Candidate build labels record the source revision, not cryptographic proof or a signed attestation. Do not select the base or replace running services based on scanner counts alone. Real isolated generation, speech/alignment, narrated render, full decode, visual/audio review and historical export integrity verification remain mandatory before deployment. PostgreSQL/gosu stays unchanged in this slice. No risk acceptance.

### Slice 3a — Candidate build evidence

Maintainer built both Linux ARM64 Trixie targets at 4237f71 on 2026-12-02; private evidence tmp/security/fp053-trixie-2JSvI9NU. Supplied excerpt begins midway through Studio build, so earlier build/context details are not independently reviewed. Both final image exports succeeded; final git status printed no tracked changes. Candidate tags:

- framepilot-studio:fp053-trixie-4237f71: index sha256:628e86853d617e2c4fd9102047c46d43174a94baae2453a0a197ab878dd0e70d; platform manifest sha256:92fad0ac9f6d8063819b2e4d17adda00935f73dd58e7a6f97b19107d75c05a38; config sha256:98e64d141b64a5b6404055cfcecc66c0703d7b5b5a331ae068fe1a11116078ff; attestation manifest sha256:6853b2d107b5f12b1760d0e0a7a636177508be9c8440b56c44fb6914915dd439; size 4665274768 bytes; created 09:32:34 UTC.
- framepilot-worker:fp053-trixie-4237f71: index sha256:719402aaa4b5e7d53dc18526f5a54ef3485e5559d1c0a39e452bc56b0a2b632b; platform manifest sha256:7fd1341a0d6ba0f68a2ed0cefab74b31be4e6d168a1cd34205362d1e7f898189; config sha256:b22358c8eebec145da3d3ef97cdf3a35518ff27d1388b74dafb853a7602fb686; attestation manifest sha256:549bbf036ba0f4f0a9414b383e9ad3b278d95bfb8ffa714a4c4435c7069da9d3; size 5241504098 bytes; created 09:33:47 UTC.

Worker reused the Studio build's successful shared layers. Build evidence: Debian FFmpeg 7:7.1.5-0+deb13u1, Python 3.13.5, TIFF 4.7.0-3+deb13u3, Chromium 156.0.8078.114-1~deb13u1 (Worker), GCC 14.2.0 compiled whisper-cli from v1.9.6. Kokoro 0.6.1 installed with NumPy 2.5.5 (previous Bookworm 2.4.6), ONNX Runtime 1.32.0 and other resolved dependencies; pip check and Kokoro import succeeded, pip removal succeeded and pnpm 12.25.1 ran after npm/npx removal. BuildKit emitted attestation manifests; contents/signatures and policy satisfaction not verified. Host free disk at end 34 GiB (84% used). No production service replacement reported. The newer OS and Python/NumPy versions require real media acceptance; do not treat successful build/import as proof of compatible runtime behavior.

Next inspect exact built indexes without rebuilding: non-networked default-user runtime probes and full/critical-high/fixable scans with SARIF/SPDX outputs. Confirm active pnpm/tar, Remotion renderer ws, Rspack core/binding/compiled proxy and loaded Linux ARM64 native binary, and synthetic media encoding/full decoding. Preserve scanner results even when nonzero; confirm deployed service identities before/after. Evaluate the actual residual Debian and npm findings before choosing the base. No release risk disposition or production deployment yet.

## Slice 3b–3c — Verified Trixie security and real runtime acceptance

Maintainer verified on 2026-12-02 at documentation-only successor 0e4704e. Both Linux ARM64 candidates were built from 4237f71819183ad9f2165d95eb19af38767707e6; neither was rebuilt or deployed during this assessment.

### Exact-image security assessment

Docker Scout 1.28.0 completed all 14 scan and policy commands with exit code zero (collection success, not policy clearance).

| Finding               | Studio baseline | Studio Trixie | Worker baseline | Worker Trixie |
| --------------------- | --------------- | ------------- | --------------- | ------------- |
| Critical              | 4               | 0             | 4               | 0             |
| High                  | 114             | 4             | 115             | 4             |
| Fixable critical/high | 19              | 0             | 19              | 0             |

- Studio index: sha256:628e86853d617e2c4fd9102047c46d43174a94baae2453a0a197ab878dd0e70d.
- Worker index: sha256:719402aaa4b5e7d53dc18526f5a54ef3485e5559d1c0a39e452bc56b0a2b632b.
- Studio: 14 medium, 111 low and one unknown-severity finding. Worker: 25 medium, 124 low and one unknown-severity finding.
- Both report B (78%) and five of seven policies met. Copyleft detection and missing attached SPDX SBOM attestation remain unresolved; standalone SPDX inventories do not satisfy the attached-attestation requirement.
- SARIF and SPDX JSON reports retained privately. Report entries are not necessarily unique vulnerabilities.
- Both candidates report the same four high CVEs: Expat CVE-2026-137992, CVE-2026-118370 and CVE-2026-117610; Speex CVE-2026-116741. Scout reports no fixed version for the installed Trixie packages. Upstream disposition and applicability remain open.
- Previously reported critical findings are absent from candidate reports; scanner absence alone does not establish upstream remediation or non-applicability. PostgreSQL remains unchanged with its previously reported 4C/30H gosu findings.

### Candidate runtime verification

Both exact images passed non-networked default-user probes: Debian 13.8, Linux ARM64, UID/GID 1000, Node 22.23.5, pnpm 12.25.1, embedded tar 8.0.2, Python 3.13.5, kokoro-onnx 0.6.1, NumPy 2.5.5, ONNX Runtime 1.32.0, FFmpeg 7.1.5 and TIFF 4.7.0-3+deb13u3. npm/npx and Kokoro virtualenv pip absent; configured /opt/kokoro/bin/python imports kokoro_onnx successfully.

Active Remotion CLI, renderer and bundler 4.0.547 resolve through workspace dependencies; renderer ws 8.23.0, Rspack 2.3.5, embedded http-proxy-middleware 4.2.2 and actual loaded Linux ARM64 GNU Rspack native binding 2.3.5 verified in both images. Worker Chromium 156.0.8078.114 and three-second 640x360 synthetic H.264/AAC encode/full decode passed. Optional pnpm executable inventory does not prove active execution implementation. Known optional WASM peer warnings remain unsuppressed; WASM unsupported/unverified.

### Fresh integrated container workflow

Exact Trixie Worker ran the existing HTTP acceptance harness with a disposable in-container Studio build, dedicated framepilot_test database, new isolated media directory and read-only model mounts. No published acceptance ports, image rebuild or production image replacement. Local qwen3:4b, inference/render concurrency one, remote Ollama disabled, trusted host bridge enabled, macOS caffeinate -i.

- Project: 7c9f4e63-67d1-4934-b0ff-be9499f8c158; revision: 02d758d8-38c0-4f55-af67-e086a9bc9b72.
- Generation job: 8bb6656b-3196-45dd-a1a4-9c216b2023b8; media job: a8ca0e10-a6e6-4c35-8396-389a9608de7d; render job: e6749730-d7b5-4638-bcf1-69746e92a924.
- Manifest: 79a523d4-dae8-4e94-b86a-381265cce555; canonical SHA-256: 1f300be23b5925f443dc5f08b2aab4a3f7bfe29f3e139fd5ae0da161fbd6c042.
- Export: 5952df71-be47-4392-b084-235c878b0cda.

All three jobs completed on attempt one; three fresh speech and three caption cache misses, three verified audio assets, eight verified export files, no pending migrations. All reported HTTP acceptance assertions passed, including queued cancellation, invalid requests, stale edit rejection, approved immutability, worker/Studio restart and HTTP range verification. Exit zero.

Generation 52168ms, media 15248ms, render job 57170ms; renderer 56302ms, complete measured workflow 126707ms excluding Studio build. 124 resource samples, zero failed samples; peak sampled tree RSS 3249172480 bytes; cgroup peak 3290427392 bytes against 6442450944-byte limit, all reported memory event counters zero. One fresh fixture, not a controlled Bookworm/Trixie performance comparison. Host Ollama outside container sampler; retain concurrency one.

### Independent output verification

All eight files independently matched acceptance-reported sizes and SHA-256 fingerprints. Host FFmpeg 9.1 independently verified H.264 1920x1080 at 30 fps, 641 frames, 21.366667s video, stereo AAC 48000Hz and 21.376000s audio. Restricted-input full video/audio decode passed. Mean volume -26.0 dBFS and sample peak -6.7 dBFS; not integrated loudness or true peak.

MP4 1277063 bytes; SHA-256: e6edb6afc9790c2fb71d13f14a5f3370eaaedc196e2b8fa892161bcdcce53155. Maintainer confirmed six manual audiovisual checks: complete playback, audible narration, caption match, transitions, absence of unintended visual/audio defects and ending alignment.

### Production integrity and remaining limitations

Idle production Studio/Worker were temporarily stopped and restarted; original Studio, Worker and PostgreSQL container/image identities retained. PostgreSQL not stopped or recreated. All five selected production table counts and sorted row-content fingerprints matched before/after: 58 assets, 15 exports, 83 jobs, 10 projects, 26 revisions. Regular non-symlink production media paths and SHA-256 fingerprints matched. These checks do not prove equivalence outside measured scope. Restored production health ready with ten successful diagnostics; deployed runtime remains Bookworm.

Acceptance export is in isolated private storage. Later reconciliation of its test records must use matching data root; do not globally reconcile the shared test database against a different root. Three existing Turbopack filesystem tracing warnings remain. Standalone Trixie Studio image still requires HTTP/deployment regression; long-form Trixie performance unverified. Host approximately 17 GiB free after acceptance versus several TiB container-visible capacity; FP-054 already tracks this diagnostic scope discrepancy.

Private raw scans, SBOMs, runtime logs, resource measurements, acceptance artifacts and independent fingerprints retained under tmp/security/fp053-trixie-2JSvI9NU (acceptance-u9RiwNfa for the real workflow). Do not commit raw evidence or generated media. Trixie is preferred for the tested application workflow, not yet the adopted base. FP-053 remains open for residual CVEs, PostgreSQL gosu, supply-chain attestations, final image qualification and deployed regression. No residual risk exception or public distribution approval.

## Slice 4a — PostgreSQL gosu applicability assessment

Maintainer verified on 2026-12-02 at ec97d7c. The deployed PostgreSQL 16.16 image already uses Debian 13.8 Trixie, Linux ARM64. Its index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a matches the registry postgres:16 index at assessment; ARM64 manifest sha256:d0205a117858d3e6cb6b6a47fa4803c92cf14c393efd26dffb5d4f989ddd968c, official image source ac9627dcf544a8454f212a12ddeebfcdc0803d3e. Upstream latest stable gosu release was 1.20 (2026-10-25). No newer official replacement demonstrated. Preserve the official entrypoint; no custom privileged-component substitution.

### Exact binary and analysis configuration

The deployed /usr/local/bin/gosu is root:root, mode 0755, static Linux ARM64 ELF, reported not stripped, 1830902 bytes. Container and copied binary SHA-256 match: c216cb762520edb5ab0acb21cb9bc4bcc5f1544d365e8952a21514f04ea233ee. The official entrypoint invokes gosu postgres when initially root; observed running PostgreSQL UID/GID 999, CapEff zero. This does not establish absence of startup exposure. PostgreSQL was not changed or restarted during this assessment.

Embedded metadata: gosu v1.20.0, Go 1.24.6, CGO disabled, Linux ARM64 v8.0, moby/sys/user v0.4.1 and golang.org/x/sys v0.1.0. Upstream tag 1.20 at commit 29b939aa5bd4dc588af765b8248f6e39150d2565 has matching module versions/checksums and compiler configuration. Metadata consistency is not byte-for-byte build reproduction or signed release verification.

Isolated Darwin ARM64 Go 1.27.4 archive checksum 91a44a2b8a716600ad94a4f143e156116620db8828086a6e3602291be9bd0bb4 matched official download metadata; govulncheck v1.10.0 installed with public module checksum verification. Historical Go 1.24.6 archive checksum 4e29202c49573b953be7cc3500e1f8d9e66ddd12faa8cf0939a4951411e09a2a also matched official download metadata. Historical compiler used only for analysis, not replacement binaries. Source environment GOOS=linux, GOARCH=arm64, GOARM64=v8.0, CGO_ENABLED=0, GOTOOLCHAIN=local, GOFLAGS=-mod=readonly, GOWORK=off. go mod verify passed; exact source remained clean. Scanner source JSON confirmed go1.24.6. Both scans used https://vuln.go.dev, database last modified 2026-11-24T15:56:00Z, scanner v1.10.0; text and structured commands all exited zero. No upstream exclusion wrapper executed.

### Reconciliation and proposed dispositions

All 34 Scout critical/high findings map to Go advisories; all concern embedded stdlib 1.24.6. Raw Scout severity and fix metadata retained unchanged. Across all severities binary results were 56 module-only and three package-level IDs, source 57 module-only and four package-level IDs; both report zero symbol-level findings. For critical/high only:

| Classification | Binary | Source |
| -------------- | -----: | -----: |
| Module only    |     32 |     32 |
| Advisory only  |      1 |      0 |
| Package level  |      1 |      2 |
| Symbol level   |      0 |      0 |
| Unmapped       |      0 |      0 |

The 32 module-only CVEs in both analyses are:

- Critical: CVE-2025-68121, CVE-2026-39821, CVE-2026-78663.
- High: CVE-2025-58187, CVE-2025-58188, CVE-2025-61723, CVE-2025-61725, CVE-2025-61726, CVE-2025-61729, CVE-2026-25679, CVE-2026-32280, CVE-2026-32281, CVE-2026-32283, CVE-2026-33811, CVE-2026-33814, CVE-2026-33818, CVE-2026-39820, CVE-2026-39836, CVE-2026-42499, CVE-2026-42504, CVE-2026-56853, CVE-2026-56859, CVE-2026-56862, CVE-2026-56866, CVE-2026-78659, CVE-2026-78660, CVE-2026-78667, CVE-2026-78669, CVE-2026-94439, CVE-2026-94440, CVE-2026-97031 and CVE-2026-97032.

Proposed scoped non-applicability for this group: affected packages/symbols not detected in either analysis, corroborated by the resolved Linux ARM64 dependency graph (no TLS, HTTP, DNS, mail, IDNA, PEM, ASN.1 or XML processing packages). Gosu main and SetupUser perform argument handling, user/group file lookup, credential changes and exec, not network protocol handling. Individual CVE-to-Go advisory mappings and Scout fixed-version metadata remain in the private reconciliation JSON.

Focused package-level review against official Go advisories on 2026-12-02:

- [GO-2026-6604 / CVE-2026-56857](https://pkg.go.dev/vuln/GO-2026-6604), critical 9.8: Windows junction handling in Root operations, fixed in Go 1.26.9 (also 1.27.2). Source package-level report despite Linux target; binary advisory-only. Proposed platform-based non-applicability to this Linux executable.
- [GO-2026-4970 / CVE-2026-39822](https://pkg.go.dev/vuln/GO-2026-4970), high 7.8: affected OpenInRoot and Root file operations, fixed in Go 1.25.12 (also 1.26.5). Both scans package-level only; no affected symbol identified. Gosu does not directly invoke these APIs. Proposed scoped non-applicability, supported by matching source call analysis and exact binary.
- [GO-2026-4864 / CVE-2026-32282](https://pkg.go.dev/vuln/GO-2026-4864), medium: Linux Root.Chmod/Fchmodat behavior, fixed in Go 1.25.9 (also 1.26.2). Both scans package-level only; no affected symbol identified. No direct Root.Chmod use. Same proposed scope.
- [GO-2026-4602 / CVE-2026-27139](https://pkg.go.dev/vuln/GO-2026-4602), low: metadata boundary of Root-opened directories; affected OpenInRoot, Root.Open and Root.ReadFile, fixed in Go 1.25.8 (also 1.26.1). Both scans package-level only; no affected symbol identified. Same proposed scope.
- Additional lower-severity CVE-2026-39824 in golang.org/x/sys v0.1.0 maps to GO-2026-5024, Windows-only Unicode string handling; source module-only, no vulnerable symbol. Fixed in v0.44.0 according to source scan. Proposed platform-based non-applicability only for Linux. Other lower-severity findings remain in raw inventories; no blanket disposition for PostgreSQL OS packages or unrelated Go advisories.

### Limitations and maintainer gate

Recommendation: retain the exact official PostgreSQL image for tested trusted-local Linux ARM64 use; no demonstrated applicable symbol-level vulnerability among these 34, not a patched compiler, vulnerability-free image or formal security certification. [govulncheck limitations](https://pkg.go.dev/golang.org/x/vuln@v1.10.0/cmd/govulncheck#hdr-Limitations) apply, including static analysis limitations. Both reports use the same dated advisory database; advisory coverage can change. No blanket suppression, VEX assertion, unconditional risk exception or distribution approval. Maintainer approved this bounded disposition on 2026-12-02 after review of the technical evidence recorded at e9476c0. Re-evaluation is mandatory on image/binary/platform/configuration changes, new advisories and before release qualification. Keep local-only binding, trusted operators and official entrypoint; prefer a reviewed supported upstream update if applicable. Any custom rebuild would require separate provenance, privilege-transition, initialization, persistence and recovery validation.

**Maintainer-approved disposition (2026-12-02):** “I approve the bounded FP-053 PostgreSQL gosu security disposition for the exact assessed image and trusted single-user Linux ARM64 deployment, subject to reassessment before release qualification.” Retain the assessed official PostgreSQL 16.16 image and existing gosu privilege transition. The approval covers the documented assessment of the 34 critical/high gosu findings for index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a and binary SHA-256 c216cb762520edb5ab0acb21cb9bc4bcc5f1544d365e8952a21514f04ea233ee only. Preserve original scanner severities and findings; no claim of remediation, blanket suppression, approval of unrelated vulnerabilities, other platforms, public hosting, untrusted workloads or packaged distribution. Slice 4a assessment and scoped approval are complete; the wider FP-053 release gate remains open.

Private evidence tmp/security/fp053-gosu-5vtUD1Jp includes original binary, exact-image metadata, postgres-findings.json, binary scan text/JSON, gosu-cve-reconciliation.json, upstream checkout and source-analysis-kBOafZP3/source-reconciliation.json plus full raw reports. Original copied binary checksum unchanged, all production services retained, clean repository. Isolated analysis tooling used about 564 MB plus 362 MB for historical analysis; host 17 GiB free afterward. Preserve evidence; defer targeted tool/cache cleanup to disk-capacity slice.

## Slice 4b — Residual application CVE assessment

Maintainer verified on 2026-12-02 at c1fd94f. Scope: the exact Linux ARM64 Trixie Studio and Worker candidate indexes recorded in Slice 3b–3c (628e86853d61 and 719402aaa4b5). Both report the same four high findings; none has a demonstrated supported Trixie package fix as of this advisory review. Neither candidate was rebuilt or deployed.

### Native runtime inventory

Both candidates contain libexpat1:arm64 2.9.0-1~deb13u1 and libspeex1:arm64 1.2.1-3. Shared library SHA-256 fingerprints match across both images:

- libexpat.so.1.13.0: 9852d754604063d671c14e66817b2d55d70883ac83208af3d85a8b847e66c522.
- libspeex.so.1.5.2: a3e2fae4428292bc7565ae9eefe49d184317f93b738fbeb1aefa205b525158d3.

Both FFmpeg and FFprobe have transitive dynamic linkage to both libraries. Python 3.13.5, Fontconfig and Worker Chromium link Expat; Python's built-in pyexpat uses the installed Expat 2.9.0 library as confirmed by process mappings. Node and whisper-cli did not show either library in ldd, not proof of total absence of other static or dynamically loaded code. Installed dependency metadata identifies libavcodec61 as a Speex dependent; Expat dependents include Python, Fontconfig, Mesa and GBM, with additional Worker Chromium and D-Bus packages. Do not remove these libraries independently. Local apt-cache output reflects installed dpkg status only, not current repository metadata.

Initial Studio probe stopped because pyexpat lacks **file**; corrected built-in-module detection and both image probes completed. Preserve original failed output. Both benign XML parser smokes passed. FFmpeg 7.1.5-0+deb13u1 offers native and external Speex decoders and the external encoder. Both candidates ran non-root in disposable network-disabled read-only containers with dropped capabilities, no production mounts.

### Targeted runtime verification

Both exact images generated a benign one-second 16 kHz mono Ogg/Speex fixture, successfully probed it using the file-only protocol and forced Ogg demuxer, decoded it using the default native decoder and explicitly selected external libspeex decoder. Both modes completed normally. In all four commands (encode, probe, default decode, external decode), linker diagnostics observed libavcodec bindings to speex_bits_init and speex_bits_read_from; no binding to speex_bits_init_buffer, speex_bits_set_bit_buffer or speex_bits_read_whole_bytes was reported by the selected filter. Bindings even during native decode indicate that these are not function-call traces; no comprehensive symbol inventory (readelf unavailable). Upstream FFmpeg 7.1 [decoder](https://www.ffmpeg.org/doxygen/7.1/libspeexdec_8c_source.html) and [encoder](https://www.ffmpeg.org/doxygen/7.1/libspeexenc_8c_source.html) use owned-buffer initialization; exact Debian-patched source not independently verified. These tests are not malicious-input tests.

Both Python parsers applied a benign internal DTD default attribute, and a newly created pyexpat parser had no external entity callback by default. Feature-list zero values are not proof that DTD or related features are disabled. Both fc-match invocations resolved DejaVu Sans and bound Fontconfig to XML_ParserCreate, XML_ParserFree and XML_ParseBuffer. Native XML processing is demonstrably present; no claim that affected functions are unreachable across all callers.

### Individual proposed residual risk dispositions

Debian security tracker checked on 2026-12-02:

- [CVE-2026-137992](https://security-tracker.debian.org/tracker/CVE-2026-137992), high, Expat: CPU exhaustion in attribute declaration processing; Trixie vulnerable, no fixed Debian version listed. Internal DTD processing confirmed in both images. Retain residual risk; trusted configuration and input boundaries reduce exposure, not a proof of non-applicability.
- [CVE-2026-118370](https://security-tracker.debian.org/tracker/CVE-2026-118370), high, Expat: attribute-count integer overflow and potential out-of-bounds writes. Trixie vulnerable; fixed in unstable starting 2.10.0-1. Exceptional document size prerequisites and bounded inputs/resources reduce exposure but are not universal limits on every native parser. Retain residual risk.
- [CVE-2026-117610](https://security-tracker.debian.org/tracker/CVE-2026-117610), high, Expat: external entity subparser handling can crash. Trixie vulnerable; fixed in unstable starting 2.10.0-1. Default Python parser has no external entity callback, but other parser configurations and callers are unverified. Retain residual risk.
- [CVE-2026-116741](https://security-tracker.debian.org/tracker/CVE-2026-116741), high, Speex: out-of-bounds write involving non-owned bit buffers in speex_bits_read_whole_bytes. Trixie vulnerable; fixed in unstable starting 1.2.1-4. Default native decoder and upstream external decoder/encoder owned-buffer usage support reduced exposure in tested paths, not comprehensive non-applicability. Ogg is allowed by FramePilot and codec inspection after probing is not a pre-parser security barrier. Retain residual risk.

Maintainer-approved bounded acceptance (2026-12-02, assessment commit 68c3f22) of these four explicitly enumerated unresolved high CVEs (eight image findings) only for the exact assessed candidates and existing trusted single-user Linux ARM64 local deployment. Preserve raw scanner results. No public hosting, untrusted media/XML/configuration, other architectures, distribution or release approval. Existing controls include loopback-only exposure, trusted operators and local files/models/configuration, non-root application containers, fixed media demuxers, file-only protocols, disabled MOV external references, per-request/artifact limits and subprocess deadlines. They reduce exposure or impact, not patch vulnerabilities. Do not import Debian testing/unstable packages or replace shared libraries ad hoc. Prefer reviewed supported stable security updates and repeat qualification after changes. Recheck upstream fixes, all advisory coverage (including additional Expat advisories), exact final images and applicability before release; new/unreviewed findings require their own disposition.

**Maintainer approval (2026-12-02):** “I approve the bounded FP-053 residual risk disposition for the four assessed Expat and Speex CVEs in the exact assessed Trixie application images, restricted to trusted single-user Linux ARM64 local deployment, subject to mandatory reassessment before release qualification. All original scanner findings must remain unsuppressed.” Applies only to CVE-2026-137992, CVE-2026-118370, CVE-2026-117610 and CVE-2026-116741 in Studio index sha256:628e86853d617e2c4fd9102047c46d43174a94baae2453a0a197ab878dd0e70d and Worker index sha256:719402aaa4b5e7d53dc18526f5a54ef3485e5559d1c0a39e452bc56b0a2b632b. This is acceptance of unresolved risk, not remediation or a non-applicability assertion. Existing controls and scope restrictions remain mandatory. New or rebuilt image identities require renewed assessment; this approval does not automatically transfer. No release or packaged-distribution approval.

Private evidence: tmp/security/fp053-trixie-2JSvI9NU/residual-cves-mB7CGC0y, including runtime-probe-corrected.sh, studio-runtime-corrected.txt, worker-runtime-corrected.txt, targeted-runtime.sh, studio-targeted.txt, worker-targeted.txt and deployment identity snapshots. Both targeted probes completed; production and candidate identities matched, production services healthy/running and repository clean. Host free space was 17 GiB after inventory; no cleanup or new image build performed. Slice 4b technical investigation and bounded maintainer disposition complete for the four recorded findings; refreshed advisory coverage, reassessment and final qualification remain open.

## Slice 5a — Selective capacity recovery

Maintainer verified on 2026-12-02 at f54579f. Host filesystem availability improved from 17 GiB (92% utilization) to 30 GiB (85%). Removed six explicitly scoped reproducible trial directories (1.59 GiB allocated): isolated pnpm trial node_modules and Studio .next, extracted Go 1.27.4 and 1.24.6 toolchains and their build caches. Trial worktree tracked changes and unignored files remained unchanged. Retained compiler archives were checksum-verified; original scanner reports, scanner binary, Go module cache, gosu binary/source and trial lockfile retained. Private security evidence measured 343 MiB after local cleanup.

Buildx 0.39.0 inventory: 68 cache records, 22 private reclaimable, 6.283 GB private. Initial combined filters returned no matches and initial JSON size parser failed on formatted units; corrected structured inventory reconciled to 5.851 GiB private. Exact-ID preview validated eleven private reclaimable records from an older FramePilot build chain. Selective prune removed all eleven, reporting 5.05 GB; no remaining selected records. Total cache decreased from 21.66 GB to 16.61 GB (57 records); private reclaimable cache decreased to 1.232 GB. Retained all nine image identities, all three volumes and original production container identities; no broad system or volume prune. Host availability initially unchanged immediately after Docker prune. Supported npm package and npx cache cleanup reduced host ~/.npm from approximately 7.95 GiB to 1.4 MiB; future offline package execution may require re-downloads. Final available 30 GiB reflects combined measured recovery, not an attribution of individual physical disk reclamation. Repository clean; formatting passed. No source, dependency or production configuration changes.

Private evidence: tmp/security/fp053-capacity-WybdZPOv. Earlier host swap was about 7 GiB used on a 16 GiB Mac; refresh memory and disk before builds. The original 35 GiB planning target was conservative, not a measured minimum. Revised conditional starting threshold: at least 30 GiB physical host availability, sequential local candidate builds with fresh capacity checks between targets, and stop before the second target if less than 20 GiB remains or resource pressure/errors make continuation unsafe. These are operational guardrails, not guarantees. Preserve production and rollback images, Trixie candidates, all volumes, models, data, backups, native workspace dependencies and remaining verification evidence. Avoid further cleanup without a demonstrated need. No final image build or attestation verification performed in this slice.

## Slice 5b — Attestation-enabled local candidates

Maintainer verified on 2026-12-02 at dfd8e77a1cdfb6e0deeb8d3a6946f963fb2b2b33. Sequential Linux ARM64 builds on desktop-linux with local image loading, maximum-detail provenance and attached SPDX SBOM; no registry push or production deployment. Studio completed in 179 seconds, Worker in 56 seconds. Both runtime users node; source revision labels and local index identity matched build metadata. Exact identities:

- Studio tag framepilot-studio:fp053-attested-dfd8e77, index sha256:9148e4d0e75d16b96aba415825b041b43a52566e913c927ed45436bd6702c22a, platform manifest sha256:13ddbcece2d98230bf2bfb1c2697c0f21d9c3a4f6904c9e84b95e31d053f87c6, config sha256:6e88f8b7928e55d3f6103f79cbb87a44171fee1c7725d7a65c773676fc3b877b, attestation manifest sha256:8805d8ea534b285ccf51f0a49b671f6a0792b6b942d6826525767bbaf2a27524. Inspect size 4665449798 bytes.
- Worker tag framepilot-worker:fp053-attested-dfd8e77, index sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a, platform manifest sha256:f19f14c6896965ad49ff1e4f4deb2ff38da1d96ecfaa6ea6e609f6366a4093e0, config sha256:41115341cff293c22567026805b1d2d08869bfd9fdc14d5be862ed29f20ad7b4, attestation manifest sha256:0650c71c78cbd8394a784f0dd8c7184b06252d3cfcf79e1b28f90f374fef9131. Inspect size 5241640667 bytes.

Both images independently retrieved through the local Docker Engine attestation API (server API 1.57, request API 1.55): exactly two statements each, SPDX-2.3 and SLSA provenance v1, with exact corresponding platform manifest SHA-256 subjects. Studio SBOM 1115 packages, 6141 files, 10213 relationships; Worker 1173 packages, 7824 files, 12466 relationships. These are generator inventory counts, not a guarantee of complete shipped-file or license coverage.

- Studio SPDX layer sha256:40a57bfc69bf3205c905370db62e9ece6f5c75623c489362d889fb1f445be1bf; provenance layer sha256:7955b15611d2a53ecffd87a3549183a98c0f7a234b84ab0bcb597843cf3be170.
- Worker SPDX layer sha256:84f15c856fdbdc6a9d7041348a90e46e66e047fe8150bff30944881368fd435f; provenance layer sha256:2cb5539153bdbaaafb9e5998fffc445e83400559ee7415c0ca519e59f1e370aa.

Both provenance predicates recorded matching container build materials: Node base sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6, Dockerfile frontend sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183, Syft generator sha256:a190379321cf51fba8c284a1834555b55e7bf58d577d574db23370461defc430 (scanner v1.13.0; explicitly digest-pinned for Worker after Studio resolution). Studio provenance builder identity empty; statements are unsigned, not independently authenticated build provenance or an asserted SLSA assurance level. Resolved dependencies do not prove complete source/package material coverage or reproducible builds.

Studio runtime install steps reran, including Debian media packages and Python dependencies; pip check/import and installer-removal checks passed during build. Worker reused compatible shared layers and installed Chromium 156.0.8078.114-1~deb13u1 from Debian security. Fresh exact-image scans, package and binary comparisons, advisory refresh and isolated acceptance still required; neither prior risk disposition automatically extends to the new identities.

Private evidence: tmp/security/fp053-attested-66JoRbeg, containing both build logs/metadata/image inspections, manifest trees, retrieved statements, extracted predicates, checksum files and identity snapshots. Studio evidence checksums verified before Worker build. Worker material/subject verification passed. A duplicate Studio invocation stopped at the 30 GiB starting gate without building (separate tmp/security/fp053-attested-u5JIqxui); original successful Studio evidence retained. Worker started with 23 GiB free, above the 20 GiB inter-target threshold; final host availability 22 GiB (89% utilized), swap 6900.75 MiB used of 8192 MiB. All original nine image identities, both new candidates, three volumes and production identities preserved; repository clean. No more builds needed for this attestation checkpoint. FP-055 distribution compliance remains separate.

## Slice 5c — Final scans, dependency reconciliation and Worker acceptance

Maintainer verified on 2026-12-02 at a22e371 against the exact attested indexes in Slice 5b and the unchanged PostgreSQL index in Slice 4a. Scout 1.28.0 (update 1.30.0 offered, not installed) completed 21 commands, all exit zero. Full unsuppressed reports retained; command success is not policy clearance. Studio 0 critical/4 high, Worker 0 critical/4 high, both zero scanner-reported fixable critical/high; database 4 critical/30 high, all 34 scanner-reported fixable in Go stdlib 1.24.6. Combined 42 critical/high image findings versus original 271 (84.5% fewer reported findings, not unique vulnerabilities or a measure of exploitability). Application high findings remain CVE-2026-137992, CVE-2026-118370, CVE-2026-117610 (Expat) and CVE-2026-116741 (Speex). Historical SARIF filenames resolved after two incorrect comparison paths; exact CVE ID sets match: Studio 130/130, Worker 154/154, DB 125/125, no added or removed IDs. Six final SARIF/SPDX checksums verified.

Both application images meet the supply-chain attestation policy (zero deviations), non-root, no fixable critical/high, no high-profile and approved-base policies. Overall 5/7, B 83% (previous 5/7, B 78%): copyleft and outdated-base policies fail. PostgreSQL 2/7, D 39%; root-configured entrypoint, copyleft, fixable critical/high, outdated base and missing SLSA v1 predicate remain recorded. Runtime postgres process was previously verified non-root, not a justification to erase the image-level policy result. Registry metadata on December 2 confirms the current Node tag index f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6 and ARM64 manifest 8eed66e1bfd5380cc86d78b52f84e048fcc82fc3a080dc0c9d5eb735b90640b3 exactly match the assessed base, including Scout's reported stale platform digest. Official postgres:16 index and ARM64 manifest also unchanged. Cause of freshness discrepancy not established; retain failures, no rebuild solely for policy score. DB upstream staging-base freshness not independently resolved by the postgres tag check.

Scout consumed attached SBOMs; indexed packages Studio 1273 to 1091, Worker 1357 to 1149; copyleft counts 949 to 622 and 1085 to 740 respectively. Unique SPDX name/version pairs 1274 to 1092 (1 added, 183 removed) and 1358 to 1150 (1 added, 209 removed); many differences are Debian source-package names. Not evidence of package or license removal. Four non-networked default-user read-only runtime probes passed: measured Debian/Python inventories and selected binary fingerprints identical old-to-attested, including Node, whisper-cli, FFmpeg/ffprobe, Expat/Speex and Worker Chromium. Targeted probes also identical: Remotion CLI/renderer/bundler 4.0.547, ws 8.23.0, Rspack core/binding 2.3.5, embedded tar 8.0.2, compiled http-proxy-middleware 4.2.2. Actual loaded ARM64 Rspack native binary SHA-256 95f67be76baeddb8c6b1993d3f2e315137dca29676d1d1ecca6842b5cc93224f across four images. Deployed gosu SHA-256 c216cb762520edb5ab0acb21cb9bc4bcc5f1544d365e8952a21514f04ea233ee matched. These are selected inventory comparisons, not complete filesystem equivalence or exhaustive scanner coverage.

Additional Expat advisory reconciliation (see [Debian Expat tracker](https://security-tracker.debian.org/tracker/source-package/expat) and [Speex tracker](https://security-tracker.debian.org/tracker/source-package/speex)): five additional IDs in both final Scout reports, medium CVE-2026-139881, CVE-2026-137951, CVE-2026-134703, CVE-2026-124317 (6.3 each), CVE-2026-128241 (4.1); five absent from both reports, CVE-2026-141596, CVE-2026-141595, CVE-2026-115506, CVE-2026-113351, CVE-2025-66382. Absence is not a clean finding. Expat reports version 2.9.0, libexpat1 2.9.0-1~deb13u1, one-byte XML_Char/XML_LChar, xmlwf not in PATH, no external entity handler on a newly created Python parser; selected direct XML API source grep empty. These narrow possible exposure, not proof of global non-applicability (indirect parsing remains possible). Track all ten conservatively for residual disposition; no renewed approval yet. Prior technical dispositions remain limited to their original exact artifacts. Refresh authoritative fix/applicability information before release; no finding suppression.

Real isolated acceptance: exact attested Worker index ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a, reuse of previously verified harness with only candidate identity/evidence path replacements, shell syntax and isolation safeguards verified. Test database framepilot_test, dedicated writable media directory, readonly model mounts, concurrency 1/1, original idle production app services stopped and restored with exit trap; no database replacement. Studio built and launched inside disposable Worker, not exact attested Studio. Three existing Turbopack filesystem tracing warnings retained.

- Project 3e1ef2b4-6589-4cba-a32e-db31c3fb6080; revision 23d5603e-da31-41b0-98df-ab837dd4177e; generation job 52c56a4b-8658-4c0d-9996-3fe976a67bf0; media job c41fcf2c-509e-4ad7-8819-b6ba0a595972; render job 51e60334-aea6-498a-ac74-5c5448dcf6bd.
- Manifest b4f38ed8-c3d8-4b69-87d1-59bb467e0c80, SHA-256 450b9776a26aaef76c353bc95611f66cf4aab98db03a01709f19e209794be81b; export 3e453dfe-f2b1-490b-b608-2cb71905ba61; MP4 1527001 bytes, SHA-256 6b9f27e9542f1abd4e9c19d081293980cba3662e2afbc28d6a715c153e19506e.
- Fresh qwen3:4b generation: initial SCHEMA_INVALID after two stage attempts, HANDLER_FAILED requeue, job attempt two completed. Three scenes, three speech/caption cache misses; media and render attempt one completed. Queued cancellation, invalid requests, stale edit rejection, immutable approval, Worker/Studio restart, three assets, eight export files and HTTP range verification passed; acceptance exit 0.
- H.264 1920x1080 30 fps 808 frames, 26.933333 s; AAC stereo 48000 Hz, 26.944 s. Workflow 185935 ms; job submission to completion generation 96494 ms, media 17396 ms, render 69018 ms; render elapsed 67851 ms. 183 samples, zero failed samples, peak tree RSS 2890346496 bytes; cgroup peak 2911756288 bytes of 6442450944 limit, no max/oom/oom_kill events. Different output duration and generation retry prevent controlled performance comparison. Model release not-loaded.
- Independent host FFmpeg 9.1: all eight recorded artifact sizes and SHA-256 hashes matched; ffprobe confirmed formats/frames/durations, 10.667 ms duration difference, full video/audio decode succeeded. Volume detection 2586624 samples, mean -26.0 dBFS, sample peak -6.2 dBFS, not integrated LUFS or true peak. Maintainer explicitly confirmed: "All six manual audiovisual acceptance checks passed for the attested Worker export 3e453dfe-f2b1-490b-b608-2cb71905ba61."
- Production five-table row fingerprints and regular media hashes matched before/after; original production container/image identities retained. Recorded comparisons rechecked; original Studio health ready 10/10, DB/Studio healthy, Worker running. Bookworm FFmpeg 5.1.9 confirms not migrated. Host 20 GiB available, swap 7136.38 MiB used of 8192 MiB after acceptance. Container storage health 5005.2 GiB free conflicts with physical host capacity; FP-054 remains required.

Private evidence under tmp/security/fp053-attested-66JoRbeg: final-scans-aBTEB5TA, reconciliation-myyaD87s, advisory-reconciliation-NL1jPMm0, acceptance-VFc7mm5N. Repository clean in supplied verification. Exact attested Worker functionally qualified for tested trusted-local workflow; exact attested Studio runtime readback/security regression, renewed consolidated risk approval, controlled migration with rollback, deployed persistence/readback and final release gates remain outstanding. No production migration or public distribution authorization.

### Exact attested Studio runtime regression

Maintainer verified on 2026-12-02 at c7bff51; local synchronization, formatting and diff checks passed. Initial Bash runner stopped at the database sentinel gate without launching Studio; subsequent read-only diagnostic proved test project/export counts 1/1 in framepilot_test and 0/0 in framepilot, matching isolated MP4 SHA-256. Suspected stdin consumption by Docker subprocesses, not proven. Corrected Python runner explicitly closed subprocess stdin and completed. Original incomplete attempt retained at tmp/security/fp053-attested-66JoRbeg/studio-regression-ptyKWpBo.

Exact Studio index sha256:9148e4d0e75d16b96aba415825b041b43a52566e913c927ed45436bd6702c22a; default image startup, prebuilt application, no host port publication, no Worker started, no rebuild. Effective Compose configuration verified test database, dedicated acceptance media directory, three readonly model mounts, no build and pull policy never. Test project/export sentinel confirmed. Health ready with all ten checks passing before and after restart. Page routes /, /projects and project detail returned HTTP 200; API pagination and project readback passed. Export 3e453dfe-f2b1-490b-b608-2cb71905ba61 metadata and frozen manifest hash matched; all eight export files independently checked via HTTP for recorded lengths and SHA-256 both before and after restart (16 successful downloads). Range 206 with correct first 64 bytes and Content-Range, unsatisfiable range 416, invalid pagination 400, unknown export filename 404, foreign Origin/Host and cross-site 403, production export c81c0db9-cf96-4531-b74e-605134301504 inaccessible (404) from test Studio. API no-store and nosniff assertions passed. Pre/post-restart readback output identical; all eight isolated disk artifacts unchanged. Disposable container removed; production identities unchanged, original health ready, database/Studio healthy, Worker running, host 20 GiB available, clean repository.

Private evidence: tmp/security/fp053-attested-66JoRbeg/studio-regression-corrected-3bsv_kw7. This qualifies the exact packaged Studio runtime for tested readback and security regression, not a new complete browser/UI acceptance run or a fresh production database/media fingerprint comparison. Exact attested Worker and Studio functional checks complete. Consolidated bounded maintainer disposition for the final image identities and ten additional Expat advisories is still pending; no risk approval inferred from functional success. Retain all raw findings and failed policies, including base freshness discrepancy and licensing/distribution obligations. Controlled deployment with rollback and deployed regression remain gated on explicit approval; no release or public distribution clearance.

### Consolidated maintainer-approved bounded disposition

Explicit maintainer approval received on 2026-12-02 after review of the final scan, dependency reconciliation and exact application runtime qualification evidence (assessment commit 719d0ee). Exact approval:

> I approve the consolidated bounded FP-053 security risk disposition for the exact assessed attested Studio and Worker images and existing PostgreSQL image, including the 34 gosu findings, four previously assessed Expat/Speex CVEs per application image and ten additional Expat advisories. Approval is restricted to trusted single-user Linux ARM64 local deployment. All original scanner findings and failed policies must remain unsuppressed. Reassessment is mandatory upon relevant changes and before release qualification. This does not authorize public hosting, untrusted workloads, packaged distribution or final release.

Scope: Studio index sha256:9148e4d0e75d16b96aba415825b041b43a52566e913c927ed45436bd6702c22a; Worker index sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a; PostgreSQL index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a and gosu SHA-256 c216cb762520edb5ab0acb21cb9bc4bcc5f1544d365e8952a21514f04ea233ee. Reaffirm the scoped gosu assessment for 34 critical/high findings; accept the unresolved four assessed application high CVEs (eight image findings) and ten additional Expat advisories listed in Slice 5c, including five absent from Scout. Retain all raw reports, lower-severity findings, failed policies and uncertainty; no blanket non-applicability claim, VEX suppression or remediation claim. Existing local-only binding, trusted operators/files/models/configuration, non-root application containers, restricted media input and official database privilege transition remain required. Retain unsigned provenance and base freshness discrepancy as limitations, not policy clearance. Prefer supported upstream fixes; reassess on relevant changes and before release qualification. This approval does not transfer to rebuilt or different images, public hosting, untrusted workloads, other architectures, packaged distribution or final release. FP-054 and FP-055 remain mandatory. Approval gate complete; deployment preflight, verified backup/rollback, exact-image controlled migration, deployed persistence/security/historical export regression and final FP-053 closure remain outstanding.

### Slice 5d — Migration preflight and durable build defaults

Maintainer verified on 2026-12-02 at e4aa110: synchronized clean tree and formatting passed. All three approved image indexes and six attestation checksums matched; original Studio/Worker retained under rollback tags framepilot-studio:fp053-rollback-1a26013 and framepilot-worker:fp053-rollback-8e0bca9 (exact original indexes in baseline). All three production mount checks passed; existing framepilot_postgres_data retained. Historical export c81c0db9-cf96-4531-b74e-605134301504 HTTP bytes matched registered fingerprints and local MP4/SRT/VTT (2002581/965/943 bytes). No active jobs or other database client connections with application services paused. Fresh custom-format database dump (179 KiB displayed) and media tar (225 MiB displayed), both mode 0600, checksums passed twice. Media archive verified against 807 regular file fingerprints; source inventory unchanged. Disposable network-isolated PostgreSQL restore with no production volume passed; exact five-table counts and fingerprints matched (58 assets, 15 exports, 83 jobs, 10 projects, 26 revisions). This is not a full application-level media extraction/disaster recovery test. Original application services restored, ready health checked, original three container/image identities retained. Private backup/evidence backups/fp053-migration-lZoS15ac; no private data committed. Host 17 GiB free, 92% utilization; avoid new builds or broad cleanup.

Default Dockerfile base moved to the exact reviewed Node 22 Trixie slim index; Compose build settings request SBOM and mode=max provenance for both application targets. No runtime application code, dependency lock, database configuration or storage changes. This is future build configuration, not a rebuild of the already assessed dfd8e77 images. New build identities require reassessment; attestation retention must be independently verified. Local Compose configuration validation and controlled deployment of the exact approved images remain pending. Preserve original rollback tags and verify fresh production fingerprints against the backup before migration. No database recreation, migrations, data reset, or automatic backup restoration.

### Slice 5e — Controlled production migration and scoped FP-053 closure

Maintainer verified on 2026-12-02 at 4460fe5: fast-forward to main, clean working tree, formatting, diff and Compose config validation passed. Dockerfile default reviewed Trixie index and both Compose SBOM/provenance build options confirmed. No new build, pull or schema migration. Fresh backup checksums and all approved/rollback identities matched. Idle original application services paused and current database and media inventory matched the backup before cutover. Qualified local images tagged as the default Compose service aliases; Studio and Worker recreated sequentially with no dependencies, no build and pull never.

Actual deployed identities:

- Studio container cae23ff3240e3ccfe2b50e74f49d5a3085c4a73f587475c34fd50ee30bc60af9, index sha256:9148e4d0e75d16b96aba415825b041b43a52566e913c927ed45436bd6702c22a.
- Worker container 8ac73d795e32fbb2eb8c6f9a9b9a11af1ab6572f45361f59a98b4dd3ed0ae888, index sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a.
- Original PostgreSQL container 20b03fc9fc392a3000166318bba3e975cc5bea18e07e9b77947b54b06271dc69, index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a, original named volume preserved.

Studio ready 10/10 (FFmpeg 7.1.5), Worker readiness observed; DB and Studio healthy. Runtime non-root app users, unchanged mounts and model read-only permissions, database URL scope, disabled remote Ollama/test DB opt-ins, concurrency 1/1, memory limits 2/6 GiB and Worker 1 GiB shared memory, loopback ports 3000/5433 (Worker no published ports), json-file 10m/3 rotation configuration verified. Deployed root/projects pages and project listing returned 200, invalid pagination 400, foreign Origin/Host and cross-site 403, isolated acceptance export 404; no-store/nosniff assertions passed for tested API responses. Historical export c81c0db9-cf96-4531-b74e-605134301504 MP4/SRT/VTT (2002581/965/943 bytes) matched previous hashes, registered metadata and on-disk bytes after each app recreation; 206 first 64 bytes and unsatisfiable range 416 passed. Five-table database fingerprints and all 807 regular media fingerprints matched before cutover, after Studio and after Worker. Both original rollback tags retained. Host free 19 GiB (91% utilization); repository clean. Private evidence: tmp/security/fp053-attested-66JoRbeg/production-migration-gcdzw71s.

FP-053 acceptance complete for the exact deployed trusted-local Linux ARM64 scope, based on previously verified workspace tests, exact-image scans and dependency/runtime comparisons, real isolated Worker generation/render/independent and manual audiovisual checks, exact Studio restart regression, explicit bounded maintainer disposition, coordinated backup and isolated database restore, and this deployed migration. Reported critical/high image findings 271 to 42 (84.5% fewer), not a security-risk score or vulnerability-free claim. All raw reports and failed policies remain intact. No additional real render was run against the production database during migration. No full media restore/disaster recovery test, exhaustive file inventory, complete transitive pinning, signed provenance, public redistribution permission or fresh-build equivalence demonstrated. Reassess upon relevant changes and before FP-035 release qualification; FP-054 and FP-055 are mandatory. No public hosting, untrusted workloads, packaged distribution or final release authorization.

## Ongoing reassessment requirements

1. Reconcile package/version-specific findings with Debian security tracker, official image sources, upstream advisories and fix availability. Distinguish Debian backports, package presence, actual runtime reachability, and unknown applicability; do not infer non-exploitability solely from local binding or restricted media inputs.
2. Compare candidate maintained runtimes, including official PostgreSQL updates and compatible application base options. No privileged entrypoint replacement or unsupported repositories. Prefer the smallest evidence-supported change; pin reviewed candidate identities for repeatability. Coordinate transitive locks and attestations with release packaging.
3. For any runtime change, run workspace checks, isolated real speech/alignment/render/export acceptance and existing published artifact readback before replacing production services. Retain backups and rollback paths; database upgrades require their own migration and restore plan.
4. Record unresolved CVEs individually or in justified package/advisory groups with dates, severity, applicability, fix status, mitigations and explicit maintainer disposition. Do not suppress raw results. FP-053 closure requires this evidence and actual verified remediation or approved bounded risk disposition; FP-055 licensing and FP-035 release qualification remain separate gates.

## FP-054 — Derived Studio reassessment (2026-12-02)

Candidate index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493, source 366daa4f8fde10f8ecc5a34b9a0a570990d9168a, platform manifest sha256:29ac0d4b67fa36a3815b759efd7d4beaf75162b5fedd6b565459c8e6c4a2887a. Exact FP-053 Studio parent index sha256:9148e4d0e75d16b96aba415825b041b43a52566e913c927ed45436bd6702c22a, all 16 parent layers retained plus three new layers. Twelve changed tracked files applied from Git; network-disabled Next.js compilation, no dependency installation. Attached SPDX 2.3/SLSA v1 subjects verified, parent material verified, unsigned provenance. Read-only runtime Debian/Python inventories and selected Node/FFmpeg/whisper/Expat/Speex/lockfile fingerprints match, twelve source fingerprints verified. Scout 1.28.0: both parent and candidate 1091 indexed packages, 0 critical/4 high/14 medium/111 low/1 unspecified, zero reported fixable critical/high. Same libexpat1 2.9.0-1~deb13u1 (CVE-2026-137992, CVE-2026-118370, CVE-2026-117610) and libspeex1 1.2.1-3 (CVE-2026-116741); reported affected ranges and fix status unchanged. All 130 CVE IDs and selected SARIF fields (ruleId, level, message, properties) match after excluding Dockerfile source locations; original reports retained. Twenty evidence checksums verified. Candidate policy 6/7 A 94% vs parent 5/7 B 83%; immediate base is now the approved local Studio parent and outdated-base policy passes, not proof of underlying Node base freshness or additional remediation. Copyleft failure still reports 622 entries; FP-055 remains mandatory. Prior underlying base discrepancy and ten additional Expat advisories remain tracked, including five absent from Scout; no independent new tracker refresh performed in this delta comparison. No blanket non-applicability or scanner suppression. Isolated exact Studio runtime resource diagnostics, actual Docker health, test export integrity and local API boundary checks passed; see [container deployment](container-deployment.md). Worker and PostgreSQL exact identities unchanged. No fresh rendering workload or canonical full-build equivalence demonstrated. Private evidence under tmp/security/fp054-incremental-mnupt9jd/qualification-z_xv43jv and live-diagnostics-jesqj_pe. Explicit renewed maintainer disposition for this exact Studio index pending; prior approval does not automatically transfer. Preserve all findings and failed policies, restrict to trusted single-user Linux ARM64, reassess upon relevant changes and before release. No public hosting, untrusted workloads, distribution or release authorization.

### Renewed maintainer-approved bounded Studio disposition

Explicit approval received on 2026-12-02 following exact candidate qualification record 650f6d1:

> I approve the renewed bounded FP-053 security risk disposition for the exact FP-054 Studio candidate sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493, including the four assessed Expat/Speex CVEs and ten additional Expat advisories. All original scanner findings, failed policies and underlying base-freshness limitations must remain documented and unsuppressed. Approval is restricted to trusted single-user Linux ARM64 local operation, with mandatory reassessment upon relevant changes and before release qualification. Existing Worker and PostgreSQL approvals remain unchanged. This does not authorize public hosting, untrusted workloads, packaged distribution or final release.

The approval applies only to the exact candidate index above; it does not transfer to a canonical rebuild or other image identities. The prior assessments of the unchanged Worker index sha256:ad97645360c810c66b931d7f5c98936e160c4cccd53db4a5f43e1ea17240b36a and PostgreSQL index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a remain in force within their original restrictions. This is bounded residual risk acceptance, not proof of remediation, exhaustive advisory freshness or signed provenance. All raw reports and historical policy failures remain retained. Deployment still requires current data-integrity checks, verified backup and rollback path, Studio-only replacement and deployed regression. The qualified FP-053 Studio parent remains available for rollback. FP-055 and FP-035 remain mandatory.

### FP-054 approved candidate deployed

On 2026-12-02 at ec4af2f, maintainer verified Studio-only cutover to the approved index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493. Worker/PostgreSQL identities and storage preserved, existing verified backup matched current five-table and 807 regular media fingerprints, historical export readback and security boundary regression passed. Health HTTP 200 intentionally degraded solely for unverified physical host storage, Docker healthy. Immediate FP-053 Studio parent and original rollback tags preserved. See [container deployment](container-deployment.md) for exact evidence. No new vulnerability remediation or approval beyond the bounded disposition recorded above; all previous findings, failed policies and base-freshness limitations remain documented. FP-054 closed; full-build security and distribution/release qualification outstanding.

## FP-051/FP-052 — Consolidated derived Studio reassessment (2026-12-03)

Accepted source fc8689884fcca72a3d79a100e07585538a298925; exact candidate index sha256:c15625ac39f996af53a9fd3860c1667b4710bcf378c60eb84fff55c2afa361bd, tag framepilot-studio:fp051-fp052-incremental-fc86898. Immediate approved parent sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493, tag framepilot-studio:fp054-incremental-366daa4. The recorded incremental maintenance qualification compares the exact derived Studio with its approved FP-054 parent. The existing Worker and PostgreSQL indexes remain unchanged.

Recorded exact-image comparison: 130 vulnerability records, 0 critical, 4 high, 14 medium, 111 low and 1 unspecified. Zero reported fixable critical/high findings. No new or changed vulnerability records in the recorded comparison. These are retained scanner observations, not a fresh advisory lookup at documentation closure.

The four reported high findings remain:

- libexpat1: CVE-2026-137992.
- libexpat1: CVE-2026-118370.
- libexpat1: CVE-2026-117610.
- libspeex1: CVE-2026-116741.

Retain the previously tracked ten additional Expat advisories, including those absent from Scout, and the original applicability/fix-status limitations. No vulnerability suppression or blanket non-applicability decision. Recorded Scout policy result 6/7, A (94%); copyleft policy failure with 622 reported entries, underlying base-image freshness limitations, unsigned attestations and incomplete transitive locking remain unresolved. Immediate-parent policy results are not evidence of underlying base remediation or public distribution clearance.

Private exact-image comparison evidence: `tmp/security/fp051-fp052-incremental-4Gk5kAym/security-comparison-0ze80u5m`; 24/24 checksums verified. The unchanged historical reports remain the basis of the recorded bounded disposition. No new online scan or independent advisory freshness review was conducted during this documentation closure.

### Renewed exact-image maintainer disposition

Explicitly approved 2026-12-03:

> I approve the exact FP-051/FP-052 Studio candidate sha256:c15625ac39f996af53a9fd3860c1667b4710bcf378c60eb84fff55c2afa361bd for trusted private single-user local operation. I accept the documented residual security risks and authorize controlled Studio-only deployment, preserving PostgreSQL, Worker, production data and rollback images.

Approval is restricted to this exact derived image on the trusted private single-user local Linux ARM64 deployment. Retain all original findings, failed policies, underlying base limitations and prior Worker/PostgreSQL dispositions. Reassessment remains mandatory on material dependency, deployment or operating-scope changes and before release. No authorization for public hosting, untrusted workloads, packaged distribution or final release. FP-055 remains mandatory before public packaged distribution.

### Verified controlled deployment

The exact approved candidate was activated without rebuilding or pulling during the cutover. Isolated API/export qualification passed 406/406; feature-browser qualification passed 36/36 with four compiled-image Chromium tests; controlled production deployment passed 198/198. All 120 historical HTTP artifact bytes and 120 range/If-Range assertions passed before and after deployment. Original Worker container/image and PostgreSQL container/image/volume preserved. Five-table database, 807 regular media and three model fingerprints remained unchanged. Expected container-scoped storage warning retained; nine other diagnostics OK, Studio and PostgreSQL Docker healthy, Worker ready.

Fresh private backup `backups/fp051-fp052-predeploy-i7c41tqw` verified by checksum, database archive inventory and archived media fingerprints. Earlier restore-tested backup retained. No fresh restore of the new dump or full disaster-recovery exercise claimed.

Exact immediate rollback remains framepilot-studio:fp054-incremental-366daa4, index sha256:53c8aa321794536d0904d62edfdd9ea69b2790e568b74409a65e2254f9984493. All existing rollback tags retained. Private deployment evidence `tmp/security/fp051-fp052-incremental-4Gk5kAym/production-deployment-rjk1br6m`, 53/53 checksums verified. See [container deployment](container-deployment.md).

FP-051/FP-052 consolidated deployment qualification is complete within the approved bounded private local scope. No additional vulnerability remediation, canonical full-image equivalence, signed provenance, exhaustive advisory freshness or distribution clearance is claimed.

## FP-036 — Derived application candidate reassessment (2026-12-04)

Source 637d5b4, Studio index sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b and Worker index sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d. Both derived from the exact approved deployed local parents; no dependency installation, selected Debian/Python/binary/lockfile inventory unchanged. Evidence tmp/fp036/docker-candidates-8b617kbu. This does not transfer parent risk approval or establish current advisory equivalence. FP-036 Slice 4k2 collects exact local attestation statements and four fresh comparable unsuppressed Scout reports; compare all selected SARIF records and preserve policy results, not just critical/high counts. Existing four assessed Expat/Speex high findings per application image, ten additional Expat advisories, PostgreSQL findings, copyleft, underlying base freshness, unsigned provenance, incomplete transitive locks and native installation limitations remain tracked pending review. Any changes require separate disposition. No production authorization; FP-055 remains deferred.

### FP-036 Slice 4k2 local evidence

All 24 exact-image Scout commands succeeded, 130 selected Studio records and 154 Worker records unchanged as multisets. SPDX/SLSA v1 exact ARM64 subjects and parent dependency materials verified; 1115/1173 SPDX packages, unsigned statements. Private evidence tmp/fp036/docker-security-amhv1i2d. The submitted terminal buffer starts within the last copyleft report, so retain and review compact severity, fixability and policy summaries from the complete local evidence before renewed explicit disposition. No scanner suppression, new remediation or approval inferred. Production fingerprints unchanged. Live candidate runtime verification pending.

### FP-036 compact report review and compiled acceptance

The complete compact reports were supplied during 4k3. All 44 security evidence manifest entries verified locally. Scout Studio parent and candidate: 1091 indexed packages, 0 critical/4 high/14 medium/111 low/1 unspecified; Worker parent and candidate: 1149 indexed packages, 0 critical/4 high/25 medium/124 low/1 unspecified. Zero scanner-reported fixable critical/high in all four reports. Both candidates fail copyleft policy (622 Studio and 740 Worker reported entries) and meet 6/7 policies, A 94%. Worker parent 5/7 B 83% additionally fails outdated-base policy; derived Worker immediate-parent policy improvement is not underlying Node base remediation. All prior limitations and original reports retained, including ten additional Expat advisories, four assessed application high CVEs, PostgreSQL findings, underlying base freshness discrepancy, unsigned provenance, incomplete transitive locks and native dependency scope. No independent new upstream advisory refresh or claim of zero risk. Actual compiled candidate browser/Worker qualification passed 4k3; no production authorization. Renewed explicit maintainer disposition for both exact indexes is pending. Restrict any future approval to trusted private single-user local Linux ARM64 operation, with mandatory reassessment on relevant changes and before release. FP-055 remains blocked for public packaged distribution.

### FP-036 explicit maintainer disposition — 2026-12-04

The maintainer explicitly approved Studio sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b and Worker sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d for trusted private single-user local operation, accepted the documented residual security risks, and authorized coordinated migration 12 and controlled deployment conditional on verified backups, isolated restore and migration rehearsal, preservation of production data and rollback images, and successful post-deployment regression. Public distribution remains unauthorized. Native illustration generation remains explicitly controlled and illustration editing remains disabled during deployment qualification. This is a bounded risk disposition, not remediation or an assertion that all policies pass. Approval does not extend to different image identities, remote/untrusted use or public packaged distribution. Relevant changes require renewed assessment. FP-055 remains blocked.

### FP-036 deployed exact-image disposition completed

At 0a25dc3 the previously approved exact Studio sha256:e9b37974b978dd1392a94ca92d23c660468c78aca3bdc22eb28188d65850459b and Worker sha256:966bdf8f571c52fd344a7015ea3b0d21dcfe8d84a219f12839eba68258e26f8d passed controlled production cutover and post-deployment checks. PostgreSQL unchanged. Rehearsal, verified backup and 14 deployment checksums retained; tmp/fp036/production-cutover-zq8t9_5r. No further vulnerability scan, dependency change or remediation claim. Four reported high findings per application image, additional Expat advisories, PostgreSQL residual findings, copyleft policy failures, unsigned provenance, underlying base freshness and incomplete lock coverage remain within documented bounded risk acceptance only. Illustration editing remains disabled and public distribution unauthorized. See deployment record and security review. FP-036 implementation accepted within this scope; FP-055 remains blocked.

### FP-037 Slice 8B1 accepted; Slice 8B2 security evidence

At dd9a407, both derived Linux ARM64 builds passed; 43 exact source overlays each, parent layer prefixes, selected runtime inventories and exact runtime source 0187ac6 verified. Studio build ID TjEqxblfbgLIYzmjNGo1c. 106/106 candidate, 41/41 integration and 14/14 cutover evidence checksums passed locally. Studio candidate index sha256:13aa11aea2cfc2ed2805fda7864d85eb8929dcca0d52943a590e1fe386f4a864; Worker candidate index sha256:ec68cc20c6ed415ebdd9c790172a276b6312dc29403be0dc8d42e9b3ddca2e69; tags framepilot-studio:fp037-candidate-0187ac678d34 and framepilot-worker:fp037-candidate-0187ac678d34. Evidence tmp/fp037/docker-candidates-c0qxu90f. Production identities and fingerprints unchanged on migration 12, no inference/deployment; final host indicator 35%, swap 2126.25 MiB, disk 45 GiB. Transcript evidence only; local image bytes not independently inspected here.

Slice 8B2 collects exact candidate SPDX/SLSA statements (ARM64 subject and parent material binding), fresh local Scout quickview, complete CVEs, fixable critical/high, structured SARIF, SPDX and policy results for both candidates and both deployed parents. Compare selected SARIF record multisets, preserving any added/changed or removed records rather than silently accepting them. No policy-pass assumption from scanner exit codes, signature verification, risk acceptance, full canonical build equivalence, inference or production changes. Separate risk review and actual compiled runtime integration remain required. Local collection pending.

### FP-037 Slice 8B2a storage recovery and 8B2b APT assessment

Retained Scout evidence at tmp/fp037/docker-security-tyxyzywq: all 24 operations executed, exact attestation bindings verified; final disk gate failed at 16.6 GiB. Selected Studio records unchanged (132); Worker 307 to 319, 13 added/changed and one removed/changed; same installed OpenSSL version and unchanged selected inventories, scanner coverage discrepancy not independently explained. Both Worker reports list one critical and seven high fixable findings (Chromium and OpenSSL). Reported floors: Chromium 156.0.8078.129-1~deb13u1 and OpenSSL 3.5.10-1~deb13u1. Neither prior approval nor scan execution qualifies the new candidates. On 2026-12-04 the maintainer explicitly confirmed deletion of the unused Docker Scout temporary directory, recovering 27.73 GiB to 44.35 GiB. Retained checksums, candidate identities and production fingerprints verified locally; original production containers running. Final memory availability indicator 42%, swap 5079.06 MiB. Transcript evidence only. No images or backups deleted.

8B2b assesses the installed binary packages built from the OpenSSL/Chromium source packages inside disposable exact candidate containers. Fresh APT indexes and exact candidate-version simulations, no actual install, no downgrades/removals, record all additional dependency changes for review. Network access required for APT repositories; no host mounts, exposed ports, production credentials or production changes. Require at least 35 GiB host disk and existing memory gate. Current package availability, origin and dependency plan remain unverified until execution; no patched image or security acceptance yet. A separate exact-image build and scanner rerun with bounded temporary storage remain required.

### FP-037 Slice 8B2b accepted; 8B2c exact package patch build

At 94e613a, both APT simulations passed with only 3 Studio and 5 Worker package changes; no install, removal, new dependency or downgrade. OpenSSL, libssl3t64 and openssl-provider-legacy 3.5.9-1~deb13u1 to 3.5.10-1~deb13u1 in both images; chromium and chromium-common 156.0.8078.114-1~deb13u1 to 156.0.8078.129-1~deb13u1 in Worker only. 10/10 evidence checksums, disposable containers removed, production unchanged, disk 44.33 GiB and swap 4975.06 MiB. Evidence tmp/fp037/apt-assessment-i92kd569. Local transcript, not independently downloaded archive bytes.

8B2c derives separate security-patched images from the exact FP-037 candidates using fresh authenticated APT metadata, repeats the approved exact simulation before installation, records downloaded Debian archive hashes, and checks the full installed package version delta. Restore non-root runtime and preserve selected runtime inventory except the approved package changes and possible Chromium wrapper hash, all 43 source overlays, existing compiled Studio build ID and parent layer lineage. New private tags, unsigned provenance and SBOM requested, no broad upgrade, production retagging or deployment. Network access required for APT/build tooling; exact package availability can change. New security evidence and compiled runtime qualification required. Local build pending.

### FP-037 Slice 8B2c accepted; 8B2d patched image security review

At 88fa70b both exact security overlays passed: 3 Studio / 5 Worker package upgrades, identical shared OpenSSL archive hashes, 43 source hashes preserved, selected runtime inventories matched approved deltas, non-root runtime and Studio build ID preserved. Executables report OpenSSL 3.5.10 and Chromium 156.0.8078.129. 20/20 evidence checksums, disk 42.96 GiB, final memory indicator 36%, swap 4639.50 MiB, production unchanged. Studio index sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88; Worker index sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da. Evidence tmp/fp037/security-patch-5nxqeqk0. Local transcript evidence only; no independent image byte inspection.

8B2d collects fresh six-operation Scout evidence for each patched image, verifies attached SPDX/SLSA subjects and immediate parent material, compares with earlier retained unpatched SARIF (not contemporaneous), checks eight previously reported fixable CVEs and any remaining fixable critical/high results using filtered SARIF, quickview and policy findings. Private per-image TMPDIR with resource checks before each scanner command and ownership/open-file checked cleanup only of directories created by this run; stop if Scout writes to shared scratch or cleanup cannot be verified. No broad cache cleanup. Scanner collection success is separate from target-fix confirmation and risk disposition. Unsigned attestations, residual vulnerabilities, policy and distribution review, compiled runtime qualification and deployment approval remain separate. Local scan pending.

### FP-037 Slice 8B2d scan completed; retained evidence recovery

At ff7373e both patched exact-image scans completed, all eight targeted CVEs absent, zero reported fixable critical/high findings in both. Studio 0 critical/6 high/14 medium/112 low/1 unspecified (133 records); Worker 0 critical/6 high/25 medium/125 low/147 unspecified (303 records). Historical deltas 3 added/changed, 2 removed/changed Studio; 150/166 Worker, not contemporaneous and not counts of new CVEs. Unsigned SPDX/SLSA subject and parent bindings passed. Private scratch removed for both. Final resource check failed solely on swap 6245.19 MiB versus 6144 limit; disk 40.07 GiB, memory indicator 41%. Original outcome remains failed. Retained evidence tmp/fp037/patched-security-__f6slhn. Transcript evidence only. No deployment or risk acceptance.

Resume by checking retained manifest and all scanner results, re-deriving SARIF deltas and fixable findings, verifying exact local attestation content, extracting residual high/error records and policy summary, and repeating unchanged host resource and production identity gates. Write separate evidence; do not overwrite original failed outcome or rescan. Local recovery pending; residual risk disposition remains separate from remediation evidence and compiled runtime qualification.

### FP-037 Slice 8B2d accepted; Slice 8B3 compiled mixed runtime

At 5bcd97b after host restart, retained patched security verification passed with 9/9 new and 32/32 retained checksums, 47.94 GiB disk, 49% memory indicator, 0 MiB swap, production fingerprints unchanged and no rescanning. Evidence tmp/fp037/patched-security-resume-cuqbivw1. Exact patched Studio sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88 and Worker sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da. No targeted or fixable critical/high CVEs reported; six residual high findings in each image (CVE-2026-116741 in libspeex1 and CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595, CVE-2026-141596 in libexpat1, reported not fixed). Copyleft policy flags 622 Studio and 740 Worker packages; unsigned attestations; retained scan comparison historical; unchanged PostgreSQL residual risk not rescanned. No risk approval or deployment. Local transcript only.

Slice 8B3 uses the exact patched images, fresh private PostgreSQL migration 12 and a dedicated bind directory, existing verified illustration, and twelve two-second scenes containing all eight registry types, four new character actions and presentation board. Synthetic non-silent PCM tones and fixture captions exercise the real media/export pipeline without inference; no speech-quality or factual-narration claim. Separate landscape and portrait runs; actual compiled Studio browser discovery, push-in, same-image pan-left, removal and reattachment, endpoint seeking and screenshots, five frozen snapshots checked against persisted rows, real Worker reservation deferral and single-attempt export, eight verified files and downloads, full H.264/AAC decode, 720 frames and sampled scene stills. Source-only fixture seeding and host browser harness are not deployed application code. Historical export/static parity and risk approval remain separate gates. Local runtime tests pending.

### FP-037 explicit maintainer disposition and compiled runtime acceptance — 2026-12-04

Both isolated compiled runtime qualifications passed at a85d075, using the same exact patched images. Landscape evidence `tmp/fp037/compiled-landscape-x03ezeho`; portrait evidence `tmp/fp037/compiled-portrait-gzcm7mso`. Twelve scenes, 720 frames, 24 seconds, 30 FPS, H.264/AAC, five immutable snapshots and eight verified export files per orientation; single successful render attempt, empty final queue/reservations, no cleanup errors, production unchanged. Synthetic audio and retained illustration fixture; transcript evidence only, not independent review of MP4 bytes or editorial quality.

The maintainer explicitly approved Studio sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88 and Worker sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da:

> I approve the exact FP-037 security-patched Studio and Worker candidate images for trusted private single-user local Linux ARM64 operation.
>
> I accept the documented residual security risks and authorize controlled deployment, conditional on verified backups, preservation of production data, historical export integrity, rollback readiness and successful post-deployment regression.
>
> All original scanner findings, failed policies and security limitations must remain documented. Public hosting, untrusted workloads, packaged distribution and final release remain unauthorized.

No approval transfer to other image identities. Existing findings and failed policies remain intact; no new advisory refresh or vulnerability-free claim. Static illustration pixel parity, fresh backup/restore, historical readback and production regression remain mandatory before closure. FP-055 remains mandatory before public packaged distribution.

### FP-037 deployed exact-image disposition complete

At 06c9988, maintainer transcript confirms successful controlled deployment of approved Studio sha256:c5f6ed3fa80f0e1f6ca6ae22a44a7086de8f98468e2e38763f1aac8142164c88 and Worker sha256:cfc1a67ff2db33a147c8527496ee29809c7773265a4de97036ad039facb142da. All predeployment gates passed; exact deployed runtime, original PostgreSQL/volume, unchanged migration 12, 18 public tables, one sequence, 807 media files and 120 historical artifact/range checks verified. Backup and static parity evidence retained, 15/15 cutover evidence checksums verified. See [container deployment](container-deployment.md). No new scanner run, advisory refresh, dependency modification or additional remediation in this closure. The retained patched scans reported no critical/fixable critical-high and six residual high per image; additional advisories, failed copyleft policies, unsigned provenance, underlying base freshness, incomplete lock coverage and PostgreSQL findings remain unresolved and unsuppressed within the explicit bounded approval only. Reassess upon material changes and before release. Public hosting, untrusted workloads, packaged distribution and final release remain unauthorized; FP-055 remains mandatory.

### FP-038 exact-image security disposition — 2026-12-05

Source: `c38bb0b7953d6888f0295e98c9f2c3c598f082e6`.

Candidate Studio: `sha256:19f9dab7dc68b11f7ca076153ac2fc3895dda156ce0414e323b97c8243e56cd0`.

Candidate Worker: `sha256:2839127808f1043584ac003f8ff4a1213a8865db52a2963e59acc1812b16cacb`.

Docker Scout 1.28.0 collection completed all twelve operations. All fourteen Slice 4f2c collection gates passed. The original Studio quickview was recovered after host swap exhaustion; successful operations were preserved independently. Existing resource limits were not weakened.

| Finding                                     | Studio | Worker |
| ------------------------------------------- | -----: | -----: |
| Critical reported                           |      0 |      0 |
| High reported                               |      6 |      6 |
| Medium reported                             |     15 |     26 |
| Low quickview findings                      |    112 |    126 |
| Complete SARIF records                      |    134 |    158 |
| Fixable critical/high SARIF records         |      0 |      0 |
| SPDX package entries                        |   1380 |   1487 |
| Policies met                                |    5/7 |    5/7 |
| Copyleft flagged packages                   |    949 |   1085 |
| Missing supply-chain attestation deviations |      2 |      2 |

The later Studio SARIF contains 113 note-level records, whereas its retained quickview reports 112 low findings. Collection operations were not all contemporaneous. Preserve both measurements rather than silently normalizing them.

The same six residual high CVEs appear in both images:

- Expat: CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595 and CVE-2026-141596.
- Speex: CVE-2026-116741.

All are marked not fixed in the collected SARIF data. This does not establish that fixes are unavailable in every upstream or distribution version. Actual runtime reachability and exploitability were not independently established.

Continue to restrict testing to trusted local inputs and isolated fixtures. Do not expose the new candidates to untrusted workloads. Reassess Expat and Speex advisories and available supported package updates before deployment.

Both images fail the copyleft and supply-chain attestation policies. The scanner SPDX inventories are not build-time signed attestations. No distribution or licensing clearance is inferred from scanner metadata.

Official evidence: `tmp/fp038-slice4f2c-recovery-y7hpl1ay`.

Manifest SHA-256: `0d4d4c11c70a98fef2a26a303947636c862f71db373162c7fd3af813b9b1c5e3`.

Interrupted evidence: `tmp/fp038-slice4f2c-ypjrmiuk` and `tmp/fp038-slice4f2c-recovery-8z7sa66d`.

Persistent operation receipts: `tmp/fp038-slice4f2c-resume-ypjrmiuk/steps`.

Production remained unchanged and healthy. No candidate rebuild, additional inference, rendering, production migration or deployment occurred during security collection.

Technical feature acceptance is recorded separately from residual-risk approval. The previous FP-037 maintainer approval applies only to its previously approved image identities and does not transfer to these FP-038 candidates.

No new maintainer risk acceptance is inferred. Production deployment, public hosting, untrusted workloads, commercial licensing approval and packaged distribution remain unauthorized. FP-055 remains deferred and mandatory before public packaged distribution.

### FP-061 corrected exact-image residual review

Independent review of uploaded ZIP SHA-256 `c7eddff4a9fe19c504124eab789dfacc9208bfba799c1a61a547ca9927447cc5`: both manifests and all 37 included manifest-listed files match; source.tar intentionally absent (locally verified), .DS_Store not manifest-listed. Four production snapshots byte-identical. All 16 scanner commands completed; both exact candidates have zero reported critical or fixable high findings, CVE-2026-137197 absent. Six shared high CVEs are the same as FP-037: Expat CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595, CVE-2026-141596 and Speex CVE-2026-116741, all reported not fixed; EPSS 0.508–0.775%. 21 shared unspecified Mbed TLS records. Runtime reachability not established. Scout policy failed 5/7, score B (78%) both: copyleft flags 949/1085 and missing SPDX build attestation (one deviation); standalone SPDX inventories do not satisfy attached attestation. No risk waiver or license clearance inferred. Prior FP-037 approval does not transfer. Permit trusted, isolated migration testing only. Production deployment, public hosting, untrusted workloads and distribution remain unauthorized; owner disposition and attestation review required before cutover.

### FP-061 proposed local-use exception — pending owner approval

Read-only deployment readiness has passed. The proposed exception is limited to the exact corrected Studio `sha256:7334ba92b3fffb18676b4edf58edb3a532f9ef934bde3f688047b32779c0608c` and Worker `sha256:4d996d0a5a70000d3addba648f7e34b4dddf913ce844cd00ee03c1767362e96a` images on the owner's private local machine. Six distinct unfixed high CVEs (Expat and Speex), 21 distinct unspecified Mbed TLS CVEs, missing attached SPDX build attestations and unresolved copyleft policy findings remain. No fixable critical/high findings were reported in the accepted scan. Standalone SPDX inventories and exact image IDs are evidence, not build attestations. No claim of exploit unreachability or license clearance is made. Keep Studio and database loopback-only, worker without published ports, non-root application containers, trusted inputs only, and hosted generation/remote Ollama disabled at initial cutover. No public hosting, arbitrary untrusted workloads or external image distribution. Review on any new relevant fix, changed image, changed exposure or before expanding use; proposed review deadline 2027-01-05. No exception is granted until the owner explicitly approves. No paid inference authorization is included.

### FP-061 local-use exception approved

Owner explicitly approved the restricted FP-061 local-use exception on 2026-12-06 under the documented conditions. Applies only to Studio `sha256:7334ba92b3fffb18676b4edf58edb3a532f9ef934bde3f688047b32779c0608c` and Worker `sha256:4d996d0a5a70000d3addba648f7e34b4dddf913ce844cd00ee03c1767362e96a` for private loopback-only use on the owner's Mac, non-root apps, trusted workloads, no public hosting or image distribution, initial hosted generation and remote Ollama disabled. Review by 2027-01-05 or sooner for relevant fixes, exposure or image changes. Six unfixed high CVEs, 21 unspecified CVEs, unattached build attestations and unresolved distribution licence policy remain; no claim of remediation, unreachable exploits or licence clearance. No paid inference authorization. Approval permits controlled deployment preparation with fresh verified backup and rollback safeguards, not bypass of those safeguards.

### FP-059 exact-candidate security review (2026-12-06)

Security evidence collection accepted at `a8b5470b464bade76652c35a970888f0598ca168`: `tmp/fp059-security-zv9qaxa9`, manifest `8f9ebf18f679973892f5067e22cc48dfb059815a1c4f7837b49ec7d01a17ae10`, ZIP `8f0b07c8083a173fb36e8f2567a66d7d785a244d57b47f1c21e21c36a588c53f`. All 34 archived evidence files independently hash-verified; production snapshots byte-identical; 16/16 Scout 1.28.0 commands completed. Independently recomputed SARIF multisets (ruleId, level, message, properties) are identical between each deployed parent and corresponding candidate. Studio 0 critical/6 high/14 medium/110 low = 130; Worker 0 critical/6 high/25 medium/123 low = 154. All six high records in each image are reported not fixed: Expat 2.9.0-1~deb13u1 CVE-2026-117610, CVE-2026-118370, CVE-2026-141596, CVE-2026-137992, CVE-2026-141595; Speex 1.2.1-3 CVE-2026-116741. Zero reported fixable critical/high; no current SARIF cross-spawn finding; SPDX lists cross-spawn 7.1.1 and an UNKNOWN-version entry. No claim that all package instances were independently inspected. Current SARIF does not list the 21 previously reported unspecified Mbed TLS findings; identical parent/candidate results do not establish remediation of those historical findings. Retain them as unresolved historical uncertainty. SPDX name/version multiset identical except image package's own tag (Studio 1,380, Worker 1,487 records). Not binary equivalence or complete reachability analysis. Both candidate policies explicitly FAILED (5/7, B 78%) despite exit code zero; five passed checks include nonroot, no fixable critical/high, no high-profile findings, no outdated/unapproved bases. Copyleft flags (Scout-reported 949 Studio/1,085 Worker) and required SPDX attachment `https://spdx.dev/Document` missing remain. Separate generated SPDX inventories do not establish attached attestations, legal clearance, or vulnerability remediation. No scanner finding suppressed. No production changes or new hosted requests. Evidence collection accepted, security disposition pending explicit owner approval.

Proposed bounded FP-059 local-use exception (NOT APPROVED): only exact Studio `sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be` and Worker `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce` on the owner's trusted single-user Linux ARM64 Docker Desktop on Mac. Retain all current findings, failed policies and historical advisory uncertainties; no assertion of non-applicability, exploit unreachability, binary identity or license clearance. Require non-root apps, loopback-only Studio/DB, no published Worker ports, trusted inputs/models/configuration, separate isolated qualification fixtures without real credentials or production writes, hosted generation and remote Ollama disabled by default. Review by 2027-01-05 or earlier on relevant fixes/advisories, image or exposure changes, before broader use or release. No public hosting, untrusted workloads, external image distribution or packaged release; FP-055 remains mandatory. Owner approval would permit bounded candidate runtime qualification and later controlled local deployment preparation only; actual cutover still requires successful runtime gates, verified backup/rollback and separate authorization. No additional paid inference authorization. Existing FP-061 exception remains unchanged and is not inherited.

### FP-059 bounded local-use exception approved (2026-12-06)

Owner explicitly approved: “I approve the bounded FP-059 local-use security exception for the two exact candidate images under all documented restrictions. Proceed with isolated runtime qualification. No paid inference or production deployment is authorized.” Approval is limited to Studio `sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be` and Worker `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce` under the preceding proposed restrictions, review by 2027-01-05 or sooner on relevant fixes/advisories or exposure/image changes. Retain all findings and failed policies; no security certification, license clearance, inherited exception, public hosting, untrusted workloads, distribution, paid inference, pacing activation or production deployment. This approval authorizes isolated candidate runtime qualification only; subsequent production cutover requires separate authorization.

### FP-059 runtime gate accepted (2026-12-06)

Exact-candidate runtime qualification accepted from maintainer-reported terminal evidence at `99c39d515e11b41c225bc8236778bccda57b8353` (2026-12-06): `tmp/fp059-pacing-integration-candidate-gamrd44q`, manifest SHA-256 `c2b8d83edabd04e8dd35197928db242df3288b38e3775bc683659133ae9815fe`, review TAR.GZ SHA-256 `31c36afb7c70728e64670ae524ea74d57d772cf7bca679cd158e0b8533857802`. All 28 manifest members verified on host; archive contents not independently reviewed here. All 11 gates passed, including actual candidate speech, migration-17 private DB, compiled Studio browser submit/reload, durable pacing selection, actual Worker with simulated Ollama, isolation, cleanup and unchanged production/source. First attempt failed HTTP readiness despite Next.js ready; successful retry used a loopback-only docker-exec HTTP relay, no published fixture ports, internal bridge and verified relay shutdown. Prior restart matched exactly three approved startup timestamps; historical security evidence unchanged. Zero real local/hosted language-model requests, zero cleanup errors. Production deployment, migration, pacing activation, full documentary audiovisual and editorial acceptance remain pending. Bounded exception and review deadline 2027-01-05 unchanged. Next: prepare a controlled local cutover plan with fresh verified backup and rollback safeguards; execute only after separate owner authorization. No additional inference authorized.

### FP-059 production cutover accepted (2026-12-06)

Controlled FP-059 local production cutover accepted from maintainer terminal evidence at `c85d57d18bad51c628b623840efdbcc3d3297ce5` (2026-12-06): `tmp/fp059-cutover-ti7jawh6`, manifest SHA-256 `c9271318a7c6dea0e2937ed1482c62ba72f98232c729d2d45760060e6213f140`. Seven evidence members verified on host; contents not independently inspected here. Exact Studio `sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be` and Worker `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce` deployed and running. Existing PostgreSQL container, OIDs, active migration-17 and retained migration-12 data, media, configuration and model fingerprints preserved. Historical API: 10 projects, 26 revisions, 15 exports, 120 full files and 120 range responses; API hash `f439277516a8e4ac53386b1f1040e2575798e8039fc4194b5b39a4ba69c02797` unchanged. Health remains degraded with storage warning only, nine other checks OK. No actual rollback invoked; original images retained as `framepilot-studio:fp059-rollback-7334ba92b3ff` and `framepilot-worker:fp059-rollback-4d996d0a5a70`; backup `backups/fp059-maintenance-edfa1az7` all 14 checksums reverified. No migration, pacing activation, paid or local language-model requests, editorial or full audiovisual qualification. Bounded local-only security restrictions remain in force, review by 2027-01-05. Do not rerun previous cutover or pre-cutover fingerprint scripts against the new live image identities. Next: implement post-FP-059 read-only boundary, inspect storage warning, then prepare separately controlled pacing activation and real-model documentary qualification. No paid inference or public deployment authorized.


### FP-060 automatic private production — bounded risk disposition (2026-12-12)

The maintainer explicitly accepted the documented residual security risks and authorized controlled migration 18–23 and activation of exact Studio `sha256:c5fa740074ef7f06e2981bc9f9bfacd142c73ebcf00e67f940fc1a7ac814e6d1` and Worker `sha256:bea2ff8c03516d67d8bd5512fcbd1b86545f910b964caeda6f46fb9b1e946a51` (qualified source `2c16df56ad23e075d3cde36ea2d6b0980156a511`). Six Scout v1.28.0 scans: Studio 134 and Worker 159 records, each 0 critical, 7 high, no scanner-reported fixable high/critical. Identical residual high findings: CVE-2026-148636 (Perl), CVE-2026-116741 (Speex), CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595 and CVE-2026-141596 (Expat). No claim of complete remediation or advisory freshness beyond retained scans, no renewed DB security scan, no new licensing/policy or signed-provenance qualification. Scope: trusted single-user local ARM64 operation only, no paid inference or public distribution. Reassess by 2027-01-05 or sooner on relevant changes. Backup and isolated runtime qualification passed at `backups/fp060-auto-predeploy-f1y_4sfh`. Authorization is not evidence that production activation has executed.


### FP-060 measured-recovery corrected candidates — proposed private local-use exception (not accepted)

Maintainer terminal report at `31e038d` records successful predeployment qualification `backups/fp060-measured-predeploy-_da57omb` for source `f95e15796bd56ca9ec6598a5d61d83cb1e825e4d`, Studio `sha256:85699dab8c3c918cd15df1fe4b5feafd4da4645fec8d6581dd8de218e68b11f5` and Worker `sha256:64a9d5048c196ee05629eca9972748f3152a2b8332b4ca8e0adead4c66c03be8`. Scout v1.28.0 reports seven high findings in each: CVE-2026-116741, CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595, CVE-2026-141596, CVE-2026-148636; zero critical and zero fixable high/critical. Same high CVE identifiers as accepted parent images; selected dependency inventories unchanged. High/critical SARIF SHA-256 `a45d6a8133e0589988d6f3d4f44cfcf4498a0ed7ef2ea790baf0dca31da4b32d`, empty critical and fixable scans `44448ee6a8d53b6423d67ed2244d9b4b7719a48dca3dfed41193599fecf458ad` (reported for both). No new full SBOM, licence, signed provenance, exploit reachability, low/medium or DB vulnerability assessment. Existing security exception does not transfer. Proposed scope: exact corrected pair, trusted single-user local ARM64 Mac, nonroot apps, loopback Studio/DB, no published Worker ports, hosted generation/recovery and remote Ollama disabled, no public hosting, untrusted workloads, paid inference or distribution. Reassess by 2027-01-05 or sooner on relevant changes. Fresh verified backup and isolated runtime checks passed; no new migrations. Explicit owner acceptance required before application-only activation. No security certification or editorial approval.


### FP-060 measured-recovery private local-use exception accepted

Maintainer explicitly accepted the seven residual CVEs and controlled private-local activation by executing `scripts/fp060-measured-activate.py --accept-seven-residual-cves-and-activate-private-local --backup backups/fp060-measured-predeploy-_da57omb`. Terminal report at `e679df9` confirms activation passed (`tmp/fp060-measured-activation-5z77o7m7`) for the exact corrected pair in the preceding proposal, with unchanged migrations 1–23, verified backups, historical data/media preservation and local-only runtime. All preceding restrictions and review deadline 2027-01-05 apply. No broader risk waiver, public distribution, paid inference, licensing clearance or editorial approval.


### FP-060 compact release — proposed exact-image local-use exception (not accepted)

Predeployment report at `5c23b1d`, `backups/fp060-compact-predeploy-xb0xmkki`, passed for source `35fb48ec0f606fb404a72cb62b8511a3e565de54`, Studio `sha256:a544dc9a8df638b110090b020c3f86500f4d615225808c2412a82c93bfc6d2b6` and Worker `sha256:4530c107a046703418fc7b0f70f77836d5b009f15b9cbfe4363568b049f6bc99`. Scout v1.28.0 reports the same seven residual high CVEs in each image (CVE-2026-116741, CVE-2026-117610, CVE-2026-118370, CVE-2026-137992, CVE-2026-141595, CVE-2026-141596, CVE-2026-148636), zero critical and zero fixable high/critical. SARIF SHA-256 high/critical `a45d6a8133e0589988d6f3d4f44cfcf4498a0ed7ef2ea790baf0dca31da4b32d`, empty critical/fixable `44448ee6a8d53b6423d67ed2244d9b4b7719a48dca3dfed41193599fecf458ad` for both. Selected dependency inventories unchanged. No comprehensive security certification or license clearance. Proposed exception retains all prior private local-only restrictions, with verified read-only catalog mount, no paid inference/public distribution/untrusted workloads and review by 2027-01-05 or sooner on relevant changes. Fresh DB/media/catalog backup restored, no new migrations. Prior authorization does not transfer; exact new-image acceptance via explicit activation flag required. No activation performed.


### FP-060 compact release private local-use exception accepted

Maintainer explicitly accepted the seven residual CVEs and exact-image private-local deployment via `scripts/fp060-compact-activate.py --accept-seven-residual-cves-and-activate-private-local --backup backups/fp060-compact-predeploy-xb0xmkki`. Terminal report at `250de88` confirms activation passed (`tmp/fp060-compact-activation-h97jrejc`) for the exact pair above, with read-only artwork mount, unchanged migrations 1–23, preserved original database and historical media, verified rollback tags and local-only runtime. Prior restrictions and review deadline 2027-01-05 apply. No broader security waiver, paid inference, licensing clearance, public distribution or editorial approval.


### Creator UI activation — security HOLD (2026-12-15)
Owner ran the controlled local activation at `fc00ea78`. Resource and exact candidate identity gates passed; fresh Docker Scout 1.28.0 scan in `backups/creator-local-activation-dv34tl1r` stopped before maintenance, backup creation, migration or application replacement. Both exact candidates (`b929669b`, Studio `sha256:eea47e508c0e8da50dd1b3642e551c603dd2f0ac14601e9975bfbf7bb57419ba`, Worker `sha256:0b07b91fb43caf0cfd7db2bde60514b95ee4b5168ec599919f5e9488a6eacf13`) report 17 high/critical records, zero critical and zero fixable high/critical. Ten additional IDs compared with the prior seven: CVE-2026-151019, CVE-2026-151021, CVE-2026-151025, CVE-2026-151029, CVE-2026-151034, CVE-2026-151035, CVE-2026-151036, CVE-2026-151040, CVE-2026-151041, CVE-2026-151042. Both high/critical SARIF files have reported SHA-256 `0fd17adf4cc7028bdfc382b2c42af76bc5e77b908d7cc711b194958eac133626`. Public FFmpeg advisories and Debian tracker corroborate new FFmpeg disclosures (https://vulnerability.circl.lu/vuln/WID-SEC-W-2026-5239 and https://security-tracker.debian.org/tracker/CVE-2026-151019); exact installed package attribution, fix status, runtime reachability and any possible mitigation require review of retained local SARIF and installed runtime inventory. No new risk acceptance inferred, no allowlist expansion, no deployment, no inference. Next inspect saved SARIF and compare exact active/qualified media package versions; prefer supported fixes if available, otherwise consider separately approved, time-limited exact-image trusted-local-use exception with no public exposure or untrusted media. UI activation remains immediate priority; do not resume psychology visual work or rebuild blindly.
