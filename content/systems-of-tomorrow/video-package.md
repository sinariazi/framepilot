# Systems of Tomorrow — standard video package

Every new requested video uses the channel's current approved style version, theme reference and fresh read-only context. Current draft direction: [Systems in Motion](style/style-proposal.md); until explicitly approved and supported, final authoring remains held.

## Narration preference

The owner approved Qwen clone `sina_clone_v1` at 1× English for new ordinary authored productions. After local style activation, require fresh context with status approved and `preferredAuthoredNarration.authoredPacingProfileId` equal to `qwen-sina-clone-en-us-1.0-authored-v1` and status `enabled-in-export-process`. Check the actual Studio/Worker runtime; the CLI flag alone is not proof. Set that exact profile explicitly in storyboard.json unless the owner explicitly chooses another eligible voice. If the context disagrees, stop rather than silently reverting to Sarah or Michael. The omitted profile remains legacy Sarah for historical imports. Do not edit historical packages or revisions. Use [narration quality](../../docs/narration-quality.md) for measured pacing; actual Shorts still require review.

## Required visual direction

Read and apply the [reference-driven visual authoring standard](style/visual-authoring-standard.md) for every new Short and long-form video, alongside the exact current approved style. It records the owner's benchmark, the actual payment Short deficiencies and mandatory artwork/composition/motion checks. A schema-valid board is not visual acceptance.

## Seven production files per video

Under `content/systems-of-tomorrow/<video-slug>/`:

| File | Channel-specific requirement |
| --- | --- |
| research.md | Verified facts with dates, direct source links, actual data units and limitations, product/configuration-specific guarantee boundaries; clear distinction between illustrative and measured values. |
| narration.md | Original mechanism-first or evidence-first narrative, exact spoken scene text and planned durations/word budgets matching the actual storyboard, purposeful chapter bridges and payoff. |
| scene-direction.json | Stable actor and object IDs, scene treatment (overview, UI, code, queue, timeline, table/evidence, chart, comparison or statement only when supported), initial/composed state, each visual beat, continuity and read holds. |
| artwork-selection.json | Exact supported original vector role IDs and verified eligible assets, context/provenance/rights, semantic state and explicit gaps; no fabricated IDs or source catalog approval. |
| animation-direction.json | Unique exact spoken phrase, target ID, supported action and state/causal ordering, expected payoff; no guessed measured time or fake bindings. |
| storyboard.json | Strict actual native-video request, exact persisted channel and theme, schema-valid executable scenes and supported authored motion. Never import if essential directions are not executable. |
| authoring-receipt.json | Exact channel/style/theme/context hashes, source and deployed revision, file checksums and honest validation status. |

No empty packages for unrequested videos. No second renderer, copied reference assets, fake telemetry, inference authorization, or automatic approval. Use the existing import/approval/media/preview/export workflow and bounded resource checks. See [production requirements](style/production-requirements.md) for capability and editorial gates.

## Chat-only YouTube package

Invoke [framepilot-youtube-publishing](../../.agents/skills/framepilot-youtube-publishing/SKILL.md) as a mandatory handoff: title and alternatives, description, researched keywords/tags/hashtags, first/pinned comment, Studio settings, launch and performance plan. Do not generate thumbnails as part of the package. Finalize exact chapters and rights/disclosures against actual export. All per-video publishing content remains in chat, never an eighth file or a database/UI extension. No automatic publication.

## Workflow

1. Retrieve fresh live context using `pnpm --filter @framepilot/storage channel:authoring export systems-of-tomorrow`.
2. Verify approved current style and actual capabilities; resolve missing/stale records and unsupported essential requirements.
3. Author and validate all seven files; commit to main, provide ordinary Mac import command.
4. Deliver draft text publishing package in chat.
5. Owner reviews and approves in Studio; measured media and actual preview/export; finalize packaging against final cut and explicit rights review.
