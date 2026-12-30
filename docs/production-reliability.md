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
