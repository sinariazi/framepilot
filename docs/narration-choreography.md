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

## Live narrated technical qualification accepted

At `71253c25d5354057569086d649ea2cc05e75b31e`, formatting,
typecheck, lint, 90 focused tests and all 1,149 regression tests
across 107 files passed. Both actual Qwen3:4b responses completed on
their first attempt with 2,853 and 1,840 output tokens respectively.
All seven required directed packet transfers were generated in order,
without unrelated transfers. Each transfer was anchored to its
corresponding caption segment. The compiled ranges (half-open,
30 fps) were 0–100, 100–171, 171–255 and 255–338 for agent;
0–101, 101–162 and 162–236 for distributed.

Measured narration was 11,274 ms and 7,893 ms, with 339 and
237 rendered frames respectively. Both native H.264/AAC exports
passed metadata and complete audio/video decoding. Decoded peaks
were −8.8 and −8.1 dBFS. Inference elapsed times were 92.863 and
74.377 seconds. All seven technical checks passed, including model
release and unchanged production and source.

Evidence: `tmp/fp058-live-9_ayshmr`; manifest SHA-256
`95687cb773bb542e1b992098ced5f1b65d4ed8d9c3ed14c14865085129c2643f`.

Manual audiovisual review remains pending. Caption-derived timing
bounds are verified, but spoken word-level accuracy, perceived
synchronization, caption readability and preview seeking are not
yet certified. This detached qualification does not certify
automatic workflow integration, editing, regeneration isolation
or end-to-end cancellation. FP-057 and FP-058 remain open.

## Independent uploaded-video review

Both supplied native MP4 files matched the SHA-256 values recorded
in the successful technical qualification. Both streams of each
video were independently decoded in full. Metadata confirmed
339 landscape and 237 portrait frames at 30 fps, H.264 video,
48 kHz stereo AAC audio and zero stream start offset.

Reviewed 21 agent and 16 distributed sampled frames, covering
event boundaries and intermediate packet positions. The seven
caption-to-event associations match the render-props JSON and
the visible active routes. Caption changes follow the same
half-open frame ranges as the packet events. The maximum measured
caption-boundary quantization error is 26.7 ms. All five internal
transitions occur within 31 ms of the end of corresponding
detected audio pauses (FFmpeg silencedetect, threshold -40 dB,
minimum duration 150 ms). This is an acoustic timing proxy, not
word-level alignment or an assessment of spoken pronunciation.

Captions are readable with strong contrast and no observed diagram
overlap. The caption reservation reduces diagram size, particularly
in portrait, and leaves unused space. Motion remains packet-centric;
documentary polish is deferred. Sampled visual review and measured
audio timing are accepted within this scope. Continuous listening,
perceived audio quality and exact speech alignment were not assessed.
The uploaded render-props files were inspected for consistency,
but their original evidence checksums were not independently supplied.

Next implementation: integrate resolved choreography into frozen
media manifests without changing approved storyboard scenes, and
ensure shared preview/export behavior, cue editing and stale-source
protection during regeneration. FP-057 and FP-058 remain open.
No production deployment.

## Frozen media integration (source implementation)

The shared schema compiler now validates the same cue timing used by
the AI planner, persistence and explicit edits. A separate optional
resolved choreography binding stores the source revision, original
scene, measured audio identity/hash, captions, FPS, duration, cues
and compiled animation. Manifest parsing rejects stale sources or
non-reproducible compiled plans. The approved storyboard scene is
unchanged. Standard preview/render uses a validated effective scene;
brand and illustrated rendering project the same effective scene
before removing audio from the visual-only projection.

Automatic media preparation is enabled only for unanimated semantic
flow diagrams with declared edges, matching the actual qualified
inference path. Other scene types and creator plans are preserved.
Regenerating a bound scene removes its stale binding and replans it
before publication. Unaffected scenes retain their exact bindings.
Caption edits with unchanged caption identities/text recompile timing;
changed text or identities require explicit cue data. The existing
caption edit request accepts explicit typed cues. Studio cue editing
UI, real database and browser qualification, cancellation acceptance
and continuous audio review remain pending. No migration or deployment.

Studio's existing snapshot-fenced caption editor now exposes typed
choreography controls for bound scenes. Explicitly reviewed cue edits
are stored as creator-owned. Regeneration may retime creator cues
only when the new captions preserve their identities and text;
otherwise it fails closed and leaves the previous snapshot current.
No silent AI replacement of creator cue selections. Source checks
and actual UI/database qualification remain pending.

Regression coverage now includes source/plan tampering, explicit cue
editing, snapshot conflict, standard and split render projections,
automatic worker selection, selected-scene regeneration and fail-closed
cancellation/inference behavior. These tests are committed but not yet
executed on the local repository.

## Integrated source acceptance and final qualification harness

At `1dbbbf68230e4e9f75245c229eacce3a3999e183`, all 1,161 tests
across 108 files passed, together with workspace and E2E typecheck,
lint, formatting and repository integrity. The final qualification
harness starts an isolated PostgreSQL instance and runs the actual
media worker on both orientations, with a second unaffected scene.
It exercises selected narration regeneration, a real claimed-job
cancellation publication fence, real HTTP Studio preview seeks and
creator cue editing against that same database, reconnect validation,
stale snapshot rejection and detached native rendering of the
database-frozen manifests. No intercepted API or synthetic audio.
The database and media fixtures are isolated and production identity
is checked before and after. Native rendering uses the existing
composition directly to avoid writes to the production CLI scratch
directory. This does not certify standard or branded worker export
publication or mid-inference cancellation. Local execution pending.

## Integrated functional qualification passed

At `bdf2d19db5db8fc0e77982d76e25a598d699028f`, all 11
integrated gates passed, including real worker media preparation and
selected narration regeneration, real Studio HTTP/browser interaction,
PostgreSQL persistence, two native exports with complete audio/video
decoding, fixture cleanup, and unchanged source and production.
The claimed-job cancellation publication fence passed in both cases.
All 1,161 tests across 108 files, workspace/E2E typecheck, lint and
script syntax checks passed. Ollama was unloaded at the end.

Evidence: `tmp/fp058-integration-s95swa15`; manifest SHA-256
`314426527896d2a8f78e1ab882536cfd9595217e9253d56273798c24712a1065`.

The two new qualification files needed Prettier corrections; the
exact diagnostics have been applied without changing runtime source
or test assertions. Final source formatting verification is pending.
Retain the successful integrated evidence; no repeat AI inference or
native rendering is necessary for formatting-only corrections.
Standard and branded worker publication, mid-inference cancellation,
continuous listening and exact word alignment remain outside this
qualification. No production deployment.

## Final functional acceptance — 2026-12-06

At `829e9cba44278dc6c56ed1dd3229cbaf0ed2b1b3`, formatting,
all ten workspace typechecks, E2E typecheck, lint and all 1,161
regression tests across 108 files passed. All retained integration
evidence checksums and all 11 qualification gates were verified.
The successful media qualification at `bdf2d19` was not repeated
for formatting-only corrections. The repository remained clean.

Evidence: `tmp/fp058-integration-s95swa15`; manifest SHA-256
`314426527896d2a8f78e1ab882536cfd9595217e9253d56273798c24712a1065`.
FP-057 and FP-058 are completed within their qualified functional
scope. Exact word-level alignment, continuous listening, actual
standard/branded worker export publication and mid-inference
cancellation remain outside this certification. Applicable remaining
production checks carry forward to FP-059. No production deployment.
