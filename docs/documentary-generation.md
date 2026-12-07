# FP-059 — Long-form documentary generation

## First integrated implementation

The existing short-video generator remains limited to 120 seconds.
The documentary path accepts English briefs of 900–1200 seconds.
It partitions the requested duration exactly across eight to ten
sections, with no section over 120 seconds and at most 80 scenes.
Intermediate durations of 121–899 seconds and durations above
1200 seconds are not enabled in the initial generation workflow.
Existing 120-scene and 30-minute hard contracts are unchanged.

A bounded structured outline contains the documentary title, thesis,
terminology and ordered distinct section objectives. Each section
reuses the existing script and visual generation/validation path.
It receives the global outline, current section objective and up to
600 characters of the preceding section's closing narration, not
every previously generated scene. Structured output schemas remain
enabled; the documentary path does not duplicate them as prompt
text. Each section request uses a 12,288-token context, at most
4,096 output tokens, non-reasoning mode and the existing bounded
repair behavior. The outline uses at most 2,048 output tokens.
No paid provider, new dependency or database migration is required.

The compiler validates matching narration, stable order, unique
narration and section durations before assembly. Final scene IDs
are allocated deterministically by section and position. The
existing editable storyboard, review and immutable approval flow
remain authoritative. Audio measurement still determines final
duration. Estimated narration length and visual fidelity are not
guaranteed by the duration partition.

## Recovery and metrics

The production worker saves the outline and each complete validated
section in the existing workflow generation_result field under the
current queue lease and draft edit-version fence. Checkpoints are
limited to 2 MiB. The draft's storyboard is not published until all
sections pass and the existing generation completion transaction
succeeds. Restart/retry can reuse completed sections only if the
brief, prompt version, model name and installed model digest match.
Partial sections may be regenerated. A changed revision edit version
does not reuse the previous checkpoint. The final completion replaces
the checkpoint with the review draft and documentary metadata.

The CLI supports documentary generation but retains its existing
new-run-only behavior; durable checkpoint recovery is the Studio
worker path. The result records section wall time, accepted-stage
metrics and attempts, outline metrics, estimated spoken words and
stable scene IDs. Provider metrics for failed requests or discarded
repairs are not all available; do not interpret accepted-stage
token totals as total inference consumption.

## Remaining qualification

Source tests, actual Qwen generation, checkpoint recovery against
private PostgreSQL, measured audio duration, visual semantic fidelity,
section-level correction and full documentary rendering/publication
are unqualified. Existing scene-level editing and immutable approval
remain in place. Selective choreography throughput, factual review,
active cancellation and listening require live qualification.
No production deployment.

## Actual generation and recovery qualification

Run `scripts/fp059-generation-qualification.py` on the qualified
Apple Silicon host after source verification. It uses a fresh private
PostgreSQL database, the real production generation handler, a
900-second technical documentary brief, actual Qwen3:4b inference,
and the existing durable queue. It requests cancellation after at
least one complete section is persisted, then submits a fresh job
against the same draft and checks all retained scene content,
64 stable scene IDs, exact planned duration, script/scene agreement
and isolated fixture approval. Evidence includes a saved checkpoint,
final draft, script, storyboard, model/section metrics and visual
inventory. Any interrupted generation result is retained privately
for diagnosis. Production fingerprints, fixture cleanup, model
release and source integrity are verified. No speech synthesis,
actual measured video duration, native rendering or publication is
certified by this harness. Timing of cancellation relative to an
active HTTP inference is not asserted.

## First live generation attempt and recovery continuation

At `38dc3a6`, 1,175 regression tests across 109 files, 77 focused
tests, workspace/E2E typecheck and lint passed. Formatting was
corrected and verified at `f0352f4`. Actual Qwen generated the
outline and first section, the job was cancelled, and a fresh job
retained the first section and persisted the second. The accepted
section wall times were 138,017 and 85,361 ms. The resumed job
then failed before persisting a third section. Its underlying
cause was not captured; the ABORTED script error was from the
intentional cancellation of the first job.

Evidence: `tmp/fp059-generation-ol7lmynm`; manifest SHA-256
`9564ac0a0bf6e23af2280d282f4b5ca4057694d111c6be58c1e4b91a76d05a7e`.
The qualification harness can now restore a checksum-verified
interrupted checkpoint into a new private fixture through the
normal leased checkpoint writer, then submit a fresh generation
job. The production worker still validates the checkpoint against
the exact brief, prompt, model and digest. A restored fixture is
not a new live cancellation test; the first attempt already
exercised actual cancellation and resumption. Bounded failure
and queue diagnostics are emitted. No generation prompt or
acceptance rule changes. No production deployment.

## Documentary script repair before visual inference

At `964d286`, formatting, typecheck, lint and all 1,175 tests passed.
The two retained sections were restored, but the third candidate
failed the combined narration consistency/duplicate check. The
old diagnostic does not establish which segment conflicted.
The model was released and production remained unchanged.
Evidence: `tmp/fp059-generation-h_f4to_9`; manifest SHA-256
`5581c000e44104ecf85298ce5d8639f5117fdd430f114536d610f65d5ef6d1c7`.

Distinct normalized narration is now checked within the existing
script-stage validator, before any visual generation. The original
one-repair limit is retained. Repair feedback identifies conflicting
section and segment positions without quoting rejected model output.
The documentary script prompt replaces the standalone opening and
conclusion instruction with continuity guidance and bounded prior
headings. Final assembly still validates all accepted sections and
script/storyboard agreement, with distinct diagnostics for mismatches.
The existing short-video path is unchanged unless a caller opts in
with a script validation callback. Repeated duplicates fail closed.
The original outline/checkpoint prompt version remains compatible;
new sections record the separate distinct-narration-1.1.0 policy,
while old sections remain unchanged and are reported as original.
Actual inference and final documentary acceptance remain pending.

## Actual documentary generation and recovery accepted

At `cab6ccc14cb6247385ad72d256ba1c8b6226d206`, all 54 focused
and 1,179 regression tests across 109 files passed, together with
workspace/E2E typecheck and lint. The actual worker restored two
previously validated sections and generated sections three through
eight using Qwen3:4b. The fresh private PostgreSQL fixture published
the complete draft and accepted fixture approval. All six live
qualification gates passed, including cleanup, model release and
unchanged production/source state. The latest resumed job completed
in 1,164,402 ms; prior retained sections took 138,017 and 85,361 ms.
These are wall times, not total inference consumption across failed
attempts. The storyboard contains 64 scenes and a planned duration
of 900 seconds: 49 diagrams (six semantic flow scenes) and 15
typography scenes. Actual measured narration duration, semantic
visual fidelity, factual review and native export are not certified.

Evidence: `tmp/fp059-generation-2dy9ksvm`; manifest SHA-256
`59d3c327d55b02eef0bb7ab6ef468b0050d6a87629933af3326aac46d797bbb1`.
The single reported Prettier diagnostic in documentary.test.ts was
corrected without changing behavior or assertions. Final local
formatting verification remains pending. Preserve the completed
script, storyboard and draft for review and subsequent isolated
media qualification; do not repeat expensive generation just to
verify formatting. No production deployment or publication.

## Editorial rejection and section-scoped policy 2.0.0

The final formatting check and retained evidence verification passed
at `e13c49a`. Independent review of the uploaded files verified all
11 evidence checksums, identical production snapshots and exact
script/storyboard agreement with the published draft. The draft is
technically valid but editorially rejected: 2,418 words imply 1,209
seconds of narration at the planning rate, versus 900 planned.
Sections one and two repeat the same eight headings; sections three
and eight largely repeat the overview. Unsupported 90 percent and
throughput claims, misleading HTTP/transport/TLS and queue language,
and inaccurate diagram connectivity require review. Of 49 diagrams,
43 are legacy and six semantic (all in section four); 47 are vertical
in landscape. One queue diagram contains malformed long digit labels.
The original evidence remains immutable; do not render it for release.

Policy 2.0.0 passes the individual section heading and objective as
the actual short-form brief topic, removes the full outline and
previous verbatim narration from each section context, and retains
bounded prior headings and neighboring section titles. A hard
script-stage gate uses the existing preferred word range and rejects
repeated heading patterns covering at least half of any earlier
section. Exact narration duplicates still fail. These are bounded
heuristics, not semantic or factual verification. Documentary visual
requests use only the semantic diagram variant when choosing diagrams,
and reject legacy outputs, long labels, digit runs and common leaked
metadata patterns. Other supported scene types remain available.
The prompt prefers landscape horizontal and meaningful comparisons or
whiteboards; visual variety and direction are not guaranteed.

The documentary prompt version changes, so previous checkpoints are
not eligible for continuation under the new policy. A fresh private
qualification is necessary; the prior generation and recovery result
remains accepted as technical evidence. The short-form path retains
its original behavior. No dependencies, migrations or deployment.

## Policy 2.0.0 source qualification and resource block

At `724f8dc`, workspace/E2E typecheck and lint, 56 focused tests
and 1,181 regression tests across 109 files passed. The two exact
Prettier diagnostics were corrected without changing runtime behavior.
Final formatting verification remains pending.

Fresh live generation stopped before fixture creation or inference:
30.20 GiB disk, 67 percent free memory and 6,438.94 MiB swap exceeded
the existing 6,144 MiB swap limit. The terminal wrapper then selected
an old evidence directory because no new directory existed. Uploaded
outcome, draft and evidence manifest still identify the previous
qualification at `cab6ccc` and policy 1.0.0. They are not new evidence.
Keep the resource threshold unchanged; use the evidence directory
reported by the current invocation, not the latest existing directory.
No new live policy result, media preparation or deployment occurred.

## Policy 2.0.0 live failure and bounded script recovery

At `792143e`, formatting passed and the post-restart resource
preflight succeeded (38.72 GiB available disk, 51 percent free
memory, zero swap). Actual Qwen generated the outline and first
section (67,322 ms; six semantic diagrams and two typography scenes).
The first job was intentionally cancelled. The resumed job failed
in script generation after two attempts with SCHEMA_INVALID;
its rejected candidates and specific rejection reasons were not
retained. All seven uploaded evidence checksums were independently
verified; before/after production fingerprints were byte-identical
and both checkpoint payloads were equal.

Evidence: `tmp/fp059-generation-zuu42yr9`; manifest SHA-256
`a381f62d214b638654014b5a5a1fa554d52065a6816267ff23ec3318d65086b7`.
The retained section is a technical checkpoint only: an unsupported
latency claim and incorrect semantic object kinds prevent editorial
acceptance. Completing this technical recovery will not certify
factual accuracy or publication readiness.

Documentary script generation now records each rejected attempt
with section, stage, attempt, error code and bounded validation
feedback. No rejected model payload is logged. After the ordinary
two attempts, a third and final script attempt is allowed for
repairable validation/JSON errors, using thinking mode with 8,192
output tokens and 12,288 context tokens. Initial requests and visual
repair budgets are unchanged. Non-repairable failures and
cancellation still stop immediately. Accepted-stage metadata allows
three script attempts. Existing 2.0.0 checkpoints remain compatible
because the initial prompt and acceptance policy are unchanged.
The old policy 1.0.0 remains incompatible. No deployment.

## Latest local baseline and provider-selection priority

At `35ec97b`, formatting, workspace/E2E typecheck, lint, 57 focused
and all 1,182 regression tests across 109 files passed. Resource
preflight succeeded (35.69 GiB disk, 66 percent free memory,
1,924.19 MiB swap). The restored section-one checkpoint was retained;
section two was accepted after a pacing repair (initial 299 words,
required 179–256). Section three failed at 329 words and then at
255 words against a maximum of 254 (minimum 177); the final
thinking-mode attempt timed out. Two sections remain saved, with
wall times of 67,322 and 87,513 ms. The host verified all eight
new evidence checksums, prior evidence, model release, fixture
cleanup and production/source preservation. The final fetch found
remote main had advanced to `e4b1014`; the wrapper stopped at the
exact remote-HEAD guard rather than reporting its final banner.

Evidence: `tmp/fp059-generation-p7fzre9t`; manifest SHA-256
`5c90eed2e7384b0ca3df5a425a48c5ed280d2af08b0d99b0988bd0794006667a`.
The current terminal log establishes these results; the eight raw
evidence files were not independently supplied for this run.
No measured audio, native video or editorial acceptance.

FP-061 now precedes full FP-059 live qualification. Use the existing
AI provider interface, explicitly selected local or hosted model,
bounded cost authorization and versioned provenance. Preserve all
local checkpoints and rejected material. Compare representative
pacing and semantic failures on bounded fixtures before a complete
new documentary; do not repeat full Qwen3:4b runs solely to force
a pass. Consider a meaning-preserving narrow pacing repair for
near-boundary errors rather than escalating the whole script to
reasoning mode. A different model starts a new generation run,
not a silently mixed-model continuation of the retained checkpoint.
No paid call or deployment authorized by this record.

## Post-FP-061 narration calibration

FP-059 resumed after accepted FP-061 minimal provider vertical slice. First slice adds `scripts/fp059-postcutover.py` with exact migration-17 active/retained production fingerprint and accepted cutover/live manifest checks; no migration-12 helper reuse. Adds `scripts/fp059-narration-calibration.py` for actual native Kokoro af_sarah speed 1 English speech on eight retained representative-section training scenes and three distinct retained live-smoke holdout scenes. Use immutable source hashes, actual PCM sample counts, non-silent checks, production word segmentation (Intl.Segmenter), measured weighted words/minute, holdout baseline-vs-candidate aggregate and mean absolute scene errors, 250 ms planned pauses, model/voice/adapter hashes and four arithmetic/invalid-input self-tests. Holdout is independent of fitting but small and same topic family; no universal speed or publication claim. No automatic runtime policy change; candidate only proposed if both holdout errors improve and aggregate error <=10%. Actual measurement and source tests pending locally. Zero new language-model/hosted requests; production services/data untouched; no rebuild. Existing FP-059 checkpoints remain untouched.

Run `python3 -B scripts/fp059-narration-calibration.py --measure-local-speech` on the qualified host with FramePilot idle. The current slice measures speech only; the illustrative 900-second word budget excludes planned inter-scene pauses, not render rounding, and is not installed into generation prompts. Keep raw WAVs and all evidence locally; upload the report, provenance, outcome, manifests and before/after fingerprints for review. A failed holdout criterion is a valid measurement result, not a successful calibration policy. A later slice must integrate a versioned voice/speed-specific profile and qualify actual documentary timing and visual semantics before publication.

## Calibrated documentary pacing profile

Calibration accepted at `f6ea7c7`: `tmp/fp059-calibration-6qfec42v`, manifest `9288e882d6de6191a33ecfa46e4bf605a9232c6b999d4270988f0fa3f72371c5`, ZIP `63b10092720a21182ba3192d7cfdf7356f7cf46f46f5923e617aa78ff7d74b80`. All 17 uploaded files verified; 39 manifest entries checked locally (22 raw speech/request files omitted from review ZIP). 25 regression and four calibration tests passed. 8 training and 3 holdout samples; 162.22523884841604 WPM, holdout aggregate error 2.655% versus 38.018%, mean absolute scene error 0.348s versus 2.938s. No production changes or paid requests. Added opt-in `kokoro-af-sarah-en-us-1.0-fp059-v1` planning profile with evidence/model/voice/adapter hashes, +/-10% per-section word tolerance, all inter-section pauses, matching prompt/validation/duration estimates, checkpoint identity and final provenance. Existing default and legacy checkpoints retain 120 WPM; a calibrated checkpoint cannot resume without exact selection. Historical detached recovered-visual qualification remains legacy-only. No Studio/Worker activation yet; profile identity must be validated against actual media settings/fingerprints before activation. Test source added; local formatting and regression verification pending. No new hosted authorization.

Added deterministic hosted Gateway coverage for both legacy and calibrated 64-scene documentaries with 73 intercepted mock requests each; explicit unknown-profile rejection before inference, calibration budget rounding assertions and exported profile identity. No network or paid inference required. The exact per-section rounded target at 900 seconds is 2,389 words versus the single aggregate estimate of 2,391. Local validation remains pending.

## Calibrated speech identity enforcement

Pacing source qualification at `16ae8b10e7582b6626e678f47a94cf79e793b4e1` accepted from terminal transcript: 38 focused tests, 1,240/1,240 regression tests across 113 files, typecheck/lint/format passed, 39 calibration manifest checks and identical production fingerprints reported, no new hosted requests. Evidence `tmp/fp059-pacing-wbloqmI8`, reported manifest `226c9e2f35ceb27502c2939c234a8a83aec33000cf5bf249733d437640b1d239`, reported ZIP `ee9237414ca26fc86b575b8043c5ed188daed921e0ba3eea7f23da074605c799`; ZIP not independently reviewed in this turn. Next slice corrects calibrated hosted provenance length (81 exceeded storage limit 80) using compact `fp059-pacing-v1` marker while preserving full result/checkpoint profile. Adds Worker guards for initial and branded media preparation and narration regeneration: exact voice/language/speed/provider, actual model/voice/Python adapter SHA-256 checks before synthesis or cache consumption and again before publication; retained marker binds forked revisions, original result metadata must match. Legacy unmarked paths unchanged. Unit tests cover real storage provenance limit, missing/mismatched profile, voice/speed/provider/language, changed and unavailable files, cancellation. Model hashes alone do not prove native vs container speech runtime equivalence; still require container holdout and full audiovisual qualification. No production activation, rebuild, migration or new paid requests. Durable explicit generation-job selection and Studio/Worker activation remain next.

## Durable documentary pacing selection

Speech identity accepted at `1416eae9aa447427734aa672313bcdd8b83ae281`: evidence `tmp/fp059-speech-identity-lNR1Kzco`, manifest `fead70d927fe7354a862ab4f754fe1e56cd3ee13222f147e984e8cfb1bf52924`, ZIP `9693bfdc371312cc8be600df26250fc5c2d7a7802169c340ec0f33f27ab832cf`. All six files independently verified and production snapshots byte-identical. 64 focused, 1,261 full tests across 114 files; typecheck/lint/format passed; actual local fingerprints verified; local/hosted provenance 40/62 characters. Added optional shared `pacingProfileId` on generation submission/job/readback (existing JSON, no migration), explicit documentary-only Studio opt-in with consent reset, storage brief validation and checkpoint selection match, local and hosted Worker propagation and preflight requiring `FRAMEPILOT_ENABLE_CALIBRATED_PACING=1` plus matching speech hashes before inference. Hosted journal records selected profile, old jobs unchanged. No production enablement, no new requests. Source qualification pending; API/browser/DB integration and container holdout must be qualified before activation. Existing local checkpoints reject a changed profile; hosted runs remain fresh and separately budgeted.

## Linux Worker speech holdout

Durable pacing source qualification accepted at `b41680c637e08c6b3279ad708e1c1dedf9859d87`: evidence `tmp/fp059-durable-pacing-xsmYZGFv`, manifest `6d532319ee1edaf5f34314665e9342b9d09d691450cab2363120fb1001acafef`, ZIP `33256da68d6ef4aac404b389b01f58030e186ae7749410b14fa97f6c9ec00ec3`. Five files independently verified and production snapshots byte-identical; 127 focused, 1,270 full tests across 114 files, typecheck/lint/format passed. Added `scripts/fp059-container-holdout.py`: actual KokoroSpeechProvider in disposable exact deployed FP-061 Worker image, no network, read-only root and two read-only speech-model mounts, no credentials/database/media mounts, three immutable native holdout scenes, before/after model and speech runtime fingerprints and independent PCM measurements. Gate: aggregate native/container delta <=3%, each scene <=max(0.5s,5% native), calibrated aggregate prediction error <=10%, both error metrics improve versus 120 WPM. No refit on holdout. This is limited speech timing qualification for the existing deployed image, not new source image qualification, byte-identical audio requirement or universal runtime equivalence. No hosted calls or production activation. A separate current-source candidate image and browser/DB/Worker qualification remain necessary.

Run `python3 -B scripts/fp059-container-holdout.py --measure-container-holdout` with FramePilot idle. Preserve native audio and all existing evidence. The test uses no new language-model requests. If the measured gate fails, retain the result and keep calibrated pacing disabled; do not tune the profile on these holdout scenes.

### Linux speech holdout recovery

Linux holdout first attempt at `da4031f7289853da5b1e9f5fb740affbc92cf0eb` failed in KokoroSpeechProvider with `SYNTHESIS_FAILED`, process exit 1, no OOM. Evidence `tmp/fp059-container-holdout-i9ohi42b`, manifest `5217c0a1292938efa077277339e57a3347366796f4a7de5810dc8fbf67242772`, ZIP `f3436a6d3025500ee6ce0f27affc39730390b16a7383c2d5f575e962ee7673a9`; six files independently verified and production snapshots identical. Isolation/cleanup/source evidence passed; no actual speech measurements or timing acceptance, no new hosted requests. The production adapter suppresses Python exception details, so root cause remains unknown. Retry with same exact deployed image, no network/credentials/DB/media, nonroot, caps dropped, two read-only model mounts, same 2 GiB and CPU limit, but disposable writable container layer/default image HOME and normal container /tmp instead of the stricter read-only root, HOME=/tmp and 128 MiB tmpfs. This matches production's writable filesystem behavior more closely; the changes do not isolate a single causal variable. Bind the failed evidence. If actual adapter synthesis fails, run the exact Python adapter main() directly once for the failing synthetic scene within that same isolated container to retain bounded diagnostic stdout/stderr/exit status. Diagnostic success is not a pass; actual Node adapter still must complete all three scenes, same prior timing thresholds and unchanged fingerprints. No production source/image changes, no rebuild, migration or activation. Keep calibrated pacing disabled.

## Calibrated browser-to-database integration

Linux speech holdout accepted at `1b257ad77aba78b56643b70afa7bf5b66b394f98`: evidence `tmp/fp059-container-holdout-wn_zy_dg`, manifest `afbba9b66801fa845170b7b62bc3fb167db154a473c126b477d066c8d89a71e6`, ZIP `0f03eb353e686e26656de0dca92764a6c365804cf7deab9039a506cb06f7412f`. Nine uploaded files independently verified, 12 manifest entries verified locally (three WAVs omitted from review ZIP). All three PCM frame counts match native exactly (200416/172800/171232 at 24 kHz); 23.1853333333 seconds including pauses, zero aggregate drift, calibrated error 2.65514% vs 38.01829%, mean scene error 0.347756 vs 2.938222 seconds. No WAV byte identity; no refit. Exact deployed Worker speech runtime fingerprint `d1ca8b11bee29cb45311d324cd797028f8b95cfad9a04603aadf706ec99a2753`; all six checks passed, production snapshots identical, no new model requests. First failure causal variable remains unknown. Added private current-source Studio/DB/Worker integration harness reusing the qualified fixture pattern: actual browser opt-in, hosted consent reset and local selection, real migration-17 disposable DB, real Worker handler with global fetch fully intercepted (17 synthetic Ollama chats plus discovery; no real model request), nine persisted checkpoints observed, exact 64-scene/900s planned storyboard, final profile and provenance, browser reload. No media synthesis/render, editorial approval, new image qualification or production activation. Test source execution pending locally.

Run `python3 -B scripts/fp059-pacing-integration-qualification.py --simulate-local-documentary` with production idle. The integration uses a synthetic local transport and native source processes, not the compiled candidate image. Hosted generation remains disabled. No new spend authorization.

### Private integration fixture recovery

First native integration attempt at `0148ff4d204b8e265705ecf3bccbebcf671949c8` did not pass. Evidence `tmp/fp059-pacing-integration-ylps4sxf`, manifest `aaaa87c902bdfbf7d727c87ded6963b789d44346ceb1b29a8a9cdd3e4578de84`, ZIP `699f73f6e2b6aaeed24c4943c7c5e67d112fd58363ef7d1f46f71310cc64afe4`; all 11 files independently verified and production snapshots identical. 122 focused tests/typecheck/lint/format passed; browser submission and queued database profile persisted, actual Worker saved outline checkpoint (0/8). First script mock returned UNAVAILABLE after fixture assertion. Source review confirms documentary sectionProvider emits one-based sectionIndex, whereas the mock incorrectly used it as zero-based for expected request/checkpoint counts. Corrected mock indexing and added context profile/count assertions, bounded transport assertion stack diagnostics before Ollama error translation, and terminal state preservation on failure. Retry binds failed evidence, uses same simulated transport and fresh private DB, no production application logic changes, no inference or deployment. Precise subsequent runtime behavior remains to be verified locally.

## Documentary narration correction safeguards

Native calibrated integration accepted at `f63ad468de178d75c5c931bc02bf65d917f25d3d`: `tmp/fp059-pacing-integration-hl_v0_uc`, manifest `cbc636d7d5de71145726a19e4f19e2e237135c4c394905d94b1de6bd3b31edc4`, ZIP `3b1d2f87b8c9b52fb78c922bdad8442d59299fc44dd07c9520684b222269f8ea`; 17/17 archived files independently checked, eight gates passed, 122 focused regressions, typecheck/lint/format passed. One actual browser submission and reload, zero reported browser errors; isolated migration-17 DB and real native Worker completed attempt 1/3, progress 100, nine persisted checkpoints, 17 synthetic chats/11 synthetic discoveries, 64 scenes/900 planned seconds, 2,368 words, full pacing metadata and matching persisted storyboard, production snapshots identical. No actual model requests, audio/render, editorial approval or candidate image qualification. Next source slice adds documentary-only lexical anchor guard for measured-duration narration proposals: exact ordered explicit numerical expressions and selected qualifiers/number words/unit words, version `narration-rewrite-1.2.0/fp059-anchors-v1`, reject changed markers before candidate ranking, bounded categorical diagnostics, original two-call ceiling and review/approval/remeasurement unchanged. Shared validator also enforced at durable publication and acceptance using brief duration; legacy short-form correction unchanged, older unguarded documentary correction proposals need regeneration or manual editing. This is conservative lexical validation only (false positives and missed meaning changes possible), not semantic equivalence or measured timing improvement. Source tests pending locally. No new spend or production activation.

## Versioned documentary visual planning

Narration correction source qualification accepted at `c2fa12de83040a600fb45199834cd701ad4d71d5`: evidence `tmp/fp059-rewrite-anchors-7Y5o9wPi`, manifest `fb45fcf92b2c1cc798b175d8f9208ac27332307886ff038eb24df0bbfaed095c`, ZIP `96ebe07e8b65599a4ac75e367c2cdef359d33749b6a1590f7c0ce2d4c36bf3e7`; five files independently verified, 158 focused and 1,287 full tests/115 files, typecheck/lint/format passed, production snapshots identical, zero model requests. No semantic equivalence or measured improvement qualification. New fresh documentary visual policy `fp059-visual-v1`: hosted property-only generation selects comparison/diagram/whiteboard from actual spoken lexical cues rather than global topic nouns or forced fallback sequences; typography when no supported intent is detected. Local batch and hosted property paths reject orientation mismatches, repeated node/side/step labels, flow without an edge or explicit narrated directional transfer cue, within existing repair limits. Policy identity persists in new checkpoints and final compact provenance (62+16=78 characters maximum hosted calibrated); old checkpoints retain their original selection/validation policy, no migration. Restore validates new-policy completed sections; hosted checks deterministic types. Persist visual type counts, flow count, longest same-type run and explicit unreviewed status for later editorial evaluation. Lexical cues are deliberately narrow, can miss legitimate transfers and can misclassify unrelated clauses; not factual verification, visual layout fit, animation quality or semantic direction certification. New all-text hosted fixture deliberately has no representable cue and is not editorially accepted. No added baseline inference calls or new spend authorization. Source tests pending locally; meaningful real content and visual rendering qualification remain required.

Added mixed property-only regression (actual generator with intercepted transport: one script plus three visual calls selecting diagram/comparison/whiteboard), explicit negated-transfer cue filter, and per-scene orientation/reveal or flow example selection for documentary diagrams. This reduces misleading example priming and avoids a new inference stage. Negation handling is a conservative clause-level heuristic, not language understanding. Existing legacy example/prompt path preserved. All new cases remain pending local execution.

### Visual policy fixture type correction

Visual policy source qualification at `f4cec6c217ec3a440468a54b858da7da2e326845` was not accepted: evidence `tmp/fp059-visual-policy-DpGKdz1M`, manifest `8da118720c53ffdc637e1d7a29716cfe110211b9b0fe4f2ecd8764250371b8cc`, ZIP `bb81f19fafd2242dbf6529c27427c6faf7346a95f136828d024e3717c868fa46`. All five files independently verified; production fingerprints identical. 203 focused and 1,309 full tests across 116 files passed; TypeScript rejected widened numeric format fixtures and an unsupported square format in `documentary-visual-policy.test.ts`. ESLint and final formatting gate were not reached. Correct fixtures by parsing through shared FormatSchema, assert both valid orientations in both directions, and add an explicit schema rejection case for square dimensions. Runtime policy, renderer and schema remain unchanged. Preserve failed evidence; rerun complete source gates (expected >=1,310 tests). No inference, render, production change or deployment; actual editorial quality remains unverified.

## Current-source Docker candidate build

Visual planning source qualification accepted at `4f8a5682dfca77b51a1ce7323c5348691fffc903`: evidence `tmp/fp059-visual-policy-retry-VgINGgPW`, manifest `2b75528dcb784f95cb79b00c54f8c36802e1337914f16d4bc87789675030d579`, ZIP `58525bdf59f21f465585e78ca9673787d589b35d72f528d187b83f9eab42d9d0`. All five files independently verified, 204 focused and 1,310 full tests/116 files, typecheck/lint/format passed; production snapshots identical, zero model requests. Actual visual quality and semantic equivalence remain unqualified. Added `scripts/fp059-docker-candidates.py` using exact accepted source, unchanged reviewed lockfiles/build configuration/migrations, current post-cutover migration-17 fingerprint, 25 GiB minimum disk preflight, private git archive, unique Linux ARM64 Studio/Worker candidate tags and patched dependency check. Retains deployed/rollback image identities, no pruning, no production recreation, no inference. Build only; no inherited security exception, candidate security and runtime qualification still required. Build steps access dependency registries through normal Docker build networking; no gateway credential or production mounts supplied. Run with `--build-private-candidates` while production is idle. No candidate build executed remotely.

## Exact candidate security evidence

Candidate build accepted at `d94d95ec719949af6b23c10da296753f35f04966`: evidence `tmp/fp059-candidates-sfn6jbmq`, manifest `210a9c11433a3567e3b4c5f9fad8b066531bcea2ec2761d51f0cd448b1f94808`, ZIP `f744633053561d2697624d4ad4d509ded83fa30c7b60566919542b054f57731b`. Seven archived files independently checked, eight manifest entries verified locally (source.tar retained), production snapshots byte-identical; exact Linux ARM64 nonroot Studio `sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be` and Worker `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce`, both tagged `fp059-d94d95ec7199-sfn6jbmq`. Fresh OS/Python dependencies mean unchanged lockfiles do not imply identical runtime packages. Added `scripts/fp059-docker-security.py` binding exact images and accepted build evidence, current migration-17 production fingerprints, protected aliases/rollback images, maintenance lock and resource preflight (18 GiB). Collect 16 Scout commands for both deployed parents and candidates (SARIF, SPDX, fixable critical/high, policy), multiset vulnerability and package-version deltas. Collection success is not security approval; policy failures retained, attestations not independently verified, no inherited exception. Scout may use its normal external vulnerability/policy services; no images pushed, no production data or gateway credentials supplied. No rebuild, deployment, migration or inference. Run `python3 -B scripts/fp059-docker-security.py --scan-private-candidates` while production is idle.

### Candidate security evidence reviewed

Security evidence collection accepted at `a8b5470b464bade76652c35a970888f0598ca168`: `tmp/fp059-security-zv9qaxa9`, manifest `8f9ebf18f679973892f5067e22cc48dfb059815a1c4f7837b49ec7d01a17ae10`, ZIP `8f0b07c8083a173fb36e8f2567a66d7d785a244d57b47f1c21e21c36a588c53f`. All 34 archived evidence files independently hash-verified; production snapshots byte-identical; 16/16 Scout 1.28.0 commands completed. Independently recomputed SARIF multisets (ruleId, level, message, properties) are identical between each deployed parent and corresponding candidate. Studio 0 critical/6 high/14 medium/110 low = 130; Worker 0 critical/6 high/25 medium/123 low = 154. All six high records in each image are reported not fixed: Expat 2.9.0-1~deb13u1 CVE-2026-117610, CVE-2026-118370, CVE-2026-141596, CVE-2026-137992, CVE-2026-141595; Speex 1.2.1-3 CVE-2026-116741. Zero reported fixable critical/high; no current SARIF cross-spawn finding; SPDX lists cross-spawn 7.1.1 and an UNKNOWN-version entry. No claim that all package instances were independently inspected. Current SARIF does not list the 21 previously reported unspecified Mbed TLS findings; identical parent/candidate results do not establish remediation of those historical findings. Retain them as unresolved historical uncertainty. SPDX name/version multiset identical except image package's own tag (Studio 1,380, Worker 1,487 records). Not binary equivalence or complete reachability analysis. Both candidate policies explicitly FAILED (5/7, B 78%) despite exit code zero; five passed checks include nonroot, no fixable critical/high, no high-profile findings, no outdated/unapproved bases. Copyleft flags (Scout-reported 949 Studio/1,085 Worker) and required SPDX attachment `https://spdx.dev/Document` missing remain. Separate generated SPDX inventories do not establish attached attestations, legal clearance, or vulnerability remediation. No scanner finding suppressed. No production changes or new hosted requests. Evidence collection accepted, security disposition pending explicit owner approval.

Proposed bounded FP-059 local-use exception (NOT APPROVED): only exact Studio `sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be` and Worker `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce` on the owner's trusted single-user Linux ARM64 Docker Desktop on Mac. Retain all current findings, failed policies and historical advisory uncertainties; no assertion of non-applicability, exploit unreachability, binary identity or license clearance. Require non-root apps, loopback-only Studio/DB, no published Worker ports, trusted inputs/models/configuration, separate isolated qualification fixtures without real credentials or production writes, hosted generation and remote Ollama disabled by default. Review by 2027-01-05 or earlier on relevant fixes/advisories, image or exposure changes, before broader use or release. No public hosting, untrusted workloads, external image distribution or packaged release; FP-055 remains mandatory. Owner approval would permit bounded candidate runtime qualification and later controlled local deployment preparation only; actual cutover still requires successful runtime gates, verified backup/rollback and separate authorization. No additional paid inference authorization. Existing FP-061 exception remains unchanged and is not inherited.

## Exact candidate runtime qualification

Owner approval recorded above in dependency security documentation. Added `scripts/fp059-candidate-runtime.py` and `scripts/fp059-candidate-runtime-fixture.ts` for an explicitly authorized no-inference, exact-image private runtime gate. Bind accepted 34-file security, candidate-build, speech-holdout and native integration evidence; preserve exact production and rollback aliases, both databases, media and configuration. First repeat the same three speech samples using actual candidate Worker in networkless disposable container, read-only model mounts, independent PCM measurements and unchanged calibration criteria. Then create fresh private PostgreSQL (migration 1–17), internal Docker network, loopback-only compiled Studio and private Worker with no published ports, no credentials except disposable DB password. The test driver is copied into the disposable Worker layer and intercepts all Worker fetch; actual handlers/AI packages/DB/storage/Studio come from exact image, no new model requests. Verify actual browser submission/reload, one durable job, 17 synthetic chats, nine persisted checkpoints, 64 scenes/900 planned seconds, both pacing and visual policy metadata. Fixture enables calibrated pacing only inside private Worker. No production writes/deployment/migration, no actual full documentary synthesis/render, no real editorial approval. Internal-network host-port connectivity is a qualification gate, not assumed; stop on failure without weakening isolation. Candidate runtime has not been executed remotely.

Run `python3 -B scripts/fp059-candidate-runtime.py --qualify-private-runtime` with production idle.

### Runtime qualification result

Exact-candidate runtime qualification accepted from maintainer-reported terminal evidence at `99c39d515e11b41c225bc8236778bccda57b8353` (2026-12-06): `tmp/fp059-pacing-integration-candidate-gamrd44q`, manifest SHA-256 `c2b8d83edabd04e8dd35197928db242df3288b38e3775bc683659133ae9815fe`, review TAR.GZ SHA-256 `31c36afb7c70728e64670ae524ea74d57d772cf7bca679cd158e0b8533857802`. All 28 manifest members verified on host; archive contents not independently reviewed here. All 11 gates passed, including actual candidate speech, migration-17 private DB, compiled Studio browser submit/reload, durable pacing selection, actual Worker with simulated Ollama, isolation, cleanup and unchanged production/source. First attempt failed HTTP readiness despite Next.js ready; successful retry used a loopback-only docker-exec HTTP relay, no published fixture ports, internal bridge and verified relay shutdown. Prior restart matched exactly three approved startup timestamps; historical security evidence unchanged. Zero real local/hosted language-model requests, zero cleanup errors. Production deployment, migration, pacing activation, full documentary audiovisual and editorial acceptance remain pending. Bounded exception and review deadline 2027-01-05 unchanged. Next: prepare a controlled local cutover plan with fresh verified backup and rollback safeguards; execute only after separate owner authorization. No additional inference authorized.

### Controlled FP-059 local cutover authorization (2026-12-06)

Owner explicitly authorized the image-only local cutover of the two exact qualified candidates, subject to verified backups, rollback safeguards and the existing bounded security restrictions. No paid inference or public deployment authorized. Active schema is already 17; retain the active and FP-061 original database identities, do not rename, restore over or migrate production databases. Added `scripts/fp059-maintenance-backup.py` as the first maintenance gate: bind the accepted runtime manifest, stop only application services while creating fresh active and retained database dumps and media archive, resume original services, restore both dumps into a disposable networkless PostgreSQL container and verify table, sequence and ledger fingerprints; verify media extraction and retain checksummed archives. Only application startup timestamps may change. No image retag, production migration or deployment in this step. Configuration and model hashes are checked, not copied. Require local evidence review and a separately bound image-only cutover procedure with rollback verification before switching images; the owner authorization for this bounded cutover is already recorded. Keep calibrated pacing and hosted generation disabled; no additional inference. Review deadline remains 2027-01-05.

Maintenance backup accepted from maintainer terminal evidence at `101cc79f8d5d9ede95b311ad926860c636329350`: `backups/fp059-maintenance-edfa1az7`, manifest `98d7ab47787e5a011c0c19c0f9060c5906dd33367ceccc1d256f3e05a511d5c6`. All 14 members and seven gates verified on host, both database restores and media recovery matched, original services resumed, only Studio/Worker startup timestamps changed. Archives not independently inspected here; retain privately. First attempt failed because the legacy exclusive helper equated role and database name; corrected explicit role `framepilot` and retained database `fp061_previous`, with exact failed-manifest and restart binding. Added `scripts/fp059-controlled-cutover.py` with exact backup/runtime evidence binding, readback and health baseline, explicit rollback image tags, stopped-container verification, no-deps/no-build/no-pull image-only recreation, both database OIDs and fingerprints and media/configuration/model verification, automatic rollback only when unchanged data is proven, and fail-closed handling of partial service recreation. No production migration, pacing activation or new inference; keep Studio/Worker on loopback/private trusted use. Existing owner authorization applies; no repeat approval needed. Actual cutover execution remains pending locally. Run `python3 -B scripts/fp059-controlled-cutover.py --apply-approved-local-cutover` only with FramePilot idle and all writers closed.

### FP-059 production cutover accepted (2026-12-06)

Controlled FP-059 local production cutover accepted from maintainer terminal evidence at `c85d57d18bad51c628b623840efdbcc3d3297ce5` (2026-12-06): `tmp/fp059-cutover-ti7jawh6`, manifest SHA-256 `c9271318a7c6dea0e2937ed1482c62ba72f98232c729d2d45760060e6213f140`. Seven evidence members verified on host; contents not independently inspected here. Exact Studio `sha256:91bdf5c7dd648d10cc6c0bb1932ebefe956447e0c3822c846860a6c8b40f89be` and Worker `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce` deployed and running. Existing PostgreSQL container, OIDs, active migration-17 and retained migration-12 data, media, configuration and model fingerprints preserved. Historical API: 10 projects, 26 revisions, 15 exports, 120 full files and 120 range responses; API hash `f439277516a8e4ac53386b1f1040e2575798e8039fc4194b5b39a4ba69c02797` unchanged. Health remains degraded with storage warning only, nine other checks OK. No actual rollback invoked; original images retained as `framepilot-studio:fp059-rollback-7334ba92b3ff` and `framepilot-worker:fp059-rollback-4d996d0a5a70`; backup `backups/fp059-maintenance-edfa1az7` all 14 checksums reverified. No migration, pacing activation, paid or local language-model requests, editorial or full audiovisual qualification. Bounded local-only security restrictions remain in force, review by 2027-01-05. Do not rerun previous cutover or pre-cutover fingerprint scripts against the new live image identities. Next: implement post-FP-059 read-only boundary, inspect storage warning, then prepare separately controlled pacing activation and real-model documentary qualification. No paid inference or public deployment authorized.

### Live boundary acceptance and controlled pacing opt-in

Live boundary accepted from maintainer terminal evidence at `24b6ce5ee7ee70496ed901c327957544e915dc4c`: `tmp/fp059-live-boundary-sem11a79`, manifest `1db7b397f32f8f7ac27b954bedee1e0f5078aa5534255c1b11bc5f5ec70f5f61`. All four evidence members verified on host; contents not independently inspected here. Production fingerprints unchanged, 50.07 GiB host free, 49% available memory, zero swap. Container-visible data filesystem reports 12,819.1 GiB free and writable; this is not physical capacity. Preserve the existing storage advisory and separate host resource gates; Docker Desktop disk image capacity not verified. Added explicit `compose.fp059-pacing.yaml` (never loaded automatically) and `scripts/fp059-activate-pacing.py` for owner opt-in with `--activate-local-calibrated-pacing`. Verify the accepted live baseline, effective Compose delta (only Worker pacing flag), actual disabled and enabled Worker speech preflight (Kokoro model, voices and adapter hashes), legacy selection, exact Worker image and runtime, unchanged Studio and DB containers/data/media/config/models, protected images and storage. Recreate Worker only with no build/pull/dependencies. No migration, model generation request, paid authorization or public deployment. Rollback only with unchanged data proof, otherwise stop Worker and retain evidence. The override persists through restart of that container, not ordinary Compose recreation: include `-f compose.yaml -f compose.fp059-pacing.yaml` for deliberate future recreation with pacing enabled; default Compose remains disabled. Profile selection remains per documentary, English Kokoro af_sarah speed 1, not global narration defaults. Local activation execution pending; invoking the explicit flag is the owner's opt-in. Security exception review by 2027-01-05 remains mandatory.

### Calibrated pacing activation accepted and real local documentary gate

Pacing activation accepted from maintainer terminal evidence at `207e5d37d3de37363d0733ced7c18ff8efa0e0d7`: `tmp/fp059-pacing-activation-56vwo5vu`, manifest `eaea2b43d37dffa9c795aac2d3f8c65081398cf00daec8a31dbe356ea19d21e8`. Eight evidence files verified locally, disabled/enabled speech fingerprint probes and legacy preflight passed. Only Worker container recreated; exact images, Studio and DB containers, both database identities/data, media, configuration and models preserved. No new inference, migration or rebuild. Underlying files not independently inspected here; actual rollback not invoked. Added `scripts/fp059-real-local-documentary.py` for an explicit one-time local 900-second documentary submission using the deployed Studio API and Worker with `qwen3:4b` and `kokoro-af-sarah-en-us-1.0-fp059-v1`. Unlike the earlier private synthetic fixtures, execution deliberately creates one new production draft and one generation job, leaving existing projects intact. Verify accepted activation, local model digest/size, exact live runtime and prior historical readback before submission. Record intent before POST to prevent duplicate submissions; use read-only monitor mode after interruption, no automatic resubmission (the existing queue allows up to three attempts). Retain terminal draft/checkpoint, job, model identity, script/storyboard and visual counts; verify script/scene agreement, 64 scenes, eight sections, 900 planned seconds, calibrated provenance and historical API/media preservation. No approval, speech synthesis, rendering, publishing or hosted generation authorized; review factual quality and visual semantics before media preparation. A failed local generation is a valid qualification finding, not grounds for repeated retries. Run only if owner intends to create this new local draft. Bounded security review by 2027-01-05 remains mandatory.

### First calibrated real local documentary — generation failed

At `c35d4d2bbfc3e3bf1449ad37f35fef6fcc107a41`, syntax, formatting, all eight activation manifest checks and resource preflight passed. One production draft and one local Ollama generation job were created: project `8525562c-8d17-4d36-9a3e-6af6a2fc76e3`, revision `ad882b49-4597-4edb-a1ed-537678db0c5a`, job `f89b1e5f-68d4-4817-a505-e24fcc35be4f`. Exact `qwen3:4b` digest `359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`, 2,497,293,931 bytes, calibrated profile selected. Outline checkpoint retained, zero of eight sections completed, all three queue attempts exhausted at 5% progress. Historical readback remained 10 projects, 26 revisions, 15 exports and 120 files/ranges; production services remained running and repository clean. Reported evidence `tmp/fp059-local-documentary-20261206`, manifest `bc73c0d2f21c78d9a1bbdadcecc4ae5dfd7ddd9c07f6c1befaa7396e40e0d198`, all 12 members verified by maintainer; raw files not independently inspected. No editorial, speech or video acceptance; hosted inference not authorized. Keep the failed draft and evidence immutable. The production runtime default inference timeout is 120 seconds, whereas the old native qualification set 300 seconds; this is a hypothesis, not a diagnosed cause. Collect existing job-specific `documentary.attempt.rejected`, `generation.failed`, `documentary.generation.failed` and `documentary.checkpoint.saved` Worker diagnostics and durable job events before changing configuration or retrying. Do not resubmit, reset the failed job or rebuild images solely to force a pass.

### Paid provider policy for long-form documentaries

Provider policy decision (2026-12-07): owner requests paid AI for long-form videos rather than further Qwen3:4b full-documentary retries. Actual failed local job diagnostics confirm outline saved in 16,133 ms, six first-section script rejections (226, 208, 217, 237, 211, 210 words vs required 268–326, target 297), three final reasoning TIMEOUTs at effective 120-second default, and no OOM or Worker restart. Preserve failed job/draft and all original evidence; no local retry. Use existing explicitly selected Vercel AI Gateway `alibaba/qwen4-35b-a3b` with calibrated English profile for 900–1200 second documentaries; local Ollama remains preferred for short/simple videos. Kokoro, Whisper and rendering remain local. Added explicit `compose.fp059-hosted.yaml` loaded after `compose.fp059-pacing.yaml` and `scripts/fp059-enable-hosted.py --enable-hosted-capability` for guarded recreation of the same Worker only, preserving failed draft, current DB/media/configuration fingerprints, Studio, historical API and exact candidate images; secret loaded server-side only, no billable job submitted by activation. Default Compose remains disabled and hosted submissions require verified rates, explicit processing/spend consent and per-job estimated reservation (max USD 1); no automatic local fallback or retry. A fresh hosted draft must not reuse local checkpoint. Model-specific Vercel page on 2026-12-07 displays USD 0.06 input / 0.48 output per million tokens, while listing pages differ on output; use conservative 0.48 until account rates verified. Existing UI provider selector is sufficient for first real qualification, so no rebuild or default UI change now. Future source slice should recommend paid provider for long-form and clearly label free/local versus paid, preserve manual override and consent, then qualify new images. Full hosted documentary, audiovisual and editorial quality remain unqualified. Capability activation is not a spending authorization; operator must explicitly authorize the actual job within its budget. Do not pass keys in chat, logs, source or client. Bounded local-only security exception remains in force; no public deployment.

### Hosted capability accepted; one paid documentary qualification

Maintainer terminal evidence at `04e85330a85962070d64ddb6ab5ba331344d6191` reports successful hosted Worker-only activation, no cleanup errors, unchanged data and historical API, pacing enabled, zero paid jobs submitted. Evidence `tmp/fp059-hosted-capability-k7vbzuef`, manifest `0ff8478b00f126a60e361cb00829ebab640b4c3233649c4eb41ad3b1083ed9a0`, all three members verified locally; raw files not independently inspected. Added `scripts/fp059-real-hosted-documentary.py` with explicit single-job consent flag `--authorize-one-hosted-documentary-usd-0.75`, fresh 900-second draft, exact hosted Worker binding, model `alibaba/qwen4-35b-a3b`, calibrated profile, one queue attempt, no fallback or automatic resubmission. Model-specific Vercel page rechecked 2026-12-07 Vienna: $0.06/$0.48 per million input/output tokens; listing page still shows $0.36 output, so use conservative model-page rates (60/480 nano-USD per token). Submission date limited to the Dec 6/7 UTC window; reverify if expired. The $0.75 budget is a cumulative estimated reservation, not a provider billing cap. Invoking consent flag authorizes transmission of the synthetic technical brief and generated creative text to Vercel/Alibaba and the specified reservation budget. Monitor-only mode `--monitor-existing` does not submit. Preserve failed local draft, historical data, exact images and media except new job journal. Validate usage reservations, settled and unknown counts, final draft/provenance, 64 scenes/eight sections/900 planned seconds, script agreement and historical readback. Full journal stays private in `data/hosted-generation`; retain bounded rejection evidence and usage summary. No approval, media synthesis, rendering, publishing, automatic provider default or further paid jobs. Actual generation remains pending local explicit submission and review; no independent provider billing verification.

### First calibrated hosted documentary — outline-stage failure

At `c03d803f7628ae5948e4deefd30b56d0ef68f83c`, formatting, syntax, hosted capability evidence and host resource checks passed. Fresh project `5fc8f38e-4e99-4d37-aeab-4b03aa8e0fe4`, revision `77487c4e-1e4a-4918-9e39-3c1b4ffdc987`, job `ace14c0b-b753-478c-bb4d-b8fa2e840a62` failed at 5% after one queue attempt. Two reservations and two settled requests, zero unknown/unresolved outcomes, 5,898,240 nano-USD reserved and 813,720 nano-USD estimated reported usage at configured rates, against 750,000,000 nano-USD authorized. No provider billing verification. Journal SHA-256 `d0d6d2d125f71c264207627f369a4f115bb92097336cc776f8d18d72dc72b665`; evidence `tmp/fp059-hosted-documentary-20261207`, manifest `6bc8740cd0a68fcbff6d8435e2569c6648772879fe4520586ab66ca89de5dfd8`, all 13 files checked locally. Terminal generation is null and rejection list empty; no saved outline, completed section, editorial approval, media or render. Historical API preserved 11 projects, 27 revisions, 15 exports and 120 files/ranges. Raw evidence not independently inspected here. Source inspection shows createOutline permits two schema/JSON attempts but neither reports via the existing rejection callback; the repair prompt gives only generic distinct-short-heading guidance. Worker `documentary.generation.failed` event should identify the terminal error; collect it and safe journal usage metadata before changing outline policy. Do not retry paid inference, modify failed drafts, raise budget or switch model based on this evidence alone. Retain the hosted provider strategy; next source change should cover bounded outline diagnostics and targeted repair with deterministic mocked tests before new runtime images or paid qualification.

### Hosted outline schema failure and bounded correction

The maintainer's job-specific Worker diagnostic confirms terminal `SCHEMA_INVALID`: `Gateway JSON failed domain validation: ? (too_big); ?.0.? (too_big); ?.1.? (too_big); ?.2.? (too_big); ?.3.? (too_big)`. The original diagnostic allowlist omitted outline field names, so exact offending fields cannot be recovered from this log. Both requests settled, 492/939 and 502/632 prompt/output tokens, zero reasoning tokens, estimated $0.00081372 at configured rates. No timeout, unknown usage, Worker restart or OOM; no checkpoint published. All failed-run manifests and journal hash verified locally. Retain the failed job and draft. The outline correction adds explicit character limits and shorter target lengths to the initial prompt, exact requested section count, bounded sanitized schema-path feedback on the sole repair attempt, and an `outline` rejection stage through the existing hosted journal callback. Allowlist now includes thesis, terminology, sections and objective; unknown keys remain masked and no rejected content is logged or sent back. Strict domain schema, two-attempt ceiling, model identity, budget, cancellation and non-repairable failure behavior unchanged. No checkpoint schema or prompt-version migration; existing accepted local checkpoints remain compatible. Added mocked Gateway coverage for oversized thesis/objective, successful repair, repeated schema failure, safe feedback, and non-repairable timeout without retry. Tests and formatting have not yet been executed against the workspace. Next run source gates without inference; then build and qualify new candidate images before any fresh hosted submission. Current production images remain unchanged and prior security exception does not automatically transfer to rebuilt images. No additional paid call authorized or made.

### Hosted outline source qualification accepted; Worker-only candidate

The maintainer's terminal output at `5d601df78cd6f167d39bbd3c5e8ae8ec2d597ffc` confirms formatting, all workspace/E2E TypeScript and lint gates, 132 focused tests across four files, and 1,313 regression tests across 116 files passed. All 13 retained hosted failure evidence members and the original usage journal hash verified; production container IDs, image IDs and start times unchanged, clean synchronized source, zero new paid requests. Acceptance is based on the terminal output, not an independently retained machine-readable source test report. The initial formatting failure is resolved. Added `scripts/fp059-outline-worker-candidate.py --build-and-scan-private-worker`: the exact qualified source is archived from Git, only the four reviewed AI package files differ from the deployed image source, and the Worker target is built under a unique non-production tag. Studio is intentionally not rebuilt because no Studio runtime or API/schema contract changed. Both prior failed drafts, hosted journal, live identities, historical API, databases, media, model and configuration fingerprints, protected images and rollback tags remain guarded. Collect eight local Docker Scout commands comparing the exact current Worker and candidate (SARIF, SPDX, fixable high/critical and policy for each), stop before executing the candidate if new/changed vulnerability records require review, otherwise run the 132 focused tests in the exact disposable networkless Worker image without credentials or production mounts. Security evidence collection and isolated regression success are not security clearance or full workflow acceptance. No inherited exception, retagging, live deployment, migration, paid or local inference. Further exact-image risk review and controlled Worker cutover required. Do not retry the failed paid generation automatically.

### Corrected Worker candidate built; summary reconciliation required

Maintainer terminal output at `f50ade7f9f9346047cb6b39485b60ecbfd7ce9ed` confirms exact candidate `sha256:37500c0e9f0a6a81570e945326adae0bbfc4bf81712d68e0dabf7a5d6d8aec08`, tag `framepilot-worker:fp059-outline-5d601df78cd6-kgaqfbos`, source `5d601df78cd6f167d39bbd3c5e8ae8ec2d597ffc`. Evidence `tmp/fp059-outline-worker-kgaqfbos`, manifest `2a23638c61adeed9f3ff1f8b711a34c85d896cb6353500032df2d0f01d264f2f`, 24 files verified on host. All eight Scout commands returned zero; 154 vulnerability records for parent and candidate, identical record inventories, no fixable high/critical findings reported, 1,487 SPDX package entries each with only the Worker tag version difference. Policy output still reports missing SPDX attestation and license findings; zero command exit status does not establish policy compliance. Container Vitest returned 132/132 across four files, but the subsequent plain-text regex rejected the colored terminal summary (`Candidate test totals differ`); ANSI interference is the leading explanation pending retained raw log verification. Original test subprocess used `check=True`, so this named failure occurred after a successful test process. Production fingerprints, 12 projects/28 revisions/15 exports/120 files and ranges, and repository unchanged, zero inference. Do not rebuild, rescan, repeat tests, or edit the original outcome. Corrected the parser to strip ANSI CSI sequences and require exact complete summary lines. `scripts/fp059-outline-worker-reconcile.py --reconcile-retained-evidence` checks parser positive/negative controls, original 24-member manifest, source archive, exact candidate and protected image identities, scan records and package deltas, raw normalized test log, both failed draft bindings and current production/historical fingerprints. It emits separate reconciliation evidence without mutating the original. Acceptance remains pending execution; no new security exception or deployment is approved. A successful reconciliation qualifies this candidate's targeted tests, not full documentary generation. Obtain exact-image bounded owner risk disposition before controlled Worker cutover; keep the prior rollback image, both failed drafts and usage journals. No public deployment or fresh paid submission.

### Corrected Worker reconciliation accepted and private cutover

At `475b7bc497b4f3c67c2438773ff9e58bed98cdf7`, the maintainer's terminal confirms ANSI false negative, 132/132 focused tests across four files, eight scanner commands, identical 154 vulnerability records, unchanged production and no rebuild, rescan, test rerun or inference. Reconciliation `tmp/fp059-outline-worker-reconciled-7xs9_m1m`, manifest `5e3185d4e6888d51e60f267059ba48636a421696cf90e640393c5e510624c7e4`, all three files verified on host. Underlying files not independently inspected. Owner explicitly requests license-policy findings be non-blocking for personal private use. Retain the findings and missing SPDX attestation as documented observations; this is not legal clearance or removal of license obligations. The new exact-image security disposition is separate from the previous exception: use `scripts/fp059-outline-worker-cutover.py --apply-exact-private-worker-accept-retained-security-risk` only if owner accepts remaining security findings for this image, with review by 2027-01-05. No public deployment, distribution, or paid job is authorized by this flag. The script binds original and reconciled manifests, exact candidate `sha256:37500c0e9f0a6a81570e945326adae0bbfc4bf81712d68e0dabf7a5d6d8aec08`, current parent `sha256:ac3814fcd65325e5e2a9b1dfca662b1096a05916e558c94c6b36f6f7881d31ce`, both failed drafts and original hosted journal, current database/media/configuration/model fingerprints, historical API and protected tags. Preserve the parent under `framepilot-worker:fp059-outline-rollback-ac3814fcd653`. Recreate only Worker, no build, pull, migration, Studio or DB replacement; compare full runtime configuration without persisting secrets and preserve existing hosted and pacing capability. Roll back to exact parent only with unchanged data proof, otherwise stop Worker and retain evidence. No repeat scan or build; current prior backup predates the two failed drafts, so this is an image-only rollback, not a fresh database restore qualification. Runtime cutover remains pending local execution. A fresh hosted documentary requires a separate explicit spend authorization and updated post-cutover preflight. Existing historical qualification scripts continue to pin their original images and must not be rerun after cutover.

### Corrected Worker cutover accepted; second hosted qualification

Maintainer terminal output at `64b7a97163cbdd8cefc2a4f79a2eeb409a3d8a32` confirms controlled Worker-only cutover accepted, no cleanup errors, explicit bounded private-use risk disposition approved, exact candidate `sha256:37500c0e9f0a6a81570e945326adae0bbfc4bf81712d68e0dabf7a5d6d8aec08`, parent rollback tag `framepilot-worker:fp059-outline-rollback-ac3814fcd653`, no migration, rebuild, or paid/local inference. Evidence `tmp/fp059-outline-cutover-er18d57f`, manifest `400e6d493299c364f947e36a151494587cf3703fd7ba6d65ae37b7821e8ff277`, five members checked on host. Studio, DB, data and historical API (12 projects, 28 revisions, 15 exports, 120 files/ranges) preserved. Underlying files not independently inspected. Actual rollback not invoked. Host resource sample: 33.7 GiB disk free, 51% available memory, 5537.69 MiB swap; monitor before media synthesis/render, do not prune protected images. Added `scripts/fp059-corrected-hosted-documentary.py`, based on original hosted qualification but pinned to corrected Worker and accepted cutover/reconciliation/build manifests, exact live service IDs/images, rollback and protected tags, both previous failed drafts and original hosted journal. New evidence directory `tmp/fp059-hosted-outline-corrected-20261207`; one fresh 900-second draft with same brief and model, same calibrated profile, single queue attempt, explicit `--authorize-one-corrected-hosted-documentary-usd-0.75` consent for synthetic brief/creative text processing by Vercel/Alibaba and cumulative estimated reservation budget; no automatic resubmission or fallback. Reuses rates verified Dec 7 Vienna ($0.06/$0.48 per million input/output tokens, conservative model-page rates, valid Dec 6/7 UTC window); no provider billing cap or guarantee. Existing submission and monitor-only mode, terminal evidence, usage and historical data checks retained. No actual hosted run executed by this commit; success of the corrected outline/sections remains to be demonstrated. No editorial approval, media synthesis, rendering, publishing or further paid jobs authorized. Private-only security review by 2027-01-05 remains applicable; no license-policy-only blocking for this installation, retained findings documented. Do not rerun original hosted qualification or historical cutover scripts.

### Second hosted qualification — outline accepted, section visual repair failed

At `3b171bfe44a94b80e35c6384215cb252d646ba44`, project `45e9875a-1995-462b-9912-13a6f669cca4`, revision `dcd51b02-ea3c-4d27-bf74-e743e5bae6fc`, job `7f6f34ee-7ae1-4839-8f24-93dd57d4d2c7`, one hosted queue attempt failed at 15%, with outline and first of eight sections persisted. Both first and second section scripts required two rejected length attempts before accepted reasoning repair; section one 218/194 words vs 268–326 (target 297), section two 354/222 vs 270–330 (target 300). The next storyboard scene failed two domain validations with generic invalid scene properties at position one; the exact property and scene type are not established by this log. 17/17 requests settled, zero unknown/unresolved reservations, 59,965,440 nano-USD reserved and 6,588,240 nano-USD estimated reported usage at configured rates. Provider invoice not independently verified. Evidence `tmp/fp059-hosted-outline-corrected-20261207`, manifest `1f38d9d83a0293900f4bb02b5cb777c25d9fc5751f9fbea7282f9a5b94a1ca8b`, 14 members verified locally; journal SHA-256 `9f95126c012e67c5d27cd07726c76a2ff99575e68ae923cb719629a1c1913cd3`. Historical API 12 projects/28 revisions/15 exports/120 files and ranges preserved. No editorial/media/render acceptance. Source inspection identified a concrete prompt conflict: the section wrapper appended eight-segment and total-word-range instructions even to one-scene property requests. Separate single-visual instructions from section-generation instructions, retain frozen narration and documentary context, give explicit diagram ID, reference, group and length constraints and simpler topology guidance on the bounded repair, include sanitized schema paths for domain failures, and make narration length feedback specify expansion/reduction and approximate delta. No relaxation of schema, silent fallback, added model calls or changed spend cap. Add mocked tests covering prompt isolation and dangling edge repair/terminal rejection without leaking raw model text. Exact second-section invalid property remains unknown; these changes address observed weaknesses, not a proven complete fix for the real response. Preserve all three failed drafts/checkpoints/journals and existing deployed images; source verification pending, no new paid calls. Do not retry until qualified. Further architecture work should make generated creative concepts independent from deterministic scene topology and persist accepted per-scene progress with explicit cost-consent recovery rather than regenerate complete documentaries after one invalid scene. Current hosted checkpoint resume remains unsupported; no cross-version resume authorized.

### Section generation source qualification and consolidated private Worker release

Maintainer terminal output at `c0c39a3e5b19579b53e32d131fc6042afdb9aa19` confirms formatting, workspace/E2E typecheck and lint, 134 focused tests across four files, 1,315 full regression tests across 116 files, all 14 second-hosted-run evidence members and original journal hash, unchanged production container identities and clean synchronized main. Acceptance based on terminal output; no independent raw test report or runtime generation verification. Added `scripts/fp059-section-worker-release.py --build-and-deploy-private-worker-accept-retained-security-risk`: one guarded local operation to build exact qualified source under a separate Worker tag, compare exact parent and candidate vulnerability and package inventories, require no new/changed vulnerability findings, no fixable high/critical findings and no dependency changes beyond Worker image tag, run 134 focused tests networkless inside candidate, then replace only Worker with exact image. ANSI-normalized test summary and subprocess exit status checked. No license-policy scan required for this private installation; prior findings remain documented, no public deployment or distribution authorization, review retained security risk by 2027-01-05. Preserve parent image and all older protected aliases, all three failed drafts/checkpoints/journals, both databases, Studio, media, model/configuration fingerprints and historical API. Evidence fixed single-use path `tmp/fp059-section-worker-release-c0c39a3`; no paid or local inference, no migration, no Studio rebuild, no automatic paid retry. Roll back Worker image on deployment failure only when data unchanged, otherwise stop Worker and retain evidence. New script not runtime verified; failure prior to cutover must not trigger deployment. Third hosted qualification requires separate explicit spend consent and binding to accepted new release, and should not reuse earlier pinned scripts. Full generation, measured narration, rendering and audiovisual acceptance remain pending.

### Section Worker release accepted; third hosted qualification

Maintainer terminal output at `f4d0e780cce1d8a7c37fdcaff40c4982dc905ecb` confirms accepted consolidated release, exact Worker `sha256:c3b2d99f570dada41d3f6feeda815e83f36c3707c17abbb51f917e64979485b5`, tag `framepilot-worker:fp059-section-c0c39a3e5b19`, qualified source `c0c39a3e5b19579b53e32d131fc6042afdb9aa19`. Evidence `tmp/fp059-section-worker-release-c0c39a3`, manifest `09e649276eaca8fafd7854ec8c62fd278b4937cf031b3da958952926c957f481`, 22 files verified locally. Five scanner commands passed, identical 154 vulnerability records, 1,487 package entries with only Worker tag difference, 134 focused container tests passed. No license-policy scan, retained private-use risk accepted with review by 2027-01-05; no claim of general security or license clearance. Studio, DB, 13 projects/29 revisions/15 exports/120 historical files and ranges preserved. Parent retained under `framepilot-worker:fp059-section-rollback-37500c0e9f0a`; actual rollback not invoked. No migrations, paid/local inference or cleanup errors. Acceptance based on owner terminal output, underlying evidence not independently inspected. Added `scripts/fp059-section-hosted-documentary.py`, which binds the accepted release, earlier candidate/cutover evidence, all three failed drafts, the two hosted usage journals and second hosted checkpoint, protected images, live service identities and historical data. Fresh single-use evidence `tmp/fp059-hosted-section-corrected-20261207`; same synthetic 900-second brief, hosted model and calibrated voice profile, one queue attempt. Explicit `--authorize-one-section-hosted-documentary-usd-0.75` consent required, prior verified Dec 7 Vienna rates $0.06/$0.48 per million input/output tokens, valid Dec 6/7 UTC window; estimated cumulative reservation budget is not provider billing cap. Monitor-only continuation after interruption, no automatic new submission or fallback. Do not rerun previous qualification or release scripts. New script and actual generation remain unverified; no editorial approval, media synthesis, rendering or publishing authorized. If third generation fails, prioritize robust durable partial recovery and deterministic visual compilation rather than repeated full paid attempts.

### Third hosted failure and micro-generation recovery implementation

The third hosted qualification at `53f180965f935dab902e716d831ba55fbc985603` failed at 25% after two complete sections. Project `ea9c9849-d917-48c5-8efb-cf61fa0a6c02`, revision `37bb801a-006b-450d-834a-ea61d41c7982`, job `300832b0-c440-4b2f-a777-32526901c7cf`. Scene two of section three twice failed `props.edges.2 (custom)`; section-three narration succeeded after two length rejections. All 29 reservations settled, zero unknown/unresolved, estimated reported usage $0.00848376, reserved $0.09633792, provider invoice unverified. Evidence `tmp/fp059-hosted-section-corrected-20261207`, manifest `b99beacb7197afd05b74f1b3451dfcab22caab24795f58c1ffbf7ccd90c5c4a2` (14 members verified on host); journal SHA-256 `ea67b526d2b957b70dd869c2964e520ba978e5fb40937ab1bdae1a62e4dac66d`. Historical production data verified. No complete draft or editorial/media/render qualification. Stop repeated full paid runs.

Maintainer requests smaller model tasks with deterministic reassembly. New independent `documentary-micro-v1` source policy adds ordered section-objective planning, exact partition of section word targets/ranges, one narration and one concise semantic concept per scene, deterministic IDs/technical properties/durations, exact duplicate edge deduplication (never guess missing endpoints), and strict shared renderer/visual checks. Each stage has at most two attempts; transport errors are not retried. Bound source/run/model identity; local digest rechecked and hosted provider must be the authorized Gateway implementation. Save plan, each narration and each visual separately; revalidate saved prefix and resume only missing components. Detached disk store publishes immutable numbered JSON checkpoints using exclusive writer lock, file fsync, hard-link publication and directory fsync. No overwrite of accepted snapshots; normal failure/cancellation releases lock, abrupt process death can leave a stale lock requiring inspection, not automatic deletion. New mocked tests cover budgets, contracts, repair, deterministic compilation, real filesystem persistence/reopen, immutable prefix, cancellation, identity fencing and full replay without inference. Source not yet qualified. Production queue/DB/Studio generation remain unchanged; hosted resume through a newly authorized budget and lease, full-document micro assembly and production recovery integration are still pending.

`packages/ai/src/documentary-micro-benchmark.ts` is a detached local-only runner (`pnpm --filter @framepilot/ai exec tsx src/documentary-micro-benchmark.ts --start-local`, `--resume-local DIRECTORY`). It binds the third hosted failure manifest, reads the two accepted sections only as continuity context, generates the third section with the installed pinned Qwen3:4b digest, calibrated voice pacing and compact per-scene requests. No cross-model production checkpoint migration, no database writes, no hosted inference, no rendering/publication. It writes separate private `tmp/fp059-micro-local-*` directories, immutable stage snapshots and per-invocation reports/results. Actual model, runtime and filesystem verification pending local source checks and one representative section; do not claim reliability or lower cost until measured. Keep existing production images, all four failed draft histories and both earlier hosted journals plus the latest journal intact. No new paid or local inference executed by these commits.

### Micro v1 source accepted; local plan rejection and micro v2 objective recovery

Maintainer terminal output at `0ae8634f0c568487f27397fb5171f197303f1342` confirms formatting, workspace/E2E TypeScript and lint, 150 focused tests across six files and 1,331 full regression tests across 118 files. The detached Qwen3:4b benchmark (`359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`) failed both section-plan attempts with the same combined count/distinctness rejection, in 22,275 ms; the exact distinctness violation was not separately recorded. No accepted objectives, narrations or visuals; no paid requests, production changes or deployments. Evidence `tmp/fp059-micro-local-lA6XdA` contains binding and report `report-808ed476-826e-4685-bf37-cf069e8a77a0.json`, no stage checkpoints. The third hosted fixture manifest and journal verified on the host. Resource preflight: 25.65 GiB disk, 45% free memory, 4,525.81 MiB swap. Acceptance based on owner terminal output, underlying local benchmark files not independently inspected.

New `documentary-micro-v2` policy replaces the eight-item plan with one bounded 256-output-token objective request per slot. Each accepted heading/objective and its model/attempt metrics is persisted independently. Rejection diagnostics distinguish collision with prior documentary headings, collision with a heading in the current section and repeated objectives; no rejected raw output in the diagnostic. Each request includes prior accepted objectives and up to 16 recent prior headings, selected section, position and remaining section context. Two attempts per objective, no transport retry. Before narration, require complete ordered plan and revalidate all accepted objectives; reject a partial plan containing narration/visuals. The disk store now counts objectives + narrations + visuals, protects the accepted objective prefix and allows at most 24 stage snapshots for eight scenes. Benchmark binding and reports record policy; v1 files cannot resume into v2. Retain all earlier evidence; start a fresh detached local benchmark because no v1 checkpoint exists. The new tests cover objective-only failure/recovery, prior-heading collision repair, duplicate/incomplete retained plans, plus existing filesystem and visual recovery. Source and actual local qualification pending; no new model requests or production integration performed by these commits. More requests may increase generation time, and smaller tasks alone do not guarantee semantic coherence or editorial quality. If a valid v2 partial plan exists after an interrupted run, resume the same directory under the same policy and model rather than starting again. No additional paid full documentary or deployment until qualification.

### Micro v2 source accepted; recover the existing objective prefix

Maintainer terminal output at `0d9cc7d10ccd78ba5cc089d72964eededba5003d` confirms formatting, typecheck, lint, 152 focused tests and 1,333 full regression tests across 118 files. Detached local Qwen3:4b benchmark `tmp/fp059-micro-local-gRoBfp` accepted objectives one and two, then rejected objective three twice (`Heading repeats scene 1. Choose a distinct heading.`). Four requests in 16,669 ms; two durable snapshots, no narration/visual acceptance, no paid requests or production changes. Original report `report-f5b06525-ff3b-4b9e-95b3-a3d5175c1511.json`; previous hosted manifest/journal verified. Resource sample 24.64 GiB disk, 57% available memory, 5,809.44 MiB swap. The exact rejected objectives are unknown; the log establishes heading collision only. Underlying local files not independently inspected.

Added explicit opt-in `repairHeadingCollisions` for newly generated objectives in the detached v2 benchmark. When a proposed heading collides, derive a distinct heading from the objective's own whole words (maximum 80 characters), if possible, and rerun unchanged heading and objective uniqueness validation. Do not invent headings or append numbering to hide duplicates; repeated objectives or still-colliding headings remain rejected. Persist optional `headingSource: objective-derived` provenance for successful derivations and count it in the invocation report. The v2 policy and accepted input/plan contract remain backward-compatible: the two existing snapshots are strictly revalidated without repair or modification, and the optional metadata is absent on older records. This is a scoped, explicit correction for new stages, not a cross-version/model migration. New regression tests cover recovery from an existing prefix, successful heading derivation, exact replay and duplicate-content rejection. Source and local runtime qualification pending. Resume `--resume-local` in the same private directory, verifying existing files remain byte-identical; no fresh benchmark, paid fallback, production deployment or rendering. Exact duplicate checks do not establish semantic novelty or editorial quality.

### Heading repair source accepted; detached local resource preflight

At `d6a1c3f912296593e4e4c1c4e3e66e4c78028dba`, maintainer terminal output confirms formatting, workspace/E2E typecheck and lint, 154 focused tests and 1,335 full tests across 118 files. The existing benchmark `tmp/fp059-micro-local-gRoBfp` was not resumed: the Docker build resource gate rejected 6,671.25 MiB swap usage (limit 6,144 MiB), with 24.64 GiB disk and memory-pressure free percentage 65%. Both original objective checkpoints remained byte-identical; no new model requests, production changes, or paid spend. Prior report remains the latest invocation. The heading collision correction is source-qualified, not yet real-inference-qualified.

Added `scripts/fp059-micro-local-resume.py --resume-local DIRECTORY` to resume the existing private benchmark without rebuilding or rerunning the accepted source test suite. Its separate local-inference preflight requires at least 18 GiB free disk, at least 40% memory-pressure free percentage, and at most 8,192 MiB swap usage; the Docker build thresholds are unchanged. These are conservative operational choices, not official OS safety guarantees. Existing maintenance lock, idle queue and reservation checks, no loaded Ollama model or native listener, exact qualified runtime source and retained hosted manifest/journal checks remain. Hash all existing benchmark files before inference and verify afterward; compare production service identities; report new progress and post-run resource sample. Warn if swap exceeds the build threshold or post-run local limits. No continuous resource monitoring; if memory pressure is excessive, stop and close unused applications before retrying. No restart, cleanup, Docker mutation, paid inference, or fresh benchmark required. Source runner syntax and local operation remain pending maintainer execution; no new model calls by these commits.

### Local recovery accepted four objectives; role-guided continuation

Maintainer terminal output at `679d9a65863bb94d7e707448dc7cd6ec2b5e5f47` confirms the dedicated resource gate and immutable continuation worked. Existing benchmark `tmp/fp059-micro-local-gRoBfp` resumed from two objectives and accepted two additional objectives, including one objective-derived heading. Six local generation requests in 25,149 ms; objective five rejected twice for repeating objective four. Latest report `report-8d868aa5-1275-4051-8c07-d7b9dbac6a8d.json`. Four objective checkpoints, zero narration/visual checkpoints. Original evidence, hosted evidence, repository and production identities unchanged during invocation. No paid inference or deployment. Resource samples: disk 34.09 -> 32.07 GiB, memory free 53 -> 54%, swap 0 -> 866.62 MiB. Production services had restarted before the benchmark; earlier production start timestamps are not claimed unchanged across that restart. Underlying checkpoint text not inspected; exact repeated objective content and overall semantic quality remain unknown.

New opt-in `role-guided-v1` planning for the detached v2 continuation: one objective-only JSON response (256 token cap), distinct position-dependent narrative roles (concept, participant, mechanism, relationship, example, limitation, implication, transition), explicit covered objectives and excluded headings, a slightly higher temperature on the single repair (0.25 -> 0.55), deterministic heading derived from the accepted objective's own whole words, strict existing uniqueness and domain validation. Record optional `planningSource` and `headingSource` provenance; four existing snapshots revalidate unchanged and remain byte-identical. No version/model migration, no relaxation of duplicate checks, no added repair count, no paid fallback. Added regression test for continuation, duplicate objective rejection, repair and zero-inference replay. Source qualification pending; `scripts/fp059-micro-local-resume.py` accepts explicit `--qualified-source COMMIT` for the newly tested guided source, with ancestry and changed-runtime-file fences. This is the operator's attestation after running the checks, not independent CI verification. Resume the same directory from objective five after qualification. If the role-guided attempt still fails planning, stop tuning this local model for planning and prioritize explicit budget-fenced hosted micro-planning or a separately versioned hybrid policy with per-stage provider provenance. Do not mix provider identities inside existing checkpoints or silently incur paid requests. Narration, visual generation, full-document assembly and production integration remain unqualified.
