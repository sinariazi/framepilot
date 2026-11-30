# Narration pacing (FP-047)

Slice 1 replaces the original 55–150% word range with an 80–115% planning range. English remains 120 words/minute; German 110, Spanish and Italian 130, French 125, Dutch 115. Other languages use a 120-word/minute fallback. These are configurable-in-source heuristics, not measured language-specific performance claims. Kokoro currently supports English only. Intl.Segmenter counts words; non-space-delimited languages may require different pacing units later.

A 30-second English brief targets 60 words, allows 48–69, and requests one bounded full-script repair when outside that range. No narration is truncated or automatically accelerated. Existing reviewed scripts may still be passed to visual generation without the new word budget; structural/language validation remains. Scene allocations still sum to requested duration and measured audio remains authoritative. Prompt version 1.1.0 records the changed generation behavior.

Verification pending: real model results, measured narration and total video duration tolerance, actionable Studio warning, representative short-form acceptance. Tightening the generation range may increase repair failures on small models; this must be measured before declaring acceptance.
