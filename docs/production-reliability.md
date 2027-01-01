# Shared production reliability — 2026-12-30

The native Mac workflow is Studio + one Worker; PostgreSQL alone in Docker.
ChatGPT supplies complete sealed authored packages; FramePilot owns executable
validation, measured media, rendering and export. Keep the existing shared
engine and historical manifests. No new model downloads, paid inference,
schema migration, provider substitution or channel-specific engine.

## System boundary audit

| Stage                     | Shared source boundary                                                                                                 | Required evidence                                                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| External authoring        | `scripts/validate-authored-package.mjs`, `scripts/import-authored-storyboard.py`, request schema and artwork inventory | Sealed files, exact narration, available asset bindings, ordered anchors; a planned duration is not measured audio.               |
| Persisted workflow        | `packages/storage/src/workflow.ts`, queue lease and revision approval                                                  | Approved revision and current job, immutable profile/settings, one execution slot, registered assets.                             |
| Narration                 | Worker `production.ts`, `qwen-batch.ts`, media providers, native runtime fingerprint                                   | Local PCM validation, bounded batches, checkpoint each completed scene; no Whisper until Qwen batches finish.                     |
| Captions                  | `caption-checkpoints.ts`, Whisper, `caption-review.ts`, automatic recovery                                             | Exact audio and transcript identity, measured cues, protected terms, independent recognition where needed; no guessed timestamps. |
| Timing and visual binding | `compileAudioTimeline`, `planMeasuredChoreography`, manifest validators                                                | Measured narration and speech anchors, valid artwork and compiled scene state; no authored-only Ollama planning when disabled.    |
| Preview/export            | Shared renderer, modular renderer and mastering contracts, `verifyExport`                                              | Frozen manifest and actual output verification; publish only after independent listening and editorial review.                    |

Ordinary authored media does not require the Gemma model to generate text.
Qwen is speech synthesis, not a caption recognizer. Whisper is needed to
check what the speech actually said and where it said it. They run in
sequence. Retain the alternate Whisper model on disk; disk storage does
not mean it is loaded in RAM. Other supported workflows retain their
existing providers and opt-ins.

## Observed failure and correction

Owner evidence at source `166e9cc9`: migration 029 installed, native smoke
fingerprint `3fc6d38f31ff82db709687a777c688556c4aef221e4f6034d61a218d254c7e0b`
qualified. A media attempt aborted at `QWEN_SWAP_GROWTH` with zero prefix,
despite a previously successful standalone five-scene synthesis. Subsequent
production reached 12 raw caption checkpoints. Scene `sd15-10` has 70,921 ms
of registered speech and Whisper Base misrecognitions such as “Matrix” and
“QH”; actual audio correctness has not been established by the transcript
alone. Both installed Whisper model checksums matched the pinned values.
Source-only regression fixtures include the observed raw caption metadata.

- **Resource control:** retain 4,096 MiB starting swap, 25% minimum pressure-free,
  25 GiB minimum scratch, and the old maximum possible 5,120 MiB active
  absolute swap. Replace the unconditional 1,024 MiB relative growth abort
  with the absolute ceiling. Active violation still stops; two consecutive
  matching samples or final failure; fixed numeric telemetry reports actual
  starting/current/peak swap, pressure-free and disk. Initial Qwen resource
  failures defer under the existing queue policy. A host readiness failure
  can still hold a job; the system cannot manufacture RAM.
- **Resume:** same-settings, unfrozen ordinary retries with complete retained
  rows validate registered WAV bytes, scene, approved narration hash, voice,
  speed, speech and caption providers, raw timing and owner receipts. Current
  provider fingerprint qualification remains mandatory; old recordings are
  not relabeled under the new fingerprint. Incomplete checkpoints retain the
  existing fingerprinted cache/prefix behavior; a runtime upgrade during an
  incomplete run can still require new synthesis.
- **Independent recognition:** admit primary mismatches up to 24 canonical
  token edits and at most 20% of script tokens (previous cap 6), still bounded
  to 5–400 tokens and protected values/negation unchanged. Up to six secondary
  attempts per job. Acceptance requires a different pinned local recognizer
  to match the entire canonical script and pass measured anchors, not merely
  fit the primary timing. Store both recognitions and decision privately.
- **Fresh speech:** for eligible ordinary authored revisions without owner
  receipts, if independent recognition is inexact, at most one new candidate
  per media job; a private exclusive reservation prevents repeated synthesis
  of the same original audio across retries. Same approved script, settings
  and speech provider. Both primary and alternate must independently match
  the complete script and pass measured anchors against the new audio.
  Save original and candidate evidence before lease-fenced row replacement.
  No cache relabel, no mutation of the old audio asset, no change to other
  scenes. Failure, cancellation or crash leaves a review hold (a reserved
  failed attempt is not automatically released). Out-of-admission, protected
  semantic conflicts and persistent errors still require review.

## Native activation and acceptance

1. Stop idle Studio and Worker normally. Keep PostgreSQL and the host
   resource manager running. Fast-forward to the reviewed source. Verify
   the existing schema 029 ledger; no additional migration.
2. Run focused tests, source package gate and native Qwen smoke with the
   existing local-only flags. The adapter/provider source changed: explicitly
   update the private runtime SHA only after valid PCM and a successful smoke.
3. Start one native Studio (`caffeinate -i pnpm dev`) and one Worker
   (`caffeinate -i pnpm dev:worker`) with the qualified runtime and flags.
   Retry the existing approved project, not a new import. Inspect logs for
   12 checkpoint-restored events; an accepted fresh candidate may replace
   exactly one scene. Observe actual resource telemetry and any HOLD.
4. Verify caption and motion binding, measured timeline and actual preview
   and final export. Listen to the full narration and inspect visual timing,
   especially Scene 10. Only owner editorial/publication approval releases
   the result. A test fixture, native smoke or database migration cannot
   establish this.

Source tests use synthetic replacement-recognition fixtures and the supplied
actual Scene 10 metadata, not new MLX synthesis or Whisper playback. No live
database or media changed by source qualification. This policy reduces
unnecessary regeneration; it cannot guarantee model pronunciation,
recognizer accuracy, resource availability or editorial quality.


## Segmented recovery successor

Actual worker evidence at `f3eac961`: all 12 checkpoints restored; Small
rejected the original Scene 10. A new complete scene was synthesized
with swap 2,212.69 → 2,469.75 MiB, free pressure 61%, scratch 67.24 GiB.
Both fresh recognizers still disagreed with “oldest queue age.” The
transcripts do not prove which words the actual audio contained.

In the existing ordinary authored Qwen path, after independent recovery
fails, use `english-segments-v1` instead of another full-scene synthesis.
The earlier whole-scene attempt reservation remains intact; other providers
retain previous behavior. Initial recovery of a legacy scene generates a
new candidate partition (no unsafe cutting of original caption windows).
The partition preserves every approved word and punctuation, prefers
sentence and clause boundaries, bounds each segment to 28 words and the
initial plan to 18 segments. Up to six failed segments may each get one
shorter clause partition (or one fresh same-text realization if there is
no eligible boundary). Other verified segments are not synthesized again.
This is recovery, not a change to the initial ordinary narration path.

Speech, primary recognition, alternate recognition and final segment
decision have exclusive private receipts tied to revision, original audio,
exact text, voice, speed and provider fingerprints. On interruption after
staging, reuse measured speech and any completed recognition. An unresolved
synthesis reservation without staged audio stays held; a starting-resource
deferral with no produced speech can release its reservation. Sequential
synthesis and recognition use existing readiness/limits. A Qwen process
is launched separately per missing segment to bound peak resource use;
this trades model-load time for isolation. No new dependency or model.

The original v1 decision required both recognizers to independently match each segment exactly, including
protected values and negation. Assemble only complete accepted segments.
Concatenate validated 24 kHz mono PCM with 100 ms inter-segment silence
plus at most one millisecond rounding padding; offset each measured cue
by the actual sample position, not estimated timing. The original v1 policy validated aggregate script, protected values and normal authored anchor review with both measured records. Evidence contains constituent asset hashes, raw records,
offsets and decision; only accepted assembly replaces the one scene via
the existing lease-fenced checkpoint. Original and other scenes remain
untouched. No claim of independent recognition of the complete assembled
WAV; independent recognition is on the constituent clips. Final listening
must establish natural joins, pronunciation and pace.

The sealed source gate now emits advisory speech risks (long sentences,
notation/acronyms, observed ambiguous technical phrasing and segment
budget). Authors should address these before approval without changing
technical meaning. These are not runtime pronunciation proofs; historical
packages and approved scripts are unchanged.

The four files used in the existing native Qwen fingerprint are unchanged.
No new fingerprint acceptance or schema migration is necessary for this
source change. Verify current fingerprint via the normal production path;
do not overwrite the owner's private runtime digest. Native qualification:
stop idle Studio/Worker, pull reviewed source, run focused source checks,
start the single native pair with local-only flags, retry existing revision
once. Expect retained scene IDs and per-segment events. Inspect any HOLD,
then actual final preview/export and independent listening. Source tests use
real Scene 10 approved text with synthetic PCM and recognition; actual
segment speech and full video rendering were still unqualified at that source checkpoint.

## Corroborated segment recovery v2 — native follow-up

Native job `9280f524-d9ff-4f34-8ec1-f2401e2c828c` at
`be756c9457067357f7135607f89820090b94de5a` restored all 12 original
checkpoints and completed 18 segment synthesis attempts (10 initial, 8
children). Peak reported swap was 3,426.81 MiB, lowest pressure-free
54%, scratch at least 66.21 GiB. No Qwen resource failure; seven of ten
initial passages resolved, but Scene 10 remained held. The supplied
private segment receipts show actual Base/Small disagreements: exact
Base versus “Q age,” exact Small versus “requests reached,” exact Base
versus “cash hit rates.” Both recognizers disagreed on “oldest queue age”
(“all this QH”/“all the QH”). The latter is not evidence of correct speech.

The Qwen-only ordinary authored successor changes the *decision*, not
the v1 segment identity, audio, text or receipt. Every original receipt
checksum, identity, raw recognizer record, v1 dual-exact decision and
PCM are validated unchanged. `segment-corroboration-v2` accepts dual
exact recognition as before, or one independently exact recognizer
with the other corroborating the same sequence: at most two positional
differences (also no more than one fourth of 4–40 tokens), only regular
English inflection endings on a common stem of at least four letters,
or the attested direction-specific “queue age” (Q/cue age) and “cache hit
rates” (cash hit rates) homophones. Protected values, negation, token
count and both provider identities must match. No acceptance when both
recognizers are inexact, arbitrary substitution, missing words, or
an unrecognized protected conflict. Recognition is evidence, not proof
of listening or pronunciation.

The existing six adaptive first splits remain bounded. At most three
still-unresolved completed children with a real clause boundary may
get one additional two-part split (six new maximum calls). No additional
same-text blind retries, no script change, no fresh model or resource
threshold changes. Restored decisions are logged as
`media.caption.segment-restored`; new attempts distinguish
`legacyDualExact` from the v2 acceptance. The actual fixture predicts
only two more clips for this scene: “track oldest queue age” and “and
verify payment outcomes.” They must independently qualify; this is not
a claim that actual synthesis will pass.

The final primary and independent aggregates preserve actual raw
recognizer identities and measured cue text/offsets. Validate the entire
approved text partition, both aggregate records against their constituents,
exact sample-derived offsets and final duration. The unchanged ordinary
authored reconciliation and anchor gate must pass on the primary aggregate
before saving automatic evidence and lease-fenced replacement. This
deliberately avoids an invented mixed recognizer ID or a new checkpoint
schema. A private content-bound assembly receipt allows retry with the
same verified asset ID instead of duplicate WAV writes. No change to
ordinary fresh whole-scene, owner-verified, Kokoro or historical paths.

Source qualification uses supplied transcript text, synthetic PCM/timing
and checksum-valid v1-format receipts: all 18 prior segments are preserved,
only two new clips synthesized by the test double, and a repeat reuses the
same assembly asset; invalid timestamps, mismatched aggregate, stale,
corrupt, semantic and dual-inexact cases held. Actual native synthesis,
full preview/export and independent listening still pending. No new
fingerprint or schema migration; the prior Qwen and Whisper fingerprint
inputs are unchanged. Stop idle native Studio/Worker; fast-forward,
run the focused tests and restart one native pair with the existing
qualified local-only environment. Retry the same revision once. If a
new short clip is still ambiguous, inspect its exact WAV and evidence;
do not erase reservations, blindly retry or auto-approve.


## Reviewable spoken wording and successor checkpoint retention

Native v2 evidence at `06e6bf2b`, job
`9d7c83bd-4cd3-486f-b28c-726eac64628c`: all 12 original checkpoints
restored; previously rejected segments 1, 6 and 8.0 qualified under
corroboration, both 7 children qualified, and only 8.1.0 / 8.1.1 were
synthesized. Peak swap 3,202.81 MiB, minimum reported free pressure 50%,
scratch 66.20 GiB; no resource stop. Scene 10 is still held. The supplied
private recognizer records and WAVs (24 kHz mono 16-bit PCM) show both
recognizers transcribing “track oldest queue age” as “Track all this
QH.” The following fragment “and verify payment outcomes” is exact for
Small but Base omits “and.” Correlated recognition errors do not establish
either the correct spoken words or a defective voice. Do not retry the
same text indefinitely, relax the acceptance policy, or approve it
from the transcript alone.

The shared, advisory `spoken-imperatives-v1` policy proposes bounded
complete-clause alternatives for known technical phrases; it is not
a general paraphraser, pronunciation model or acoustic verification.
The sealed package gate reports the original and suggested narration in
`speechReformulations` without modifying accepted content. Qwen-authored
drafts expose the same choices in Script; apply only after editorial
review, then save and approve normally. The proposed Scene 10 sentence
is “Check how often requests are served from the cache. Monitor database
replication delays. Measure how long the oldest message has been waiting
in the queue. Verify payment outcomes.” All original phrase bindings
are retained; user must review meaning, planned duration and entire script.

After a failed ordinary authored Qwen job with actual raw caption
reconciliation HOLD and complete checkpoints, Media exposes **Create
revised script draft**. The existing fork API rechecks raw measured
identity and hold, rejects stale/altered proposals, and creates a single
editable same-project successor atomically with the original theme,
storyboard visual objects and provenance. No approval or media submission
is automatic. A normal existing fork is unaffected; the new action is
unavailable with another current draft or a frozen/active source.
The original sealed package and approved revision remain unchanged.

On approval and Media preparation, the Worker considers only an immediate
approved same-project authored Qwen parent with failed media and matching
language, voice, speed and complete unchanged scene content. It validates
the existing registered audio bytes/PCM, raw caption record identity
and ordinary measured review before lease-fenced copying. It never
copies owner-recovery receipts or fabricates a new cache fingerprint.
Retained scenes skip Qwen and Whisper and still enter final caption and
animation review in order; changed or unverified scenes use the normal
speech, checkpoint, recognition and measured binding path. If native
checks pass, the current case should retain 11 assets and generate the
changed scene only. This is a prediction, not a native result. Resource
limits, model files, provider identities and fingerprint source inputs
are unchanged. No schema migration or new paid inference.

Native next gate: stop idle Studio/Worker normally, fast-forward main,
run focused source tests and native Studio/Worker typecheck/lint. Confirm
schema 029 and existing qualified private Qwen fingerprint are unchanged.
Start one Studio and one Worker with the previously qualified local-only
flags. Open the existing project, review the scene 10 proposal, create
one revised script draft, review/save if needed, approve and prepare
media. Observe `media.successor.checkpoint-retained` with original asset
IDs, one changed scene's measured media, final anchor review, preview
and export. Do not create another project, retry the held parent or
approve a failed caption by guesswork. Any remaining HOLD requires
specific evidence and owner review. Full playback and publication
approval are separate.

## Contextual recognition of retained speech

The b330c252 native successor retained 11 recordings. The remaining scene
still failed after isolated speech segmentation. The cause of the individual
disagreements remains unconfirmed. The ordinary authored Qwen worker now
tries adjacent audio context automatically after completed clip holds.
It uses existing verified recordings, including eligible first splits, and
the usual PCM assembly with measured pauses. Each window is at most 48
words and 30 seconds. At most six windows are processed sequentially per
eligible recovery, with one recording per model result and both local
Whisper providers. No added TTS, prompt, downloaded model, changed runtime
fingerprint, resource threshold or migration. This performs recognition on
combined audio, without forced alignment.

A complete nonoverlapping sequence must reproduce the script and pass
the existing corroboration, aggregate, timing and anchor checks. Every
context receipt is bound to the component identities and audio hashes.
Retries validate the reconstructed PCM hash and reuse positive and negative
recognition receipts. Missing reserved work or invalid evidence cannot
be treated as accepted. For an unresolved disagreement keep the hold and
inspect the saved evidence. Never infer speech correctness from the script.

Restart the idle worker on the updated source with the existing qualified
local-only settings. Retry the current approved successor once. Look for
context-v1 positions in segment-recovery or segment-restored and an accepted
segmented-recovery event. Inspect the final measured manifest and actual
playback. The original parent requires no changes.

## Reusing verified passages across an authored revision

During segmented recovery, an eligible Qwen successor can reuse a unique,
unchanged top-level passage from the same scene of its immediate approved
parent with failed media. The worker checks project, language, voice, speed,
registered original audio, raw captions and runtime/model fingerprints.
It reads the parent receipt without changing it and rechecks the segment WAV
and both recognitions under the current policy. An accepted local passage
takes priority. Missing or incompatible candidates leave local recovery in
place. Integrity failures stop recovery. No review approval is inherited.

Look for media.caption.segment-inherited in worker logs. The position refers
to the parent plan. Assembly retains source identity, original audio hash and
parent position. The complete successor must still pass measured review.
No schema change, Qwen runtime change or new paid provider is involved.


## Unified scaled-integer recognition (2026-12-31)

Native worker evidence: database-indexing Short, project
`0bae82b9-7472-4b97-bbb3-4a0a62cc9f98`, revision
`c003cdf5-f8a9-431a-8123-15cfc89c6aec`, job
`86b4612d-d30d-4cd4-b14c-6f20f566d26f`. Owner's screenshot shows
approved "ten million" versus raw "10 million" and a minor lexical
recognition difference. Recovery admitted fresh segments but left opening
positions 0 and 0.0 held, and two context windows held. Resource telemetry
reported peak swap 3351.69 MiB, at least 49% pressure-free and 65.98 GiB
scratch. This is a caption HOLD, not a demonstrated memory failure. Actual
segment transcripts and playback are not available in the source test.

The shared `integer-scale-v1` numeric comparison treats a positive bounded
integer coefficient (1–999) and a following `million` or `thousand` as one
exact integer. This covers equivalent spoken, mixed and digit notation
without changing amounts, dropping units or crossing punctuation barriers.
Unsupported/signed/decimal forms are not widened. Recovery admission,
independent recognition, and `segment-corroboration-v3` use the same comparison
and protected values/negation; fresh segment recovery remains available when
original-audio recovery is ineligible. The original v1 `accepted` field is
always validated with the original comparison, and the newer decision is
calculated separately from unchanged raw evidence. Assembly identity keeps
its previous namespace for byte-identical input. No receipt is rewritten.

`script-reconcile-v8` is a fallback only after previous reconciliation
paths fail. It retains the existing edit limits, unique cue alignment,
computation budget, complete approved script, measured timing and anchor
checks, plus matching full protected values and negation. Previous successful
version paths remain unchanged. No model/prompt, policy threshold, provider
fingerprint input, migration, historical asset or approved narration changes.

Source regression: 215 focused tests across six suites passed in the
cloud source mirror (Node 24, not supported Mac Node 22 qualification).
The reconstructed screenshot transcript passes with synthetic timing;
simulated retained numeric v1 receipts re-evaluate with no synthesis or
recognition and unchanged raw bytes; wrong values, negations, and inconsistent
historical receipt decisions remain rejected. Native checkpoint review and
normal Studio retry/preview/export still need verification on the Mac. No
paid inference, live data changes, or publication authorization.

## Database-indexing Short editorial follow-up (2027-01-01)

The native source gate passed 215 tests at the owner’s local `6ba70582`.
Project `0bae82b9-7472-4b97-bbb3-4a0a62cc9f98`, revision
`c003cdf5-f8a9-431a-8123-15cfc89c6aec`, restored the same narration asset
`a6243d10-1262-4741-bc7b-7e91866aee1c`; independent Small Whisper accepted,
reconciliation reported two changes without timing changes, and the exported
portrait 1080×1920 H.264/AAC video decoded successfully (983 frames at 30 fps,
32.7667 s). Last SRT cue ended at 32.740 s. Owner listening review: “ten
million” sounds wrong and the conclusion feels unfinished. The raw ASR and
reconciled transcript are not evidence of pronunciation; an accepted cue does
not override a listening HOLD. The uploaded audio had no detected trailing
silence of 150 ms at −35 dB. This does not prove which phoneme was spoken or
whether original synthesis clipped it.

Shared source correction: ordinary authored native media requests the bounded
`one-second-v1` timeline closing hold. No Qwen adapter/runtime fingerprint,
caption equivalence, voice profile, DB schema, resource guard or existing
manifest changes. A successor in the same project replaces the ambiguous
illustrative opening with a search through millions of orders (matching
existing SQL/record visuals), retains the middle, and closes with indexing
frequently searched columns, measuring the result and balancing write cost.
The two affected phase/motion anchors and final panel copy are synchronized.
Preserve the original package, approved revision, asset and export; only fork
and PATCH the editable successor using the exact current edit version. Never
automatically approve it. The authored data is verified against the existing
native schema before fork and after the edit. Retain the actual new recording
and verify the final spoken words and settling visual in the new export. No
new paid inference or model installations. Source checks are not Mac runtime,
actual speech, render or editorial qualification.
