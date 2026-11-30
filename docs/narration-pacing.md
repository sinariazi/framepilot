# Narration pacing (FP-047)

Slice 1 replaces the original 55–150% word range with an 80–115% planning range. English remains 120 words/minute; German 110, Spanish and Italian 130, French 125, Dutch 115. Other languages use a 120-word/minute fallback. These are configurable-in-source heuristics, not measured language-specific performance claims. Kokoro currently supports English only. Intl.Segmenter counts words; non-space-delimited languages may require different pacing units later.

A 30-second English brief targets 60 words, allows 48–69, and requests one bounded full-script repair when outside that range. No narration is truncated or automatically accelerated. Existing reviewed scripts may still be passed to visual generation without the new word budget; structural/language validation remains. Scene allocations still sum to requested duration and measured audio remains authoritative. Prompt version 1.1.0 records the changed generation behavior.

Verification pending: real model results, measured narration and total video duration tolerance, actionable Studio warning, representative short-form acceptance. Tightening the generation range may increase repair failures on small models; this must be measured before declaring acceptance.

## Measured duration review (slice 2)

Studio compares the frozen prepared video timeline (frames / fps) with the revision brief target. The inclusive tolerance is ±10% or two seconds, whichever is larger. Summed measured narration is displayed separately; the timeline includes inter-scene pauses and frame rounding. A deviation outside tolerance produces a non-blocking editorial warning with a link to fork the approved revision. The creator may adjust narration or review supported speech speed, then approve and prepare again. No audio truncation, automatic acceleration, database migration or mutation of existing snapshots is introduced. A previously prepared manifest can be reviewed immediately. Actual exported duration is separately verified by FFprobe in the existing render pipeline.

## Pause-aware planning (slice 3)

Production currently inserts 250ms after each non-final scene. Generation now reserves that time before calculating the word budget (30s English, three scenes: 59 words, allowed 48–67). Scene allocation includes estimated speech and pause weights, retains the one-second minimum and sums to the requested duration in tenths of a second. The policy mirrors the current worker pause setting; it is not a new runtime pause or a measured guarantee. Existing approved revisions and frozen timelines are unchanged. Prompt version 1.2.0 records the revised budget. Real short-form checks remain necessary.

## Corrective slice — advisory word budget (1.3.0)

Real 30-second compound-interest generation failed at the hard 48–67 word gate after bounded repair. Structural checks remain mandatory, but the word range is now a preference. One repair is attempted with actual word-count feedback. If both valid scripts miss the range, retain the one nearest the range (ties retain the first). If repair yields invalid JSON or a structurally invalid script, retain an already validated candidate. Transport errors and cancellation still propagate. No invalid script is published or narration truncated. Studio's measured timeline warning remains the editorial acceptance mechanism. The worker logs generation stage, code and attempt counters without raw model content or exception messages. The 15-second portrait test rendered 12.9 seconds with a correct warning; 30/60-second retest pending.

## Production results — 2026-11-30

Measured timelines: 15s target → 12.9s; 30s → 37.63s; 60s → 44s. None within the review tolerance. Both short and long warnings observed on the first two tests. For the third, measured review and synchronized preview confirmed after the Whisper boundary normalization fix; shorter-than-requested actionable warning subsequently confirmed. Do not interpret successful generation as duration accuracy. Recommend a separate measured-audio-informed rewrite workflow with creator approval, bounded attempts and immutable existing snapshots.

Final acceptance: maintainer confirmed all 323 tests and workspace/API checks, and all three actionable warnings. FP-047 meets its documented warning-or-tolerance criterion; automatic accuracy remains FP-049 follow-up.
