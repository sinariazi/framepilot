# Scene captions (FP-013)

Initial provider: whisper.cpp CLI with the base.en GGML model (English). See https://github.com/ggml-org/whisper.cpp and https://formulae.brew.sh/formula/whisper.cpp. Whisper supplies approximate timed transcription segments, not guaranteed word-level forced alignment. The source narration is retained for manual comparison; transcription is not silently replaced with script text. No cloud fallback.

From repository root on macOS:

```bash
brew install whisper.cpp
command -v whisper-cli
mkdir -p models/whisper
curl --fail --location --output models/whisper/ggml-base.en.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/0b364b566045a405be7225ee1e415a073e04da77/ggml-base.en.bin
shasum -a 256 models/whisper/ggml-base.en.bin
```

Model files stay in ignored models/. On 2026-12-01 the installed file SHA-256 matched the [upstream revision metadata](https://huggingface.co/ggerganov/whisper.cpp/blob/0b364b566045a405be7225ee1e415a073e04da77/ggml-base.en.bin). From the repository root run `shasum -a 256 -c docs/model-checksums.sha256` once all three models are installed; this checks publisher-hosted metadata, not an independent signature. Homebrew version is not pinned yet. The default executable is whisper-cli; an operator may override WHISPER_PATH in the shell. Default upstream acceleration is allowed (Metal on supported systems). Keep Ollama unloaded. The adapter uses FFmpeg to convert verified non-silent PCM audio to 16 kHz mono PCM, verifies duration and invokes Whisper using argument arrays, four threads, maximum segment length 64 and split-on-word. No text/paths from AI become CLI arguments. Processes have a 120 s timeout and support AbortSignal; temp files are cleaned on normal completion/handled failures. Audio size remains bounded by the asset store.

## Generate and export

```bash
pnpm --filter @framepilot/media captions:scene generate habits-demo habit1
pnpm --filter @framepilot/media captions:scene export habits-demo habit1
```

The generated JSON at data/cli/habits-demo/captions/habit1.json binds scene ID, narration SHA-256, language, audio asset ID, hash and duration. The editable cues are scene-relative integer milliseconds. IDs must be unique, cues ordered and nonoverlapping within audio duration, text nonblank and plain single-line (no control characters, markup or timestamp delimiters). A small final timestamp overshoot up to 250 ms may be clipped to audio duration; larger errors fail. The adapter rejects empty transcription. The record is the source of truth; manually edit cues, then run export again to validate and write SRT/VTT. Existing caption JSON is not overwritten by generate unless --replace is explicit. Export checks current speech and storyboard; stale records fail. Existing SRT/VTT derivatives may be outdated after edits or regeneration until explicitly exported again. Each write is atomic, but the two export files are not a transaction.

Review the transcription against actual playback and original narration. Correct text/timing as needed, re-export, and verify cues fit the measured audio. Use real audio habit1 from FP-011. For integration verification generate captions on habit2 too if desired. Final visual synchronization in rendered video is FP-015, not claimed here. No global scheduler or multi-user security boundary; stale locks after forced process termination require operator cleanup.

Status: FP-013 verified. 177 tests and workspace checks passed. whisper.cpp 1.9.6 generated three cues each for habit1 (6488 ms) and habit2 (461 ms). All cues fit measured audio. Corrected “Patients” to “Patience” manually, retained timing, exported SRT/VTT and rejected a deliberately invalid 10000 ms end. Precise audiovisual synchronization remains FP-015.

## Whisper boundary normalization

Observed on Docker ARM64, 2026-11-30: a 7027 ms scene produced offsets 0–4440, 4440–4440, 4440–6800 with the middle fragment `better.`. A nonempty zero-duration fragment at the exact end of a preceding cue is now appended to that cue, preserving text and existing positive-duration timestamps. Unattached zero-duration fragments, reversed timestamps, overlaps and invalid text remain errors. Strict final cue validation is unchanged. Caption provider fingerprints include the parser source, so corrected code invalidates earlier caption cache keys; speech cache keys are unchanged. Existing frozen manifests remain unchanged. Maintainer confirmed real retry success: all six scenes prepared, the word better. retained, and synchronized preview played. Maintainer subsequently confirmed all 323 tests and workspace/API checks passed.

## Isolated Studio Small English candidate (FP-060)

`FRAMEPILOT_STUDIO_WHISPER_MODEL=small.en` explicitly selects the verified `models/whisper/ggml-small.en.bin` in Studio worker media preparation and scene regeneration. The default remains `base.en`. Readiness, actual provider identity and caption-cache fingerprint follow the selection; the separate channel narration and historical CLI paths remain Base. The isolated review runner mounts the Small model read-only and performs the exact retained queue WAV preflight in the actual Linux worker before one Detailed technical Studio submission. SHA-256: `c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d`. No implicit download, fallback or production activation. Candidate runtime qualification pending.

## English number formatting in measured captions

For verified Kokoro English scripts written without digits, a Whisper cue containing digits must match the complete scripted wording after expansion of standalone unsigned integers from 0 through 9,999. A single thousands comma is allowed. The conjunction “and” is optional inside a hundred with a remainder. A different value, changed negation, sign, decimal, ordinal, range, percent or unrelated edit in that cue holds reconciliation. Scripts containing digits retain the existing protected-term comparison.

Only derived records using this path carry `script-reconcile-v2`. Equivalent numeric formatting costs zero lexical edits. Changes remain reviewable. The raw record, cue IDs, measured boundaries, stored speech and approved script stay intact. Other cues retain the bounded alignment checks.

For English scripts without digits, the same exact comparison recognizes HTTP versions 2 and 3 written with a slash, space or no separator and an optional zero minor version. For example, “HTTP/2” matches “HTTP two”. Other protocol names, nonzero minor versions and changed numbers do not qualify for this expansion. The conversion applies within a single measured cue. It does not change the raw transcript or move animation anchors.

## Batch caption review and English notation (v3)

The v3 candidate supersedes the earlier integer-only and HTTP-specific
comparisons. For eligible verified Kokoro English and raw Whisper scenes,
bounded monotonic reconciliation compares exact canonical numeric values on
both sides. Supported representations include ordinary English cardinals
through 999,999,999, optional conjunctions in supported spoken numbers,
hyphenated tens, grouped digits, HTTP/2 and HTTP/3, limited exact decimals,
percent, milliseconds and requests per second. Unsupported forms and changed
protected values still hold; this is neither arbitrary text replacement nor
word-level forced alignment. Corrected cues retain all original IDs and
measured boundaries. Existing approved scripts and raw recognition evidence
remain immutable.

The normal media worker first stores every verified speech and raw caption
checkpoint. Only then does it review the complete batch under the existing
authored-motion/queue-example policy. Deterministic reconciliation or authored
caption-anchor holds are collected across all eligible scenes, recorded
together, and stop the job without repeated automatic attempts. Other
speech, storage, validation and provider failures retain their existing
behavior. Studio's failed media view exposes the eligible holds, scene
numbers, reasons, approved narration, recognized transcript and stored audio.
It does not bypass review, modify captions, or unlock the render. Previously
completed manifests are unchanged.

### Qualify an existing failed revision before building images

On the local ARM Mac, with Docker Desktop running and no queued/running jobs:

```bash
caffeinate -i bash scripts/qualify-caption-batch.sh REVISION_UUID
```

This command reads the approved revision and saved checkpoint records from
Postgres and uses the active Worker image, current candidate media source,
read-only existing assets and base English model files in a disposable
network-disabled container. Its own writable layer and normal image home
match the ordinary Worker runtime; all mounted live assets, models and
candidate sources remain read-only. The disposable container is removed at
exit. Missing speech and captions are measured in temporary storage. The
report includes the expected/verified scene counts, reused and newly measured
records, all measurable reconciliation/anchor holds and unqualified scene IDs.
If speech synthesis fails, one isolated diagnostic repeat reports only the
allowlisted Python exception class, exit code or termination status. The
production provider and cache fingerprint are unchanged. A nonzero exit means stop and investigate
before building new application images. No database update, hosted inference,
render, production container replacement or stored asset change is performed.
The qualification does not replace full media/timeline/preview/render review
and cannot guarantee that fresh inference after deployment is bit-identical.

Owner evidence: the first isolated run at source 9930fd09 read all 19 saved
checkpoints but failed when attempting fresh Kokoro synthesis for scene 20.
The exact seven measured scene 19 captions (0–20120 ms) and both authored
anchors pass the v3 regression without timing changes; actual WAV verification
remains on the Mac. The isolated runtime was adjusted to preserve the normal
image home and disposable writable layer; the precise cause of the earlier
Kokoro failure is unconfirmed until a new isolated run. A complete 31-scene
report with qualified=true remains required before preparing application images.

Follow-up Mac evidence at d22c4077: all 31 scenes produced verified speech
and raw captions (19 reused, 12 newly synthesized/aligned in isolation).
Thirty scenes passed review; the sole hold was lb-07, where Whisper rendered
the approved technical phrase “layer four balancer” as “layer for balancer”.
There was no runtime failure, no unqualified media record and no live write.
The v4 directional recognition comparison now recognizes that specific
English networking homophone only when the approved narration contains
“layer four/4 [load] balancer(s)” and the raw phrase has the same narrow word
context, even across fixed cue boundaries. It does not globally turn “for”
into a number, authorize numeric mismatches or alter raw recognition.
The remaining full alignment, protected-token, uniqueness and anchor gates
are unchanged. Output using this repair carries script-reconcile-v4;
unchanged paths retain their existing versions. Source tests use the exact
reported combined scene-7 transcript and reconstructed boundaries, not a
claim that the precise measured cues were supplied. Repeat isolated full
qualification before preparing the updated normal image pair.

## Protected caption multiplier equivalence

Treat equivalent written and spoken integer multipliers
such as hundredfold and 100-fold as the same protected
semantic value in the shared caption reconciliation
engine.

Preserve magnitude, units, negation, raw recognition,
audio identity and measured cue timestamps. Never
relax alignment thresholds to bypass a caption HOLD.

When media preparation stops after synthesis, inspect
the actual approved narration and recognized captions
before changing the script, voice or renderer.

Correct shared normalization defects through regression
tests and retry the existing revision using verified
audio and raw-caption checkpoints where available.

Michael remains the selected narration voice for the
authored production profile. Do not switch voices to
work around caption reconciliation defects.

## Measured cross-cue lexical compounds (script-reconcile-v5)

Actual 12-minute Monolith vs. Microservices production (revision
`3ba569d6-0713-401c-a8ee-020f1b836460`, scene `mono-long-20`) stopped
after all 29 raw media checkpoints were stored. Whisper split the approved
word “follow-up” at 4620 ms into “follow” / “up actions.”, and also joined
“A saga” and misrecognized “a compensating”. The old whole-word alignment
could not allocate the approved word to two fixed cues.

The shared reconciler tries its existing path first. Only if no full
alignment exists may it try a bounded alternate tokenization for an
approved alphabetic hyphenated compound with an exact matching adjacent
raw cue boundary. It retains the hyphen on the first cue and preserves
the second fragment in the next cue. Raw recognition, measured cue IDs
and times, narration and WAV identity, uniqueness, protected semantic
tokens, edit limits and phrase-anchor gates remain intact. No general
word-splitting, relaxed similarity, numeric/negation exceptions, invented
word timings or channel/topic/voice-specific override. Existing ordinary
alignment versions and historical rendered artifacts remain unchanged.
The v5 path is shared by eligible English reconciliation in authored
shorts, documentaries and other channels; it does not change eligibility
or claim multilingual or arbitrary provider support.

Source evidence: exact nine reported raw cues (0–23880 ms, 24135 ms
audio duration), narration hash, actual record identity, shared batch
review and anchor checks; unrelated lexical compound and protected
semantic HOLD regressions. 128 caption reconciliation/phrasing tests
passed in the isolated source workspace, as did media typecheck. The
actual WAV was not available for listening or checksum verification.
Native Mac qualification and the real 29-scene retry/export remain
pending. Retry the existing approved revision through normal media
preparation; preserve checkpoints and verify their identity, then inspect
the actual output. Never edit stored raw caption rows or regenerate a
film to work around this false HOLD. Genuine recognition mismatches
remain reviewable HOLDs.

## Exact measured recognition variants (script-reconcile-v7)

On 2026-12-29 the owner-reported Kafka documentary (project
`2f590284-d7d9-450d-8d42-12f28ab5beea`, approved revision
`ad2cd92d-e521-4483-8c23-2272d7bbadb0`, source `09984f48`) stopped
at 90% with all 31 caption checkpoints stored. Four actual held records
were exported read-only: scenes 7, 13, 14 and 16. The exact narration,
raw cue text, measured boundaries, and authored anchors are retained in
the regression. The owner supplied metadata, not WAV bytes.

The existing reconciliation paths take precedence. Only a failed ordinary
and applicable compound alignment can try the shared v7 comparison:
positive bounded integer coefficients followed by thousand/million,
standard acknowledgments/acknowledgements spelling, and narrowly
contextual observed in-sync-replica and technical write/right recognition
variants. A new success requires identical canonical tokens per cue and
a unique full-script monotonic alignment. All protected values, cue IDs
and times, original edit limits, computational bound, reviewed speech
identity and authored anchors remain enforced. The raw record is never
rewritten; the derived caption provider records script-reconcile-v7.
Earlier successful versions remain unchanged. The new fallback is not a
general ASR substitution or permission to waive a genuine hold.

Source evidence: all four exact reported records reproduced HOLD before
the change and passed shared reconciliation/batch review and authored
anchor resolution after it (same raw records and cue boundaries).
153/153 focused Vitest tests (reconciliation and phrasing), focused
TypeScript and lint/format checks passed in an isolated source workspace
with current relevant source and existing dependencies. This is not a
native Mac qualification, actual WAV verification or export approval.
Run native media typecheck/lint and focused tests, ensure jobs idle,
restart the native Studio/Worker from the qualified source, retry the
same approved revision via normal Media preparation. Check checkpoint
reuse and the full result; preview and review actual narrated export,
including the four repaired scenes. No regeneration, migration,
publication or paid inference was performed by this source correction.

## Explicit owner-verified caption recovery (v1)

The API retry crash-gap Short (project `6e4d1e21-95d8-4a4b-8a52-2114ba01d4f0`,
approved revision `a9b46828-148f-45ac-af81-53323cb94088`) stored six of six
raw checkpoints and held scenes charge-02 and charge-06. Both Base and
Small English recognized the technical word or numerical phrase incorrectly;
the owner listened to the exported saved scene WAVs and confirmed the
intended pronunciation. No new automatic lexical or numeric exception is
authorized by that review.

The ordinary failed Media panel now exposes a cue-by-cue recovery editor
only for an approved, unfrozen revision with all raw checkpoints present.
Listen to the exact saved recording, correct each cue within its measured
window, and explicitly confirm the full corrected text. The concatenated
cue text must match the complete approved script exactly (apart from
whitespace); no changed numbers, negation, words, cue IDs, or timestamps
are accepted. Automatic reconciliation remains unchanged. An explicit human
confirmation is not automatic ASR evidence or word-level forced alignment;
actual playback review remains mandatory. If correct text cannot fit the
existing windows or the voice actually said something else, leave HOLD and
use a normal successor draft or an independently qualified timing recovery.

A versioned immutable receipt contains the revision/scene IDs, exact audio
asset ID and digest, hashed validated raw caption record, the original raw
record, corrected cue texts and listening confirmation. It is published
atomically, without overwriting existing evidence, in
`<dataDir>/caption-recovery/<hashed-revision>/<hashed-checkpoint>.json`.
Include this private directory in data-root backups. Receipts are kept as
local review evidence (not source files or new registered exports); current
video purge does not reclaim them. No database migration or raw-checkpoint
rewrite is needed. A different review of an already accepted exact checkpoint
requires a new revision or the ordinary immutable post-prepare caption
editor; do not edit the receipt manually.

On Retry media preparation the worker detects the receipt directory.
Same-settings retries of an unfrozen revision retain its scene checkpoints.
An earlier retry bug deleted those rows before the recovery worker could
read them (observed scene 1 failure). Recovery now prefers authoritative
revision rows and restores missing rows from the exact fingerprinted
project cache. Before any restoration, **all** scenes must validate against
the approved narration, settings, registered non-silent WAV bytes and
raw caption binding; every stored owner receipt must match. Restoration
uses the existing job lease and does not write new cache artifacts or
regenerate narration. A missing, invalid or stale checkpoint fails closed
with a scene ID and a specific reason code. All measured anchor, timeline,
choreography and manifest checks still apply.

## Bounded automatic caption recovery (independent-whisper-exact-script-v1)

After ordinary caption review, the shared worker can run at most six
secondary recognition attempts per media job, only for eligible English
Qwen/Kokoro reconciliation HOLDs without an owner receipt. It selects the
other locally installed, checksum-verified Whisper Base/Small English
model. No download or paid inference; no script prompt that could bias the
recognition. The original transcript must already agree on protected
values, units and negations and be within a bounded token distance (20%,
at most six edits). The candidate must independently recognize the entire
approved script in canonical tokens and pass the existing measured
caption and anchor checks. A numerical discrepancy, negation mismatch,
unavailable alternate model or failed validation remains HOLD. Owner
receipts take precedence; no secondary recognition is necessary for the
two already-approved scenes of the current Short.

Every valid secondary result is recorded independently in
`<dataDir>/caption-automatic-recovery/<hashed-revision>/<evidence-hash>.json`
with primary and candidate records, exact audio/narration binding, model
digest, decision and accepted cue timing. Raw checkpoints are never
replaced by the secondary record. Accepted candidates use their own
measured cues and the ordinary timeline/choreography compiler. Repeated
jobs may repeat the bounded secondary pass; this is not guaranteed
word-perfect recognition or automatic editorial approval.

The optional scoped engineering command
`pnpm --filter @framepilot/worker exec tsx src/recover-caption-media.ts <project-id> <revision-id>`
runs the existing canonical prepare-media job once. Stop the idle native
Studio and Worker first, keep PostgreSQL running, load the qualified
private environment, and disable hosted generation/recovery. The command
requires a failed approved unfrozen revision, receipts, and no active jobs;
it does not import, regenerate speech, render, or publish. Restart the
ordinary applications after recovery to inspect the manifest and preview.

Source verification on reconstructed remote parent `a0a3a53a`: 213
tests in eight focused suites passed, including six-scene mocked-storage
integration with real synthetic PCM bytes, the actual authored scene
contracts, Qwen and Kokoro provenance, raw evidence, missing/stale records,
numeric and negation rejection and recomputed measured anchors/timeline.
Scoped TypeScript (production worker and transitive source, recovery CLI,
integration and API tests) passed. This is not a native Mac live database,
Whisper model, actual recorded WAV, render or editorial qualification.
No live database or historical production changes and zero paid inference.

Source qualification: 204 tests in seven suites (reconciliation, actual
reported transcript fixtures with reconstructed cue boundaries, phrasing,
Qwen batching, caption operations, mocked local API and recovery API with a
synthetic PCM fixture) passed. Scoped media/schema/API/client TypeScript
check and TypeScript ESLint recommended checks passed. Native Mac
whole-workspace checks, live isolated DB/browser interactions, exact
checkpoint receipt binding and actual rendered output are pending. The
owner must verify timed captions in Studio rather than relying on the
synthetic cue timestamps in tests. No paid inference or live data mutation.

### Successor automatic recovery

For the ordinary authored path, complete retained same-settings rows are strictly verified before inference. Independent recognition admission allows at most 24 token edits and 20% of the approved tokens (protected values and negation unchanged); acceptance still requires full canonical token agreement and measured anchors. On unsuccessful independent recognition, an eligible authored scene may receive one fresh same-script candidate per job, with a durable reservation per original recording and independent exact recognition by both existing local Whisper models. The lease-fenced replacement changes only that scene; old raw evidence and audio identity remain traceable. See [production reliability](production-reliability.md). This is not permission to fabricate captions or ignore a genuine speech defect.


For the ordinary authored Qwen path, the segmented successor replaces whole-scene fresh recovery with bounded exact-text passage generation, independent recognition with versioned corroboration, and sample-offset assembly. The current v2 policy requires one exact and one narrowly corroborating recognizer (or both exact), preserves v1 receipts and requires ordinary primary aggregate reconciliation and anchor review. See the [v2 native follow-up](production-reliability.md#corroborated-segment-recovery-v2--native-follow-up). The original source and previous attempt evidence are preserved; see [production reliability](production-reliability.md#segmented-recovery-successor).
