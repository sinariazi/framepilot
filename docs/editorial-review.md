# FP-034 — Editorial and publication review

Status: documented procedure and source review, adopted by the maintainer on 2026-12-02.

FramePilot generates candidate educational narration, visual properties and captions. It does not establish that the claims are true, that rights are cleared, or that a rendered video is suitable for publication. Structural validation, technical storyboard approval and verified export metadata are production controls, not publication approval. The creator remains responsible for each publication. This procedure is manual; FramePilot does not enforce or persist a separate publication approval.

## Existing workflow and safeguards

- Script: schema validation, bounded generation/repair and editable drafts. The visual review derives advisory findings (all typography, illustrative/creator-provided/unspecified chart provenance, narrow action hints and disconnected diagrams). The checks neither verify external facts nor guarantee visual meaning. No findings is not a factual pass.
- Scene regeneration and narration correction: compare original and proposed text; accept or reject explicitly. Even preserved numbers or meaning can preserve an existing false statement. Do not accept changes simply because word counts improve. Stale proposals cannot change a different saved version.
- Technical approval: review the saved storyboard and explicitly approve. The revision is immutable after approval. Changing narration, facts or visual properties requires a new draft and approval; do not silently edit an approved revision.
- Media: compare actual narration audio with approved text, correct subtitle text/timing, and review the new frozen snapshot. Caption-only corrections do not change spoken audio. If the narration itself is wrong, correct the script through a new revision rather than hiding the error in captions.
- Preview and Export: review the current snapshot before rendering. Verified export means the technical artifacts passed the defined integrity/stream checks; it does not mean editorially verified. Review the actual published bytes, not a different draft or preview.

Sources: [storyboard editor](storyboard-editor.md), [semantic visual planning](semantic-visual-planning.md), [duration correction](duration-correction.md), [accessibility review](accessibility-review.md), [licensing review](licensing-review.md).

## Pre-publication checklist

Use this for every video; perform again for materially changed content. Keep a private review record with the exact revision, frozen manifest and export IDs. Record PASS, HOLD or NOT APPLICABLE with supporting evidence. If a necessary claim, right or accessibility issue remains unresolved, hold publication even if technical export succeeded. NOT APPLICABLE requires a reason.

| ID  | Review                        | Required evidence or disposition                                                                                                                                                                                                                                                                                |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Audience and factual claims   | Identify material claims; check primary or otherwise reliable sources, dates, context, qualifiers and uncertainty. Remove or clearly qualify unsupported claims.                                                                                                                                                |
| E2  | Numbers and charts            | Independently recompute quantitative examples; check units, denominators, axes, baselines, rounding, ranges and comparisons. Identify illustrative examples as such; creator-provided data is not automatically verified. Legacy unspecified chart provenance needs resolution.                                 |
| E3  | AI changes and visual meaning | Compare replacements with source narration and sources; check diagrams, character actions, causal arrows, tone and potentially misleading simplifications. Review all affected scenes.                                                                                                                          |
| E4  | Rights and attribution        | Check source material, models/voice usage, assets, fonts, chart data, music if used, third-party notices, privacy and personality rights. Record required attribution and relevant permission; hold if necessary rights are unresolved. See licensing review for distinct software redistribution restrictions. |
| E5  | Narration and captions        | Listen to the entire final audio; check names, pronunciation, figures, omitted or misleading words, cue reading time, timing and non-speech information where relevant. Include meaningful visual information in narration or another accessible description as needed.                                         |
| E6  | Final audiovisual output      | Watch the entire exact export at intended viewing size/orientation; check contrast, clipping, subtitle placement, transitions, audio continuity and potentially problematic flashes. Compare SRT/VTT with burned-in text/timing.                                                                                |
| E7  | Publication context           | Verify title, thumbnail, description, references, required disclosures and platform-specific rules at publication time; ensure they do not overstate the content. Additional expert review may be needed for high-stakes material.                                                                              |
| E8  | Identity and decision         | Match reviewed revision, manifest, export and artifact fingerprints. Record reviewer/date, unresolved issues and explicit PUBLISH or HOLD decision. Review again after any material revision, caption or export change.                                                                                         |

Do not publish historical smoke/benchmark artifacts merely because they are playable. Keep private source evidence, personal data and generated files outside Git. Store source URLs, dates accessed, calculations, permissions and correction decisions in a creator-controlled record; avoid inventing sources or approval.

## Representative editorial review exercises

### Known historical factual defect

The 30-second narration correction acceptance in [duration correction](duration-correction.md) recorded that an incorrect financial claim survived a rewrite. FP-052 specifically identifies the compound-interest problem. The exact original wording is not reproduced here because the cited review does not supply it. The recorded artifact must remain a technical test artifact rather than a publication-ready financial explanation.

Expected manual disposition: HOLD under E1/E2/E3; independently establish the correct calculation and assumptions, correct the narration in a new draft, review changed visuals, approve, prepare media and render again. Do not change only the subtitle to contradict the audio. FP-052 remains responsible for deterministic factual-error fixtures and improved warnings; this manual procedure is not a replacement.

### Synthetic calculation example (not historical narration)

A fictional educational script says that 1,000 monetary units grow to 1,500 after five years at a constant 10% annual compound rate, no fees/taxes, no added contributions. Independent calculation: 1000 × 1.1^5 = 1610.51. The original amount is inconsistent with the stated assumptions; 1,500 would be the result of simple interest. Mark E2 HOLD, correct the narration and chart together, retain the assumptions and mark it illustrative. This example does not verify investment returns or actual financial claims.

### Illustrative chart and caption mismatch

A generated illustrative bar chart is described as observed customer results without a source; alternatively, the speech states 15% while the subtitle says 50%. Hold under E1/E2 or E5 respectively. For the chart, either obtain credible source data and document the declaration or accurately describe it as a hypothetical example. For a transcription-only mistake, correct captions and review the new frozen snapshot and final export. If the spoken number is wrong, use the new-revision path.

## Private review record template

```text
Project:
Revision / saved version:
Frozen manifest:
Export / fingerprints:
Reviewer / date:
Intended audience and platform:
Sources and calculations:
Rights / attribution:
E1:
E2:
E3:
E4:
E5:
E6:
E7:
E8:
Issues and corrective action:
Decision: HOLD / PUBLISH
```

This procedure completes the documented editorial workflow review; maintainer adoption confirmed on 2026-12-02. It is not a report of a new publication assessment or a claim that the example exports are factually verified. No automated publication gate, new provider, schema migration or renderer change. FP-052 remains open; source-based local creator scope and unresolved rights restrictions remain in the licensing review.

## FP-052 — Bounded advisory arithmetic review (slice 1)

The Studio draft approval section and proposal comparison now calculate read-only narration findings locally, for the current text. Original and proposed narration are checked independently; preserving an incorrect claim is not validation. No approval/acceptance contract, persisted data, provider behavior or approved revision mutation. Existing explicit technical approval remains unchanged. The manual E1–E8 publication checklist remains authoritative; no finding is not factual clearance.

The deterministic checker deliberately supports one whole-scene English example grammar: "An initial deposit of 1000 euros grows to 1500.00 euros after 5 years at 10% annual compound interest, with no further deposits, withdrawals, fees or taxes." Supported units euros, dollars or monetary units must match; positive principal up to nine whole digits and two fractional digits, claimed amount up to twelve whole digits and exactly two fractional digits, annual rate 0–100% with up to two fractional digits, one to 50 whole years. Digits only, no grouping separators, explicit assumptions; no other surrounding prose. Case and whitespace normalized. Calculation uses exact integer rational arithmetic, rounding once half-up to the nearest hundredth. The incorrect 1500.00 example yields 1610.51; a correct result is described as consistent only under stated assumptions, not as verified fact. Negative rates, other frequencies, fees, added contributions, spelled-out amounts, quoted/negated examples, multi-sentence prose and unsupported forms are not evaluated. Narrow compound-interest and numerical hints request independent review; they can miss claims and can flag non-claims. The historical incorrect narration is not available verbatim in this evidence; fixtures are synthetic, and the natural-language benchmark is not necessarily matched by the arithmetic grammar.

Nine unit tests cover incorrect and correct examples, exact rounding, missing assumptions, unsupported wording/ranges, numerical hints and independent comparison of unchanged incorrect claims. Source and browser verification pending. No new deployment approved. Further parsing or qualifier comparison must be separately tested rather than presented as general automated fact checking.

### Verification progress

Local source verification at 91d1ad9 after Prettier: lint, typecheck, 559/559 Vitest in 58 files (4.13 s), workspace build and diff integrity passed. Remote CI run 46914267807 failed at formatting, with subsequent checks skipped; local formatting correction pending synchronization. Added two synthetic browser exercises for live versus saved narration advisories, explicit correction and review reset, preserved technical approval semantics and independent original/proposed warnings for an unchanged incorrect claim. These use the existing browser API fixtures, not a live model or database. Browser and final source checks pending. No new deployment or publication approval.

### Source acceptance — 2026-12-02

Maintainer verified 559/559 Vitest (58 files, 4.19 s), 11 focused Chromium tests (52.3 s), all 37 Chromium tests (2.6 min), format, lint, typecheck, build and diff integrity. Formatting synchronized at 037f815 and fc86898. [CI run 46916491046](https://github.com/sinariazi/framepilot/actions/runs/46916491046), job 143585791854, passed all steps: 559 Vitest, five comparator tests, 37 Chromium (3.0 min), Studio compilation 6.3 s and tracked-source integrity. Both editorial exercises passed; existing approval and explicit proposal decisions preserved. FP-052 source acceptance complete. Consolidated FP-051/FP-052 Studio deployment remains pending renewed security and runtime qualification. This does not certify external facts or publication readiness; the manual review still applies.
