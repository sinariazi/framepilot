# FramePilot protected caption reconciliation

Read docs/caption-alignment.md and docs/narration-quality.md from current main before any changes.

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

## Cross-cue caption reconciliation

For any authored short or long film and any channel using the existing eligible English caption review path, consult `docs/caption-alignment.md` before changing narration or retrying failed media. Exact lexical compound splits across raw measured cues use the shared bounded v5 correction, not per-film script changes. Preserve raw recognition and speech identity, cue IDs/times, protected meaning and motion anchors. Reproduce new defects from actual cues, test unrelated positive and negative examples, and retry the same approved revision with verified checkpoints after native qualification. Never bypass a genuine HOLD or claim a completed export without actual evidence.

## Exact measured recognition variants (v7)
Read the current docs/caption-alignment.md section on script-reconcile-v7 and its tests. The Kafka incident included numeric spelling, in-sync replica recognition and write/right homophones; these are context-specific cases, not permission for unrestricted substitutions. Use only the shared implemented bounded rules and verified raw cue/audio identity. Preserve protected meaning, original timestamps and anchor resolution. Source replay success is not native runtime acceptance; qualify, restart native Studio/Worker when source changes, and retry the same approved revision through canonical checkpoints. Record remaining HOLDs rather than forcing alignment.
