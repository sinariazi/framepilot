# FP-058 — Narration-synchronized choreography

## Caption-grounded planning and compilation

The existing Whisper pipeline supplies audio-derived caption segment
timestamps, not exact word alignment. Use the existing measured audio
manifest as the input. The AI selects bounded typed visual actions,
existing node or directed edge IDs and inclusive caption segment IDs.
It never calculates frame timing. The compiler converts measured
caption boundaries into half-open scene-local frame ranges at the
actual output FPS. Consecutive actions anchored to the same window
share that interval sequentially. Distinct windows cannot overlap.
Actions with insufficient visible frames, invalid targets, temporal
prerequisite violations or stale creator-owned animation are rejected.

The detached proposal retains the exact scene, caption segments,
audio asset ID and hash, measured duration, frame rate and frame
count for future snapshot fencing. It preserves the approved
storyboard and accepts explicit cue edits through the same compiler.
Callers must independently verify audio bytes and current source
identity before applying a proposal. No silent retiming, synthetic
fallback or fabricated word timestamps. No exact speech alignment
claim. The model remains responsible for semantic relevance.

The existing flow planner and renderer are unchanged. Qwen reasoning
is enabled only in the new planner, with a 4096-token limit, a maximum
of 12 cues and one bounded corrective retry. All supported existing
typed animation actions are available. The first implementation
serializes actions sharing a window; concurrent choreography and
phrase-level alignment remain outside this initial scope.

## Integration boundary

Storage lifecycle and Studio currently require the frozen manifest's
scene objects to equal the approved storyboard. Do not weaken that
invariant or replace an approved scene with generated choreography.
A subsequent integration must freeze a separate validated resolved
animation binding, preserve explicit creator animation, fence against
the source audio/caption snapshot, and use the same effective scene
in preview and native rendering. Caption edits and selective media
regeneration must not leave stale generated timing. Approved historic
snapshots must remain reproducible without AI inference.

Source tests, actual model/media qualification and integration remain
pending. No dependency, database or production deployment changes.

## Initial local source verification

At `cd2f59bd264978e48ba0f9183f6ee9681e98d6a3`, typecheck,
lint, 22 focused tests and 1,145 full regression tests across
107 files passed. Formatting alone failed in the two new TypeScript
files. The exact five Prettier corrections from the local diagnostic
diff have been applied; only whitespace and trailing commas in
function calls changed. Final source checks remain pending.
No actual model inference, narrated render or production integration
was exercised by these tests.

## Live narrated qualification

Source verification at `0d4118ebab17dde7e651f7dc2840634b52f0fd6f`
passed formatting, typecheck, lint and all 1,145 tests across 107 files.
The isolated harness `scripts/fp058-live-qualification.py` uses real
Kokoro synthesis, verified PCM, Whisper caption records, Qwen3:4b
caption-grounded planning and the existing Remotion composition.
It checks exact packet sequences, caption-window bounds, native
H.264/AAC metadata, full decoding, non-silent audio, event midpoint
stills, model release, and unchanged production and source. The
render projection is detached qualification evidence only; it is
not an approved revision or production manifest. All generated
assets are isolated under a fresh tmp directory. No exact word
alignment, human audiovisual acceptance, automatic workflow or
production deployment is certified. Local execution pending.

## First live attempt and bounded flow correction

At `f8cc84d247ee1ff207d3158242e5b15d147f4ae2`, typecheck,
lint and 1,145 tests passed. Kokoro and Whisper completed for both
fixtures, but neither Qwen response completed normally. The prior
provider error did not expose the completion reason; length exhaustion
is plausible, not confirmed. No new MP4 was rendered. Prior evidence,
model release, production and source checks passed. Evidence:
`tmp/fp058-live-2fhxr96f`; manifest SHA-256
`42a2124c26805c39549d73cae0c8d1634140498d7a387729c1d29469df0c2109`.

Flow diagrams with declared edges now use a packet-only inference
grammar and concise transfer-specific instructions. The existing
mixed-action compiler and general planning path are preserved. Flow
requests opt into a 12,288-token context, with 4,096 output tokens
initially and 8,192 on the single corrective attempt. Only explicit
length exhaustion or existing schema/JSON failures are retryable;
other incomplete responses fail closed. No truncated JSON is accepted.
The provider reports fixed length diagnostics and token counts without
exposing model reasoning. Other callers retain their previous defaults.

The local harness applies a five-minute inference timeout and a bounded
30-minute overall media/planning deadline. The exact two reported smoke
formatting fixes are also included. No model change, dependency change,
production workflow integration or deployment. Local requalification
remains pending.
