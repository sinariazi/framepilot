# FP-059 — Long-form documentary generation

FP-059 is technically implemented under its
[scoped closure decision](fp059-fp061-closure.md). The latest restored
source passed all existing regression files and the workspace build.
Commercial editorial quality and new-model live qualification remain
separate. Use [the current model policy](../todo.md#ai-direction-and-spending-policy);
no legacy hosted call, fresh paid inference or deployment is authorized.

## Production architecture

The supported short-video generation path remains limited to 120 seconds.
The documentary path accepts English briefs of 900–1200 seconds,
partitioned into eight to ten sections, each at most 120 seconds, with
at most 80 scenes. Intermediate 121–899-second briefs are not enabled
by this generation policy. Existing hard scene/duration contracts remain
unchanged. Audio measurement, not requested duration, determines the
final playback duration.

The modular engine uses one bounded master outline with a title, thesis,
terminology and ordered distinct chapter objectives. Each independent
approximately two-minute episode receives compact context, validated scene
objectives, narration and visual instructions. It need not process an entire
film as one prompt. Stable IDs, ordering, duration and narrative consistency
are validated before deterministic assembly. Preserve all supported short
and long generation, editing and revision approval paths.

Existing core functions:

- `planModularDocumentary`, `modularPlanFromOutline` and
  `modularEpisodeInput`: immutable plan, explicit outline reuse with a
  distinct run identity, and per-episode input.
- `initializeModularProduction`, `runLocalModularEpisode` and
  `runLocalModularDocumentary`: private independent episode scheduling,
  immutable stage checkpoints and bounded attempts.
- `runHostedModularDocumentary` and `runFreshHostedModularDocumentary`:
  shared documentary-wide authorization/ledger, outline and episode
  reservations under one cap, exclusive session history, execution fence
  and independent chapter scheduling under the job's explicit approved
  model and Gateway routing identity.
- Existing measured media preparation, frozen manifests, independent
  Remotion episode exports, FFmpeg assembly and Worker publication:
  exact frame/audio/caption timing, provenance and approved revision
  isolation. Keep local Kokoro and caption alignment.

## Persistence and recovery

The original short/section-based and micro-documentary checkpoint paths
remain supported under their recorded scope. Preserve the exact brief,
revision/edit version, model/prompt/policy identity and local digest where
applicable. Do not reuse a checkpoint under a different model or edit
version. Retain all accepted stages; regenerate only failed or explicitly
revised work. Preserve measured speech and approved exports.

Modular generation records are append-only under migration 18. Records
bind the current job, lease, immutable input, revision/edit version, master
plan and preceding episode stages. The Worker awaits persistence before
another request. A failed write or stale fence stops execution; it cannot
renew spending. Final publication independently reconstructs all complete
episodes within the leased transaction and rejects incomplete/divergent
assemblies. The master draft is published only on complete validation.

Detached episode attempts are bounded; isolated domain failures must not
discard completed chapters. Fresh hosted outline requests and bounded
repairs count against the same cumulative cap as chapter requests.
Maintain one exclusive private writer and immutable session start, usage
and outcome records. Preserve exact rates, reservations, accepted work and
original cap across eligible recovery. A cancellation or unknown charge
may still be billable; never equate uncertainty with zero.

The opt-in active-job recorded-timeout recovery is narrowly scoped to
fully recorded timeout reservations with the original lease, plan, identity
and cap. Other unknown outcomes, lost fences, unsealed history and
persistence failures fail closed. No general automatic post-crash or
cross-job paid resumption is qualified. Migration 19 adds immutable recovery
claims; offline complete-ledger replay and publication use distinct leases
and exact evidence without additional inference. Never replay a historical
paid job under another model or create a fresh cap to bypass retained usage.

## Qualification and activation boundary

The implementation retains the existing gated Studio and Worker
modular routing, including its feature flags for hosted generation,
calibrated pacing and modular execution. Do not change those flags or
submit legacy hosted jobs. Approved-model routes use mock qualification for
application fences, durable reservations, independent episode attempts,
checkpoint recovery, historical readback, cancellation and atomic
publication. Live activation requires the separate FP-063 authorization,
exact image and migration rehearsal, backup/rollback and security gates.

Accepted engineering evidence includes a real eight-episode, 64-scene
documentary, 900 planned seconds, measured 977.433333 seconds, 29,323 frames
and 345 caption cues. Independent episode renders and exact full Worker
export were verified in isolated production-like scope. Offline recovered
publication and simulated active-job recovery retained the original budget
and historical evidence. See [closure decision](fp059-fp061-closure.md) for
specific commits, local evidence paths and limitations.

The restored source regression baseline is 172 test files, 1,841 tests
passed, two existing skips and zero failures. Mock regressions are not a
new live-model or production qualification. FP-060 handles visual quality;
FP-064 retains optional specialized chapter regeneration/cache and
post-crash recovery improvements. Every final video requires independent
factual review, complete audiovisual playback, rights and editorial
approval before distribution.

## Historical records

The [immutable original documentary guide](https://github.com/sinariazi/framepilot/blob/4e2cc6a347f805e2ddabad93d94c57353215377b/docs/documentary-generation.md)
and [historical tracker](https://github.com/sinariazi/framepilot/blob/4e2cc6a347f805e2ddabad93d94c57353215377b/todo.md) preserve all previous
implementation slices, actual provider experiments, run commands, exact
image/security dispositions, test results, hashes, budgets and recovery
evidence. Consult them to recover evidence or understand earlier design
decisions, not to choose new models or execute expired authorizations.

## Technical hybrid authoring (current first-film path)

The accepted technical artwork route uses the existing bounded section generator, not the older modular visual grammar. The latter requires one fixed identity for its stage checkpoints and remains unchanged. The marked GPT-5 technical route now reuses the FP-059 micro-scene word allocation and single-narration edit request, plus the existing standard-artwork one-scene planner and continuity checks. Hosted authoring establishes the outline and chapter narration; routine pacing repairs and scene plans use verified local Gemma first, with individual hosted escalation only within the already authorized job. Accepted visual stages and pacing edits enter the existing private journal before continuing; complete chapters remain database checkpoints, and exact section assembly stays deterministic. Hybrid identity and per-scene provenance are explicit. This is not a claim that the ordinary hosted route can recover a terminal job from partial stages. Existing modular recovery and historical artifacts are not changed. Do not reopen generic provider qualification or automatically restart the failed documentary.


### Same-revision hosted hybrid recovery (implementation pending qualification)

The normal Studio retry with a fresh explicitly bounded GPT-5 grant now derives an immutable `technicalRecoverySourceJobId` from the failed current workflow job. The calibrated technical brief, edit version, provider, upstream and original local model digest must match. Before a new hosted journal or request, the Worker reads the private terminal predecessor journal lineage, rejects unknown/unsettled usage, validates each predecessor receipt/digest, and compares its latest checkpoint to the database. Accepted outline and complete chapters resume through `generateDocumentaryDraft`; the current chapter replays its validated raw script, ordered pacing repairs, paced script and visual prefix using the original semantic and continuity checks. The new job journal records the prior source digest and cumulative source usage; new usage is tracked under its separate explicit grant, never recharged or silently refunded. Missing journals, changed identity or mismatched checkpoints fail closed and need operator inspection. The existing first-film budget helper remains the aggregate reservation gate. No new engine or migration; cross-provider and micro/modular recovery contracts remain separate. Source and offline tests are committed; real source-journal parsing, tests, activation and live authoring are not yet qualified.


### Adaptive technical hybrid narration repair (source; qualification pending)

The hybrid path still selects pacing repairs against the existing equal allocations when a chapter lies outside its total word range. For a selected scene, it now reuses the bounded adaptive micro budget with every other current scene treated as fixed, if one edit can bring the chapter into range. If several scenes still require editing and this range is infeasible, the ordinary equal allocation applies. The calibrated chapter target, final section validator, proportional scene durations and measured audio gate remain unchanged. Replay accepts historical equal-budget repairs or validates newer adaptive repairs against the deterministically reconstructed chapter; no raw script or accepted-stage journal is altered. Actual first-film evidence at `backups/sot-pacing-diagnostic-rjVey7` shows 263 words across the other seven final-chapter scenes, one 123-word outlier, and rejected 68- and 43-word corrections against the former 34–41 allocation. The existing adaptive policy produces a bounded 24–54 range for this edit; 306 words from a 43-word correction would fit the unchanged 113-second chapter. The rejected prose itself was not persisted and is not fabricated or retroactively accepted. Tests cover count feasibility and adaptive repair replay; live recovery and editorial review still pending. Aggregate ceiling remains USD 4; remaining conservative grant USD 0.86.
