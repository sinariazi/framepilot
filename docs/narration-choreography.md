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
