# Reference-directed visual presentation (increment 1)

Status: shared source implementation, visual acceptance pending. The editorial HOLD remains in force. This milestone does not create, rerender, approve or publish any actual channel video.

## Root causes and correction

The existing state-sequence view is a table: even though state values are measured-phase gated, repeated cells compete with the actor artwork. The comparison renderer has timelines, statements, records, code and metric definitions, but no exact discrete unit visualization. In the retained cache video the state sequences and evidence panels repeatedly occupy the same centered card composition; the chart does not offer incremental quantities bound to spoken phrases. These are limitations in the authored visual vocabulary and presentation, not an Ollama, TTS or frame-rate problem.

| Source                                                              | Shared correction                                                                                                                                                                      | Acceptance                                                                                                     |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `illustrative-state-sequence.ts`, `AuthoredStateSequenceVisual.tsx` | Optional `layered-actors-v1` presentation: stable illustrated actors, large current state, prior state only when changed, reached step marks.                                          | Before an anchor, no new state. Actors keep coordinates, clear labels and meaningful contrast at phone width.  |
| `illustrative-comparison.ts`, `AuthoredComparisonVisual.tsx`        | Optional `unit-stack-v1` panel for `comparison-v2`: one tile per explicit integer unit; one to three stable ordered rows. New rows and quantities appear only in their measured phase. | Exact counts and unit, no prematurely visible row, stable positions, no misleading scale, provenance readable. |
| `SceneSchema`, authored request and measured manifest               | Both opt-ins require pinned actor artwork v2; existing phase and phrase rules continue to apply. Unit, title, source and row ordering are invariant across phases.                     | Reject invalid units/counts/reordered identities, missing bindings or stale captions.                          |
| Studio and authoring context                                        | Existing draft state editor can change presentation; unit comparisons are authored through the canonical schema/import mechanism. No second renderer.                                  | Existing unmarked scenes remain compatible; do not silently change approved revisions.                         |

These treatments are data-only, theme adaptive, and use the same presentation viewport, native renderer, narration/caption windows and export path. They do not model execution, infer quantities, add live sources or fabricate measurements. Authored quantities are illustrative or creator-provided (not independently verified). Treatment is opt-in. The model's existing generation path is not a new inference capability.

## Qualification

Run the original fixture and layered fixture separately:

```bash
bash scripts/qualify-composed-artwork.sh --source-only
bash scripts/qualify-composed-artwork.sh --layered --source-only
FP_ARTWORK_BROWSER="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  caffeinate -i bash scripts/qualify-composed-artwork.sh --layered
```

The layered fixture retains the request path, demonstrates a queue lifecycle and a simplified cache lookup quantity comparison. It uses synthetic captions/audio; it must not be mistaken for real channel evidence. Review full MP4s and measured event frames, especially one frame before and at each phase start, plus phone-width images. Review an actual authored successor revision with its real narration and captions before publication. Keep the prior export and its hash. Do not change the stored review decision without independent editorial approval.

Remaining work: across-scene persistent scene composition, editorial camera direction, richer original artwork assets, more evidence-led narrative variety, and reference-level assessment on actual production exports.

## Rendered qualification — 2026-12-20

- Portrait and landscape native renders reviewed.
- Both clips decoded successfully, with 675 frames each.
- Layered actor states and progressive unit counts visually confirmed.
- Existing request-flow presentation preserved in sampled frames.
- Portrait SHA-256: 898e137f35cdbfe0142c8a27c32cc9cee7da1afd82f97b1b2be4029e33a12c79
- Landscape SHA-256: a2a6ed5c12fec742889d1dfbfed5f280dd45658bf2076dfd349a94be39b5d7f3
- Decision: accept as incremental shared visual capability.
- Actual authored production and editorial acceptance remain pending.
