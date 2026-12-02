# FP-031 — Test strategy and coverage

M4 baseline (2026-12-01, ef44f84): 415 Vitest tests in 49 files, 24 Playwright Chromium tests, workspace lint/typecheck/build and API smoke passed. Three real exports decoded successfully and nine artifact fingerprints matched. See [MVP acceptance](mvp-acceptance.md).

## Slice 1 — Static analysis of the browser harness

The root e2e directory and playwright.config.ts were outside recursive package typecheck/lint commands. The root now declares the existing workspace versions of TypeScript, Node types, ESLint and typescript-eslint as direct dev dependencies. The lockfile importer uses existing resolutions; no runtime dependency or package version upgrades are intended.

- `pnpm typecheck:e2e`: strict TypeScript with DOM and Node types, no emit, including fixture source and imported contracts.
- `pnpm lint:e2e`: ESLint recommended TypeScript rules on e2e and Playwright config, no warnings permitted.
- `pnpm typecheck` and `pnpm lint`: include these checks after recursive package commands.

Maintainer verified frozen-lockfile installation (pnpm 11.29.0, 730 supply-chain policy entries, existing resolved dependency versions), formatting and root browser ESLint at 33bc23e. The initial browser typecheck reported 34 TS5097 errors in nine imported schema files; no other diagnostics were reported. Enable allowImportingTsExtensions alongside noEmit, consistent with the existing schema and Studio configurations. Strict type checks remain enabled. Maintainer verified corrected focused TypeScript and ESLint checks, integrated workspace/root lint and typecheck, 415/415 Vitest (49 files, 3.94s), 24/24 Playwright (2.0m) and formatting at 05a5367. Synchronized documentation formatting at 9eccb8b. Slice 1 verified.

## Verification boundaries

| Command                                           | Scope                                                      | External prerequisites                                         |
| ------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| `pnpm format:check`                               | Repository formatting                                      | Installed dependencies                                         |
| `pnpm lint` / `pnpm typecheck`                    | Workspace and root browser harness                         | Installed dependencies                                         |
| `pnpm test`                                       | Vitest unit and isolated integration tests                 | Node                                                           |
| `pnpm test:e2e`                                   | Real Studio UI with deterministic intercepted API fixtures | Installed Playwright Chromium, free loopback port 3101         |
| `pnpm build`                                      | Workspace production builds                                | Installed dependencies                                         |
| `pnpm --filter @framepilot/studio api:verify`     | Local HTTP/DB contract integration                         | Configured PostgreSQL, isolated test database                  |
| `pnpm --filter @framepilot/studio api:acceptance` | Real generation, preparation and rendering                 | Local models, TTS, Whisper, FFmpeg, PostgreSQL, render browser |

Playwright does not require live database access or model execution. Its server refuses reuse, uses isolated loopback port 3101 and routes API calls through per-test fixtures. Do not run another native Next development server in the same checkout during that suite. The separate real API acceptance harness uses a test database and managed child processes; do not run it concurrently with the production worker on the target machine.

## Remaining slices

2. Audit coverage by risk area (schemas, provider boundaries, frame arithmetic, transitions, cache keys, durable recovery, HTTP validation) and add focused tests for gaps.
3. Add deterministic visual fixtures for landscape and portrait. Prefer stable frame/geometry assertions and bounded visual differences; record platform and rendering dependencies before establishing reference images.
4. Run documented static, unit and browser checks from an isolated clean checkout, then applicable database/provider checks separately. Record commands, counts and results before closing FP-031. CI/release automation is FP-035.

No new test results are claimed until the maintainer executes the checks.

## Slice 2a — HTTP boundary and verified media responses

Source audit: the existing client tests cover successful schema parsing, sanitized API errors, malformed success responses and project page merging; real API smoke covers database-backed workflows and selected HTTP guards. Worker export-artifact tests cover publication fingerprints and fencing. No focused Vitest file covered the actual Studio media response streaming functions or early local HTTP guard/validation paths. Add 18 cases in two new files, exercising range grammar and clipping, If-Range, 416, security headers, complete and multi-chunk range streaming, wrong bytes/size, symlink/hard-link and path rejection, MP4 signature rejection, abort/cancel, local origin and explicit container authority, route/method/query/ID rejection, malformed JSON/UTF-8/content type and declared/actual body limits. The request-boundary tests use a database and storage accessor that fail if called. Export response tests use temporary directories and deterministic synthetic bytes; they do not claim real media playback. No production code changes. Maintainer verified formatting, focused 18/18 tests (606ms, six HTTP and twelve media cases) and integrated ESLint at 3a3c9cd. Integrated TypeScript stopped on TS2352 in the heterogeneous rejected-header test array, before full Vitest. Explicitly type the collection as HeadersInit[] and pass the validated header inputs without a cast; preserve all assertions and strict compiler options. Maintainer verified the corrected integrated lint/typecheck and 433/433 Vitest (51 files, 3.93s) with formatting at 7456a91; synchronized e7efc0c. Slice 2a verified; 24 browser cases unchanged.

Further audit remains for cross-field proposal/export contracts, timeline edge cases and provider/cache/queue recovery. PostgreSQL transaction behavior must be checked in isolated real database smoke, not inferred from mocks. FP-032 owns the broader security review.

## Slice 2b — Cross-field contracts and audio timeline invariants

The existing schema tests cover structural scene constraints and manifest validity; generation and Studio tests cover proposal editing behavior and current-export identity matching. Add 13 direct API contract tests for proposal decision timestamps/version, protected fields, measured correction direction/bounds, result publication and job/request identity, approval version bounds, voice preview publication, exact artifact set, size and hash limits, measurement bounds and render history consistency. Retain legacy nullable output metadata and existing separation of schema validation from byte-level verification. Add nine audio timeline cases: deterministic mixed duration/pause sequences at 24/30/60fps, exact maximum timeline limits at each supported FPS, shared verified audio identity deduplication, transition validation and sub-frame cue rejection. No production changes, extra dependencies or real inference. Maintainer verified 34/34 focused cases (216ms), integrated lint/typecheck, formatting and 455/455 Vitest (52 files, 3.94s) at 0c02909; synchronized 0193ff6. Slice 2b verified.

## Slice 2c — Cache hit revalidation, adapter streams and atomic publication

The existing Ollama suite covers timeout, cancellation, bounded retries, malformed JSON and release behavior. Add two stream-specific tests for actual byte limits despite a misleading Content-Length and UTF-8 split across chunks, including redirect refusal configuration. Existing artifact cache tests cover key changes and malformed records; add five positive/negative tests against actual temporary LocalAssetStore files with nonzero PCM fixtures. Exercise matched hits, changed inputs, same-size corruption, valid-hash but invalid audio, and caption source/provider binding. Fixtures are synthetic and never use real models. Expected 462 Vitest across 52 files.

The existing worker queue smoke already checks exclusive claims, lease fencing, retries, cancellation and killed-worker restart recovery. Extend its real PostgreSQL test to force a publication callback error after updating an isolated project, verify rollback of both the completion and the project title from a second pool, then verify successful publication and completion. The longer lease applies only to this smoke case. Run `pnpm --filter @framepilot/worker verify:queue` separately; it enforces framepilot_test and launches project-scoped synthetic smoke workers, not production handlers. Run `pnpm --filter @framepilot/studio api:verify` against the dedicated test DB for existing lifecycle/HTTP coverage. Run DB suites sequentially. No new runtime dependency or production code change. Maintainer verified 38/38 focused cases (254ms), integrated lint/typecheck, formatting, 462/462 Vitest (52 files, 3.94s), all 16 queue flags including publicationRollback and atomicPublication, and all API smoke flags on framepilot_test at 9908c7e; synchronized f40bcf1. The killed-worker job completed on attempt two. Slice 2c verified.

## Slice 3 — Deterministic rendered visual regression

The prior layout/semantic still scripts required manual review only. Add a separate capture/record/verify harness using the existing Remotion CLI and local FFmpeg. It renders the actual MasterComposition at nine fixed frames per orientation: all five scene types at their final frame, adjacent caption frames 29/30, fade start 60 and fade midpoint 65. Fixed seed/theme, synthetic two-second silent WAV, caption data, and representative wrapping, reading pose and chart provenance labels. No database, Ollama, Kokoro, Whisper or production worker is used. This is visual-only verification, not an audio synchronization test.

Run `pnpm --filter @framepilot/video verify:visual-metrics` for five Node comparator self-tests (separate from Vitest). Run `pnpm --filter @framepilot/video visual:capture` to render candidate PNGs and validate dimensions, nonblank scene/caption bands, fade start and adjacent cue change. Inspect all 18 PNGs in the printed data/fp031-visual run directory for readable text, clipping, overlaps, transitions and chart disclosures. Only after review, run `pnpm --filter @framepilot/video visual:record <run-directory>`. This explicitly copies the reviewed reference images and fingerprints to examples/visual-regression/<platform>-<arch>, refusing overwrite. Commit approved reference PNGs and reference.json, not generated data or WAV files. Then run `pnpm --filter @framepilot/video visual:verify` to render fresh images and compare against those approved references. Missing, changed or incompatible reference metadata fails closed; a fresh capture never updates the baseline.

Compare decoded RGB images at native resolution: mean absolute channel error <=2, fraction of pixels with a channel error >32 <=2%, and maximum 8x8-grid tile mean <=12 and changed fraction <=15%. The tile limit guards small local regressions. Initial thresholds are engineering defaults pending actual repeat-run evidence, not a calibrated cross-platform guarantee. References are platform/architecture scoped, with recorded Node, OS, Remotion, browser configuration and FFmpeg metadata; exact managed Chromium/font versions are not independently pinned here. Keep environment consistent and review differences instead of widening thresholds automatically. This harness is separate from deterministic browser/API fixtures and is not yet a CI release gate. Maintainer reviewed all 18 candidate PNGs and passed six manual visual checks. Recorded run-xFzJRi and independently rendered run-vQ99t7; all 18 comparisons passed with zero mean, changed fraction, maximum tile mean and tile changed fraction. Both fade-start frames had zero scene foreground and visible captions; adjacent cue changes passed. Formatting, integrated lint/typecheck, 462/462 Vitest (52 files, 3.96s) and all five Node comparator self-tests passed. Approved reference PNGs and metadata synchronized at 0fb87e9. Reference environment: darwin-arm64, Darwin 27.2.0, Node v22.15.1, Remotion 4.0.547, managed browser, FFmpeg 9.1. Slice 3 verified on that environment; not a cross-platform guarantee.

## Slice 4 — Clean-checkout acceptance

Use the same macOS ARM64 host and managed Remotion browser as the approved reference. Run from a synchronized, clean main checkout. Keep production Compose services and volumes as they are; do not copy models, data, node_modules, .next, or .env into the new checkout. A local clone with no hardlinks is sufficient to prove tracked-source and frozen-install reproducibility; it intentionally reuses the host pnpm store and browser caches, so it is not a fresh-machine or offline-install claim. Playwright must have loopback port 3101 available.

```sh
(
  set -eu
  SOURCE="$(pwd -P)"
  test -z "$(git status --porcelain)"
  ACCEPTANCE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/framepilot-fp031.XXXXXX")"
  echo "Acceptance directory: $ACCEPTANCE_DIR"
  git clone --no-hardlinks --branch main "$SOURCE" "$ACCEPTANCE_DIR/checkout"
  cd "$ACCEPTANCE_DIR/checkout"
  test "$(git rev-parse HEAD)" = "$(git -C "$SOURCE" rev-parse HEAD)"
  test -z "$(git status --porcelain)"
  test ! -e node_modules
  test ! -e .env
  test ! -e data
  test ! -e apps/studio/.next
  git log -1 --oneline
  node --version
  pnpm --version

  export DATABASE_URL=""
  export OLLAMA_BASE_URL="http://127.0.0.1:1"
  export FRAMEPILOT_DATA_DIR="$PWD/data"
  export NEXT_TELEMETRY_DISABLED=1
  unset REMOTION_BROWSER_EXECUTABLE FFMPEG_PATH FFPROBE_PATH

  pnpm install --frozen-lockfile
  pnpm format:check
  pnpm lint
  pnpm typecheck
  pnpm test
  pnpm --filter @framepilot/video verify:visual-metrics
  pnpm test:e2e:install
  pnpm test:e2e
  pnpm build
  pnpm --filter @framepilot/video visual:verify

  echo "CLEAN CHECKOUT: STATIC, UNIT, BROWSER, BUILD AND VISUAL CHECKS PASSED"
  git status --short

  # Read only the existing local DB URL without copying or printing secrets.
  # Both scripts transform /framepilot into /framepilot_test and assert the
  # actual connected database before migration or writes.
  export DATABASE_URL="$(node -e '
    const {readFileSync} = require("node:fs");
    const {parseEnv} = require("node:util");
    const raw = parseEnv(readFileSync(process.argv[1], "utf8")).DATABASE_URL;
    if (!raw) throw Error("Missing local DATABASE_URL");
    const url = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(url.protocol) ||
        !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
        url.pathname !== "/framepilot" || url.search || url.hash ||
        !url.username || !url.password)
      throw Error("Expected local framepilot database configuration");
    process.stdout.write(raw);
  ' "$SOURCE/.env")"
  test -n "$DATABASE_URL"
  pnpm --filter @framepilot/worker verify:queue
  pnpm --filter @framepilot/studio api:verify
  unset DATABASE_URL

  echo "FP-031 CLEAN CHECKOUT ACCEPTANCE PASSED"
  git status --short
  echo "Retained acceptance checkout: $PWD"
)
```

Do not run with shell tracing enabled. If a step fails, retain the printed checkout and report the first failing step; do not update approved references to bypass a comparison failure. The subshell leaves the primary working directory and its environment unchanged. Next can modify its tracked next-env.d.ts during dev/build; inspect the resulting diff in the acceptance clone and do not commit generated changes. The database smoke commands run sequentially against the existing dedicated framepilot_test database, which may retain synthetic rows; this is not a fresh-database migration test. They do not run real inference or production handlers. Actual topic-to-video provider verification remains the M4 evidence in docs/mvp-acceptance.md; fresh-machine setup, CI automation and release qualification are FP-035. Keep temporary clone for diagnostics until acceptance is recorded.

Verified by the maintainer on 2026-12-01 at 6c97201 in a separate no-hardlinks clone. Node v22.15.1 and pnpm 11.29.0: frozen install of 572 packages in 3.6s, cached supply-chain policy check passed, no downloaded npm packages. Formatting, integrated lint and typecheck passed. Vitest 462/462 (52 files, 4.55s), Node comparator tests 5/5, Chromium Playwright 24/24 (2.0m), all workspace builds passed (Studio build 4.9s). Remotion downloaded Chrome Headless Shell 158.0.8127.2 for the clean clone; all 18 visual comparisons in run-6X2y6D passed with zero decoded RGB differences in all four metrics. Real queue smoke against framepilot_test passed all 16 checkpoints, including atomic publication rollback, worker kill and restart (job 7c372ea0-ad86-4b7e-a506-f15b09d48fe5, attempt 2, progress 100). API smoke verified all reported flags (project ae106ab0-62ed-48b7-bc08-ab3be3f9c909). No pending migrations. Both completion markers printed. Only tracked change reported in the acceptance clone was generated apps/studio/next-env.d.ts, not a source change to commit. The primary checkout was not used for build or test artifacts. Remotion license warning remains for FP-034; no licensing conclusion inferred from passing tests.

**FP-031 complete.** All six slices verified. The 47 additional Vitest cases, five comparator tests and 18 reviewed rendered frames augment the existing 24 browser cases and real database integration coverage. Test counts are not measured code coverage. Clean-checkout acceptance uses the same host and existing isolated test database; not a fresh-machine, fresh-database, cross-platform, security or release certification. Real provider acceptance is separately documented in [MVP acceptance](mvp-acceptance.md). FP-032 is next.

## FP-035 — Source-only continuous integration

The workflow at [.github/workflows/ci.yml](../.github/workflows/ci.yml) runs on pushes and pull requests targeting main and manual dispatch, using an ephemeral GitHub-hosted Ubuntu 24.04 runner. Node 22 satisfies the workspace engine; pnpm is pinned to 12.25.1 and installed without npm lifecycle scripts. Official checkout/setup-node v6 action refs were inspected and pinned to full commit SHAs; automatic package caching and persisted checkout credentials are disabled. The job has contents-read permission, a 30-minute timeout, no repository secrets, no deployment, and no artifact upload. Dependency and browser installation require network access. The workflow explicitly sets an empty database URL, a loopback-only unavailable Ollama endpoint, remote Ollama opt-in off and isolated data paths. Playwright's existing fixture web server separately overrides its data and database settings. No self-hosted runner or production mounts.

Checks: frozen installation and unchanged lockfile, Prettier, integrated lint/typecheck, Vitest, visual metric comparator self-tests, Chromium installation with Linux system dependencies, full fixture browser suite, workspace build and tracked source diff. The known generated Next declaration is excluded from the final source comparison; lockfile changes and other tracked source changes fail it. Remotion notices remain unsuppressed. No retries or continue-on-error settings to mask failed checks. Linux runner behavior and exact test counts must be established by the actual workflow run. The comparator tests do not render the macOS visual references, and fixture browser tests do not exercise real AI, speech, rendering or a production database. Fresh database installation, real local provider acceptance and coordinated recovery are separate FP-035 checks. A green run is source verification, not a Linux desktop support claim, vulnerability clearance or distribution approval. Initial CI execution pending.

### FP-035 clean checkout and fresh database — 2026-12-02

Maintainer verified at 2c91195 using a separate no-hardlinks clone without copied .env, models, data or node_modules. Node 22.15.1, pnpm 12.25.1, frozen install 572 packages (100% reused, 1.5 s), supply-chain policy check passed, lockfile unchanged; two esbuild builds reused side-effects cache. Disposable approved PostgreSQL image index sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a, new temporary data storage and dynamic loopback port. Empty application schema verified, migrations 1–11 applied to both framepilot and framepilot_test, repeat migrations returned empty lists. Five smoke commands passed: storage db:verify, db:verify-lifecycle, db:verify-workflow, worker verify:queue and Studio api:verify. Queue job cf72f175-9481-4540-bfb5-95a98e4e6076 reached attempt 2/progress 100 after worker kill/recovery; all 16 reported queue assertions passed. Application database projects remained empty; isolated checkout clean and production container/image identities unchanged. Private evidence tmp/verification/fp035-fresh-XBY0dnmj. This establishes fresh schema installation and real database integration on the existing host, not a fresh-machine setup or repeated AI/render workload. CI run [46900823967](https://github.com/sinariazi/framepilot/actions/runs/46900823967) had passed through Chromium installation when inspected; full run pending.

### Initial CI execution — verified 2026-12-02

[Run 46900823967](https://github.com/sinariazi/framepilot/actions/runs/46900823967) on source 2c91195 completed successfully. Job 143529581232 logs reviewed: Node 22.23.5; pinned pnpm install, frozen dependencies and unchanged lockfile, Prettier, lint, typecheck, 540/540 Vitest in 56 files (6.85 s), 5/5 visual metric tests, Chromium installation, 34/34 fixture browser tests (2.8 min), production workspace build (Studio compile 6.7 s) and tracked-source integrity passed. This is GitHub-hosted Linux source/fixture verification, not real provider or cross-platform rendering verification. Subsequent documentation-only commits trigger the same workflow; final-head result pending at this checkpoint.

### Final private qualification CI — 2026-12-02

Runs 46901806167 at af7fe80 and [46902760022](https://github.com/sinariazi/framepilot/actions/runs/46902760022) at 93964be completed successfully. Final job 143536569702 logs inspected: Node 22.23.5, 540/540 Vitest in 56 files, five comparator tests, 34/34 Chromium (2.9 min), Studio compilation 6.5 s and all remaining steps passed. Maintainer synchronized the documentation and verified the running local stack with nine OK diagnostic checks and the expected storage warning. FP-035 private scope accepted; see [local operation](local-operation.md). Closure documentation commit triggers a separate CI run.
