# FramePilot development handover

## 2026-12-27 · New Human Paradox Short, authoring quality first

The owner requested a fresh Short rather than alterations to the existing long-film layers. Prior 5D correction readback (revision `340e6bae-9de5-4739-b0fa-16838b58df92`, editVersion 3) and content push `7eaa861a` were reported. Uploaded review MP4 was 665.233 seconds at 1920×1080/30 fps, H.264/AAC, full decode passed; sample frames exposed repeated study staging, weak foreground composition and generic concept treatment. The file's live export/manifest identity and complete audio/editorial review were not established. Prior film remains HOLD. Do not reopen its approved revision or alter Systems of Tomorrow.

The new [Short candidate](../content/the-human-paradox/sunk-cost-short-v1/scene-direction.json) is topic-led: a book interaction, isolated reaction, one time metaphor, seated decision, garden walk, frontal payoff. 111 words / six scenes / 56.9 planned seconds; source prototypes (12) parse and resolve unique text anchors. Actual source `IllustratedCompositionV1Schema`, `authoredIllustratedCues` and `inspectEditorialProduction` exercised with synthetic caption clocks; all physical warning lists empty, discrete appearance-transition review warnings present. Relevant schema and directed renderer source blobs match GitHub `257b6b5c`. The cloud reconstruction lacks roughjs; no candidate image render was verified. Synthetic results are not measured media or visual acceptance. Fresh Mac channel context, artwork inventory and wire schema are the first missing gate. Inspect actual portrait candidate stills before sealing the remaining four authoring files; this is intentionally a partial, non-importable proposal. No app, runtime or prior content change, job, approval, inference or publication. See the [active queue](../todo.md#active-queue).

### Candidate-still review — 2026-12-27

Mac evidence `~/Desktop/framepilot-short-review-AUWpKO`: all 24 `EditorialCapabilityProbe` PNGs rendered; owner returned the contact sheet and terminal log. Creative still gate **FAILED**: scenes 01–04 both candidates rejected (awkward book hold, static reaction/empty framing, weak clock metaphor, visibly suspended feet in seated pose); scene 05 A is unverified in motion; scene 06 A remains provisional, neither accepted. B rejected in both scenes. See scene-direction.json for per-candidate evidence and redesign requirements. A passing synthetic geometry result did not establish a natural pose or convincing composition. Do not import this board, repeat unchanged previews, or treat synthetic stills as measured output.

Fresh channel export reportedly succeeded at `tmp/channel-authoring-the-human-paradox-YagaC5`: approved style, no database changes or inference. Only the export log was returned; the three JSON files are still needed to reconcile actual style/theme and wire capability. Transfer the existing files, not a repeated export. Redesign the rejected scenes from the verified supported vocabulary before sealing. No prior-film, Systems of Tomorrow, application, renderer, runtime, jobs, or publication changes.

## 2026-12-26 · 5C browser acceptance

Owner Mac synchronized at `733321a4`. Package and review tests passed 6/6; isolated Playwright tests passed 2/2 after scoping alerts by message to exclude the Next.js route announcer. The browser test verifies external direction upload, acknowledgement, exact JSON download and simulated duplicate-title rejection with planning disabled. No real project creation, inference or production job was exercised by this gate. 5C browser acceptance is complete. Resume 5D editorial correction and existing draft identity check in todo.md. Publication HOLD.

## 2026-12-26 · Shared checkpoint and isolated review checks

GitHub main received `00f6475b` and `18df88d5`. All 88 final changed blobs matched the local implementation and handoff snapshots. The Mac commits `33553809` and `c0141c02` have different IDs. After fetching, confirm matching trees with `git diff --exit-code c0141c02 18df88d5` before reconciling local main. Preserve both histories. No force update. All four global manifests and the bundled operating guide were checked against the repository copies.

From the repository root, run these checks with the normal Studio dev server idle. The isolated Next server uses port 3101, disables planning and hosted generation, and uses an empty database URL. The browser test intercepts API calls and simulates an existing title. It must never create a project.

```bash
pnpm exec vitest run apps/studio/lib/editorial-package.test.ts apps/studio/lib/editorial-review-result.test.ts
pnpm exec playwright test -c e2e/editorial.config.ts
```

The package check covers six receipt hashes, narration and all 58 text anchors, selected props, motion and artwork IDs. The isolated HTTP test passed with planning disabled. The interactive upload, download and duplicate rejection test awaits Chromium. The workspace lacked its browser executable and roughjs for full Studio typechecking. E2E typechecking, changed-file lint, focused package typechecking and 227 tests across ten focused suites passed. These checks cover source and routing only. See [active queue](../todo.md#active-queue) for draft correction, measured production and approvals.

## 2026-12-26 · Mac checkpoint 5C

Owner terminal confirmed local main `335538090bb1381d3ae715fa9b243dc0407f98c4` (84 files). See `git show --stat 33553809` for the file list. Shared Studio review, importer conflict handling, AI planning, video direction, measured choreography, tests and authored package are included. No push or Studio job from the commit. The previous synchronized recovery baseline below is historical.

`pnpm --filter @framepilot/studio typecheck` passed. The focused `pnpm exec vitest run` covered editorial-review-result, editorial-draft, local-api, measured-choreography, editorial-semantic-planning, caption-reconciliation, articulated-editorial-v1, directed-editorial-v1, editorial-physical-validation and editorial-temporal-validation. All 240 tests passed in 10 files. CLI import succeeded separately. Browser review of the new external path and long-form measured production remain unverified.

Resume [the active queue](../todo.md#active-queue) using [the identity check](production-handoff.md). At each handoff record source, changed paths, checks, runtime, artifact IDs, approval scope and first unfinished action. Use Git history for the documentation commit itself.

## Recovery baseline

- Source revision: 93ec0ca1d3bf5e87eb785e4c9061e0d7f51e93c5
- Branch: main
- Local and remote repositories synchronized.
- Previous Strategy 29 execution workspace unavailable.
- Reported 177 regression tests cannot currently be reproduced
  from recovered source.
- No recovered illustrated implementation is assumed complete.

## Active channel

- Channel: The Human Paradox
- Theme: the-human-paradox-editorial
- Visual style: psychology-cartoon-v1
- Editorial style version: 1
- Editorial style status: approved
- Narrator: am_michael
- Speed: 1.0
- Actual voice listening approval: pending

## Active production target

Why Smart People Overthink Everything — Even When They Know Better

- Landscape: 1920x1080
- Frame rate: 30 fps
- Planned duration: 10–15 minutes
- Original illustrated storytelling
- Research-grounded psychological claims
- Natural narration and measured character reactions
- No new paid inference

## Remaining implementation

- [ ] Audit existing illustrated composition contracts.
- [ ] Integrate shared authored illustrated import policy.
- [ ] Support compatible short and long durations.
- [ ] Qualify portrait and landscape compositions.
- [ ] Integrate measured character-action bindings.
- [ ] Reject invalid or tampered motion bindings.
- [ ] Preserve character identity and scene continuity.
- [ ] Qualify explicit Michael narration compatibility.
- [ ] Verify shared Studio and Worker integration.
- [ ] Run existing and new regression tests.
- [ ] Qualify native Mac runtime.
- [ ] Export updated channel context, artwork and wire schema.
- [ ] Author the complete seven-file documentary package.
- [ ] Render actual narrated documentary.
- [ ] Review complete audiovisual output.
- [ ] Obtain explicit editorial approval.

## Next action

Audit actual source contracts before modifying application logic.

Do not bypass cartoon restrictions using a technical theme.
Do not invent unsupported renderer assets, actions or timestamps.
Do not start production until the shared import gate is qualified.

## Illustrated integration checkpoint — 2026-12-23

Verified:

- Native Studio and Worker; Docker PostgreSQL only.
- Protected Systems of Tomorrow source baseline.
- Existing TypeScript suite: 2670 passed, 2 skipped.
- Python suite: 26 passed.
- Full application typecheck and lint passed before safety patches.
- Targeted motion regression after safety patches: 54 passed.
- Existing 48-scene technical documentary compiler passed.
- Python regression repair committed as 0333e734.

Pending:

- Illustrated-specific import and duration tests.
- Deterministic measured character-action compiler.
- Caption anchor integrity and tamper rejection.
- Native renderer and Worker integration.
- Michael narration compatibility and listening review.
- Existing technical audiovisual equivalence.
- First actual Human Paradox documentary.

The five illustrated application files remain uncommitted.
Their local binary patch has been preserved and checksummed.
Do not deploy the incomplete illustrated production path.
No additional paid inference authorized.

## 2026-12-23 — Authored illustrated integration qualified

Source baseline: bea3dd49.

Implemented in the shared application:

- Native illustrated production policy.
- Compatible theme and duration validation.
- Authored character-action contracts.
- Deterministic measured caption anchors.
- Creator-origin illustrated motion bindings.
- Rejection of modified motion and caption bindings.
- Existing technical production contracts retained.

Qualification evidence:

- 73 targeted tests passed.
- 229 TypeScript test files passed.
- 2689 TypeScript tests passed; 2 skipped.
- 26 Python tests passed.
- Full application typecheck and lint passed.
- All 48 existing authored technical scenes compiled
  without model calls, preserving approved content.
- Git diff integrity passed.

Evidence file:
framepilot-illustrated-qualification-20261223-162852.log

Remaining gates:

1. Native Studio and Worker runtime verification.
2. Actual narrated illustrated production in both orientations.
3. Michael narration listening and mastering review.
4. Full overthinking documentary production.
5. Audiovisual editorial approval.
6. Technical audiovisual equivalence verification.

No new paid inference authorized.
No application Docker rebuild required.
No automatic publication authorized.

### Rough.js illustration foundation — 2026-12-24

- Pinned roughjs 4.6.6, MIT, in @framepilot/video.
- Deterministic SVG geometry adapter with stable object seeds.
- Reusable React SVG component with transform and opacity support.
- 15 illustration tests and 22 protected technical regression tests passed.
- Full application typecheck, lint and Vitest regression passed.
- No existing production renderer or storyboard contract modified.
- Systems of Tomorrow protected baseline retained.
- Browser rendering, production integration, editorial quality and
  audiovisual equivalence remain unqualified.
- Next: explicitly versioned illustrated artwork integration,
  reusable semantic objects, richer environments and actual video review.
- No new paid inference or application Docker builds.

### Versioned Rough.js storybook integration

- Optional storybook artworkStyle: rough-illustration-v1.
- Existing storybook manifests retain their original rendering path.
- Deterministic Rough.js environmental artwork is integrated
  into the shared PsychologyStorybookV1 renderer.
- No channel-specific production fork or database migration.
- Focused qualification: 112 tests passed, including 26 new
  artwork tests and the protected 48-scene technical compilation.
- Full workspace typecheck, lint and Vitest regression passed.
- Native runtime and actual audiovisual qualification remain pending.
- Semantic props, richer environments, character expressiveness,
  camera framing and measured visual events remain pending.
- No new paid inference or publication authorization.

Development continuity requirement:
Before extending any capability, inspect the complete relevant
source files, callers, schemas, tests, authoring guidance and
production workflows. Reuse qualified components rather than
duplicate existing implementations. Preserve historical contracts
and protected technical production behavior.

### Authored narrative direction v1
Optional storybook direction adds title suppression, bounded actor framing,
and solo-scene phone/notebook/clock props revealed at an existing measured
character-action boundary. Legacy defaults and automatic provider schema are
retained. Comparison request retains previous narration and uses distinct
conversation, reflection and journey staging. Source regression passed;
actual native rendering, editorial quality and historical AV equality pending.

<!-- framepilot-4e-checkpoint -->

### 4E — Illustrated production checkpoint

Technical regression gate: PASS (typecheck, lint, Vitest and Python tests). Static integration references: present. Prior 4D.7 still-image qualification: five orientations rendered; body perspective and continuous animation remain limited. Prior 4D.6 private export: 3999 frames, 133.3 seconds, artifact hashes and decode passed, mastering -16.09 LUFS / -1.97 dBTP. These are retained qualification results, not a new long-form acceptance. Live creation, durable diagnostics, channel preferences and historical byte-identical reproduction are not certified by this gate. Editorial approval: false. Publication: HOLD. Native Studio and Worker; PostgreSQL only in Docker. No new paid inference. Review 4E evidence before local checkpoint commit.

<!-- /framepilot-4e-checkpoint -->
