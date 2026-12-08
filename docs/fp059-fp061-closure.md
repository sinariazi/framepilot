# FP-061 / FP-059 closure plan — 2026-12-08

The maintainer requires both tasks to close before further FP-060 implementation. Keep the original acceptance criteria and histories in [todo.md](../todo.md); this document is the current residual-work index, not a waiver or a new release authorization.

## FP-061 — close first

Verified: real local-only workflow; real hosted structured short draft (four settled requests) and representative eight-scene HTTP section; server-only credentials, explicit provider/price/budget consent, strict schema, durable provenance, bounded reservations, no automatic paid fallback; real Studio/Worker integration, historical exports, and the newer FP-059 ledger/recovery evidence. The real hosted draft and section were technically valid, not editorially approved.

Remaining required work:

1. Finish installed-model discovery and persistent explicit default/project/operation selection using the existing runtime/provider contracts. Never silently change a selected model mid-job. Keep local-only default. Do not advertise automatic hosted scene proposal, rewrite, choreography or multimodal review before implemented/qualified.
2. Finish capability/availability UI and fail-closed routing for each actually supported operation; expose measured technical qualification separately from connectivity, commercial quality and cost. Show reported usage, reserved amount and unknown costs without asserting invoice totals. The first UI correction in this commit adds configured model identity, paid/local labels, explicit price verification date and blank price fields, and hosted-disabled submission protection. This is not full discovery or routing.
3. Consolidate real matched-fixture model comparisons using the retained original benchmark artifacts; report missing metrics as unavailable (not zero), distinct attempts and evidence, timing, pacing, schema repair, continuity and editorial findings. Do not repeat paid requests solely to fill missing metrics; mark unsupported operations unqualified. If an indispensable real benchmark is missing, request a separate bounded authorization.
4. Verify the remaining selection/routing/default and consent behavior, relevant error and identity/cancellation boundaries, UI, build and source regressions. Document limits and setup. Close the task only when the original acceptance is met, or the maintainer explicitly approves a narrower scope.

## FP-059 — close second

Verified: eight independent chapters, 64 scenes, real hosted generation and detached recovery under the original $0.75 reservation cap (201 cumulative requests, $0.43732992 reserved, $0.009654 estimated settled usage, $0.00208896 unknown reservation retained); corrected measured media, actual 16:17.43 MP4 with 345 captions and independent episode rendering; actual full-duration isolated Worker publication, immutable export/receipt checks; offline recovered draft publication under a distinct queue lease; real PostgreSQL integration with simulated active-job timeout recovery, all 386 accepted records. Real in-process hosted timeout and automatic post-crash inference restart are not claimed qualified.

Remaining required work:

1. Perform continuous audiovisual review of the already-rendered full documentary (all eight chapters). Record narration clarity/pronunciation, caption synchronization, factual/semantic issues, continuity, visual meaning and pacing by chapter; distinguish private technical acceptance from release approval. A sampled still or 18-second preview does not qualify the full film.
2. Demonstrate section-local correction on a fork of the real measured project: keep the original approved revision/manifest/export unchanged, change only the target scene/section, preserve unrelated narration/caption/asset fingerprints, and verify measured timing and isolated replacement. Reuse accepted media; render only the changed short segment if necessary.
3. Finish focused recovery/cancellation and correction-isolation checks specific to the modular workflow where prior evidence does not cover them; do not repeat already qualified full renders or live requests. Preserve original caps, leases and checkpoint identity. Automatic post-crash paid recovery remains deferred/fail-closed unless made an explicit required scope decision; it must not be described as implemented.
4. Address actual blockers found in the complete-film review (meaningful visuals and factual/editorial issues, not generalized FP-060 polish). Report existing resource and quality measurements and remaining limitations. The existing visual-only TCP/TLS chapter pilot can be reviewed/reused without paid inference; no full re-render simply for another style comparison.
5. Close after the original acceptance passes. Latest source is not deployed; production migration/activation and public distribution are separately gated and require owner authorization. No automatic production changes.

## FP-060 — paused

The existing experimental single-scene prototype is accepted technically from the maintainer's 2026-12-08 terminal output, commit `832a00095c027d7e91efadf560b1b4b0889a3ea7`, evidence `tmp/fp060-transport-preview-DHw9qcXM`: 228 focused tests, 1,452 regression tests (two opt-in skips), workspace/E2E typecheck and lint, two real 544-frame / 18.1333-second exports (1920×1080 and 1080×1920), three caption-bound directional packets with identical timing and original WAV/captions. Production identities unchanged; zero new hosted requests and no synthesis. The eight uploaded stills show readable labeled packets, clear direction and persistent completion. They also show a presentation-like layout, excessive whitespace, especially portrait, and a static final hold. Full moving previews were not supplied in this turn. Do not claim commercial quality or full video review. Preserve the prototype; no new FP-060 implementation or renders until FP-061 and FP-059 close.

## Order and scope

FP-061 -> FP-059 -> FP-060. The original task statuses stay open because the missing acceptance work is real. This is not a request for permission to skip criteria. Reuse retained evidence; do not introduce new unrelated features or repeated qualification loops. Optional channel identities, visual packs and broader commercial styling remain FP-060; FP-055 remains mandatory before public distribution.
