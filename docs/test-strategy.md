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

The existing worker queue smoke already checks exclusive claims, lease fencing, retries, cancellation and killed-worker restart recovery. Extend its real PostgreSQL test to force a publication callback error after updating an isolated project, verify rollback of both the completion and the project title from a second pool, then verify successful publication and completion. The longer lease applies only to this smoke case. Run `pnpm --filter @framepilot/worker verify:queue` separately; it enforces framepilot_test and launches project-scoped synthetic smoke workers, not production handlers. Run `pnpm --filter @framepilot/studio api:verify` against the dedicated test DB for existing lifecycle/HTTP coverage. Run DB suites sequentially. No new runtime dependency or production code change. All new verification pending.
