# FP-061 / FP-059 closure decision — 2026-12-08

The maintainer explicitly authorized removal of requirements made unnecessary by the revised production approach. Both tasks are closed as scoped engineering implementations in [todo.md](../todo.md); FP-060 is resumed. Historical acceptance criteria and all failed/successful evidence remain intact. This is not a waiver of security, budget, publication review or production deployment requirements.

The [original closure record](https://github.com/sinariazi/framepilot/blob/4e2cc6a347f805e2ddabad93d94c57353215377b/docs/fp059-fp061-closure.md) remains immutable. No previous paid authorization or production approval is renewed by this document.

## FP-061 — implemented

The accepted architecture uses one explicitly selected, configured model per generation job: local Ollama by default, or an explicitly consented hosted selection with a bounded reservation. The earlier real provider qualification is historical, not authorization for new work. The approved roster and incremental feature-parity migration requirements are in [the current model policy](../todo.md#ai-direction-and-spending-policy). Broader model management and cost UI remain optional FP-062. Existing local scene proposals, narration corrections and choreography retain their configured local path. Preserve the generation and recovery engines and their behavioral tests.

Accepted evidence:

- Local-only workflow and approved historical exports qualified; no cloud dependency.
- Real hosted short Studio/Worker draft: four settled requests, exact deployed images, private isolated database, explicit consent and frozen selection (`a199c77`, `tmp/fp061-live-wfxktdq1`). Real representative eight-scene HTTP section also technically accepted (`tmp/fp061-benchmark-sSSg9M`); failed attempts and local Qwen3 limitations are retained. The benchmarks are not a controlled identical end-to-end speed/cost comparison; no invoice or quality claim.
- Strict structured generation, no unauthorized fallback, bounded journal, identity, error/cancellation/recovery behavior verified in existing source and application checks. New UI explicitly names configured local model, labels local/no API charge versus hosted/paid, shows availability/capability limitations, requires explicit recent rate-verification date and blocks submission when hosted is disabled.
- Latest host `be72d959646e781084bf1f5a681f05524a6750e5`: Prettier, workspace/E2E typecheck and lint, 57 focused tests, default-disabled and enabled browser tests both passed. The final script failed only at generated Next.js declaration cleanup (known imports and replacement standard comments); restore this generated change, do not rerun successful tests for it.
- Earlier core production build/live smoke is accepted. Latest Linux CI was running at review; no latest production image build or activation is claimed. FP-063 gates current exact build and controlled deployment; a discovered regression reopens the relevant task.

Removed as closure prerequisites: general model discovery/defaults, per-operation/automatic routing, additional paid benchmarks, full usage dashboard, verified free-quota options where none are established. These are optional enhancements, not claimed complete.

## FP-059 — implemented

The monolithic model request was replaced by a shared outline and independent, bounded episodes with durable per-stage checkpoints. The model no longer has to reason over the full film. The application assembles the measured local media and independent rendered episodes.

Accepted evidence:

- Real hosted generation/recovery: eight episodes, 64 scenes, 900 planned seconds, 201 historical requests, original USD 0.75 reservation cap, USD 0.43732992 reserved, USD 0.009654 reported settled estimate, one unknown USD 0.00208896 retained. `tmp/fp059-interrupted-preview-oqaI6BEY`. Billing not reconciled.
- Real measured film: 977.433333 seconds (16:17.43), 29,323 frames, 345 caption cues, independent episode rendering and complete decode, exact final media fingerprint. `9bd3d2a`, `tmp/fp059-full-preview-7CcqLrOQ`.
- Actual full-duration isolated Worker publication: same final video bytes, frozen manifest, atomic DB publication, rejected tampered receipt. `5097ee7`, `tmp/fp059-modular-export-a4lGedlK`.
- Recovery: offline full-ledger publication under distinct lease with rollback, duplicate and invalid-lease rejection (`e9b26d2`, `tmp/fp059-recovery-publication-G7JXJaRs`); active-job simulated hosted timeout recovery in real PostgreSQL (8/8 integration tests, 386 accepted records, both jobs completed on original attempt, cap preserved, no real external requests; `79d8d4e`, `tmp/fp059-active-recovery-F4YiZcVn`, independently inspected archive). Earlier real local cancellation/resumption and modular browser cancellation coverage retained. Real active-job hosted timeout and automatic post-crash paid recovery are not claimed qualified.
- Real visual-only chapter revision: 126.033333 seconds, unchanged measured audio/captions and original master, four packet actions. `6121b66`, `tmp/fp059-motion-pilot-metsBrF8`. Existing approved-revision and measured narration correction workflows remain the supported paths; a generalized chapter regeneration UI/cached render is not implemented.
- Later full regression at `832a000`: 1,452 tests passed, two opt-in skips, typecheck/lint and two real transport previews accepted.

Removed as engineering closure prerequisites: a new 15–20 minute generation/render, repeated full-documentary correction qualification using a separate fork, automatic paid post-crash continuation, and commercial approval of the diagnostic film. FP-064 retains optional specialized chapter regeneration and recovery improvements; ambiguous states still fail closed.

The real film received script and sampled visual review, including factual corrections, but not verified continuous complete-film listening or professional visual approval. **Every video still needs independent factual/editorial and continuous audiovisual review before distribution.** No release-ready claim for the existing film. FP-060 addresses presentation-like visuals and richer visual storytelling. FP-063 separately gates production activation of latest modular source and migrations 18–19.

## FP-060 — in progress

Preserve the accepted illustrated transport prototype, host `832a00095c027d7e91efadf560b1b4b0889a3ea7`, evidence `tmp/fp060-transport-preview-DHw9qcXM`: 228 focused tests, 1,452 regression tests (two opt-in skips), workspace/E2E typecheck/lint, two actual 544-frame / 18.1333-second exports (1920×1080 and 1080×1920), three caption-bound directional packets and original WAV/captions. Eight supplied stills show readable packet direction and state completion, but presentation-like whitespace and static ending remain. Full moving previews not provided here; no commercial quality claim. The next slice should create a reusable visual pack and expressive multi-action scene composition with short real sample qualification. Existing historical artifacts must remain intact.

## Remaining independent tasks

- FP-062: optional broader model management and usage reporting.
- FP-063: blocked pending explicit controlled private production activation, exact current image/security/build qualification and verified backup/migration/rollback. Latest changes are not live merely because source tasks are implemented.
- FP-064: optional specialized recovery and selective episode regeneration efficiency.
- FP-055: mandatory before public packaged distribution.

No new paid calls, production migration, deployment or video render authorized by this decision. No need to rerun already passed tests to fix generated declaration cleanup.
