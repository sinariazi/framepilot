# FP-031 — Test strategy and coverage

M4 baseline (2026-12-01, ef44f84): 415 Vitest tests in 49 files, 24 Playwright Chromium tests, workspace lint/typecheck/build and API smoke passed. Three real exports decoded successfully and nine artifact fingerprints matched. See [MVP acceptance](mvp-acceptance.md).

## Slice 1 — Static analysis of the browser harness

The root e2e directory and playwright.config.ts were outside recursive package typecheck/lint commands. The root now declares the existing workspace versions of TypeScript, Node types, ESLint and typescript-eslint as direct dev dependencies. The lockfile importer uses existing resolutions; no runtime dependency or package version upgrades are intended.

- `pnpm typecheck:e2e`: strict TypeScript with DOM and Node types, no emit, including fixture source and imported contracts.
- `pnpm lint:e2e`: ESLint recommended TypeScript rules on e2e and Playwright config, no warnings permitted.
- `pnpm typecheck` and `pnpm lint`: include these checks after recursive package commands.

Maintainer verified frozen-lockfile installation (pnpm 11.29.0, 730 supply-chain policy entries, existing resolved dependency versions), formatting and root browser ESLint at 33bc23e. The initial browser typecheck reported 34 TS5097 errors in nine imported schema files; no other diagnostics were reported. Enable allowImportingTsExtensions alongside noEmit, consistent with the existing schema and Studio configurations. Strict type checks remain enabled. Corrected typecheck and integrated regression pending.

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
