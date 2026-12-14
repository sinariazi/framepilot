# Accepted technical baseline and unified creator workflow

## Owner acceptance (2026-12-14)

The owner accepts the present technical video outcomes and requests that their style and behavior be preserved. The new psychology direction is independent. This is scoped owner editorial acceptance of the technical direction, not blanket factual, asset-rights, general repeatability, deployment or publication approval.

- Repository checkpoint before this milestone: `467cd3e119130ae9e0e967a603ef3640bcef19ac` (includes source-qualified human grammar correction at `e83e9634`). Proposed additional immutable tag: `fp060-technical-accepted-2026-12-14` at that exact checkpoint. Owner must create/push it locally; never move the existing `fp060-technical-baseline` tag.
- Detailed technical candidate source `817f51c6`, Studio image `sha256:a55b41ca782b481fbb694a9fd7611fe7f626261458c75ed8e86370042a3f1a7f`, Worker image `sha256:9e3dd00f4023c21b0035df2fcfdf99e1ccbf28e1cd918ce7c103c34508ed31a0`. Run `tmp/fp060-auto-review-ylhn6h4i`, export `tmp/fp060-studio-live-technical-8orcr8qe`, revision `09540fc4-7e42-4b08-b904-4fafe2691a77`.
- Standard Fast technical source `d70a6a16`, run `tmp/fp060-auto-review-mvnbrjq7`; mechanism-first `26108d14`, run `tmp/fp060-auto-review-xmxb8wet`. Retain exact image identities and export paths in their existing receipts. No repeated render.
- Previous psychology engineering candidate `e83e9634`, run `tmp/fp060-auto-review-zah_rf13`, export `tmp/fp060-studio-live-psychology-kclk_8vu`. Retain as comparison; not an accepted art direction.
- Existing runtime `35fb48ec0f60` stays unchanged, with prior rollback and original frozen references retained. Git preserves source, not local videos or Docker layers; separately retain/checksum original evidence and preserve existing backups.

Technical catalog, rendering, execution event contracts, measured caption anchors, numeric protection, Fast/Detailed routing and historical bindings must not change in psychology work. Use opt-in versioned profile dispatch. Shared changes require targeted regression and compatibility checks against original technical source and frozen evidence. Do not rerender accepted videos to demonstrate a metadata-only change. No activation without separate approval.

The checked-in existing brand ID/name is `systems-of-tomorrow` / Systems of Tomorrow (called Systems of the Future by the owner); do not rename stored IDs or rewrite profiles. Existing psychology brand is `the-human-paradox` / The Human Paradox.

## Active product integration

A creator channel groups projects and references existing immutable theme/profile versions; it is not a theme itself. One theme may be reused across channels without transferring membership. An ungrouped project is standalone.

First additive schema: `CreatorChannelV1` stores distinct preset IDs with one exact version and SHA-256 per theme and a member default. The SHA is the existing stored preset digest, not a new theme definition. Exact references are resolved fail-closed. No database or production API changes yet.

Next implement the smallest additive persistence/API layer after reviewing existing workflow transaction and migration guards: channel grouping, exact theme associations and optional project membership; reuse the existing `brand_preset_versions` and immutable revision binding. Keep the existing preset editor as the theme editor. Extend `/projects/new` for channel and standalone entry points, title, topic, duration, orientation, instructions and Fast/Manual. AI theme selection must choose a compatible saved reference; standalone reuse cannot implicitly join a channel. Bind theme/profile snapshot and digest transactionally at creation; carry it through successor revisions, media, render and regeneration. Do not strip the locked channel extension into the legacy BrandPreset or bypass its boundary. Do not change the established duration or paid-consent rules.

Current `ChannelProfileV1` is an authoring-only focus-pair profile restricted to the existing illustrated roster and one recurring person. The current `systems-of-tomorrow` example is not evidence that the accepted architecture pipeline uses that profile; preserve its existing real route. A future unified profile adapter must represent the accepted technical route and independent illustrated route explicitly and enforce exact selected version throughout. No second renderer, asset registry or production engine.

## Psychology art direction

Reference: https://www.youtube.com/@PsychToonsHQ. Indexed video descriptions/catalogue verify accessible psychology education with practical behavioral themes, including many 14–18 minute videos (examples: https://www.youtube.com/watch?v=O-Wu5Whk8eI and https://www.youtube.com/watch?v=0nBvAYO-DGg). Secondary catalogue: https://invidious.thehtmlproject.com/channel/UC7ogBsKt4AoJBu8bObb0QiA. Full footage was not available for direct inspection. The following is proposed original direction, not a verified shot-by-shot description of that channel.

For The Human Paradox, use a separately selected and versioned character-led cartoon style: consistent recognizable cast, expressive poses, everyday settings and meaningful visual metaphors, purposeful short visual beats, clean readable compositions, restrained accent colors and scene transitions. Use narration-grounded actions rather than decorative static icon pairs. Keep the narration voice local unless the owner explicitly requests another; verify psychological claims and avoid diagnosis, unsupported statistics or sensational promises.

Reuse existing original illustrated person, brain, clock and browser assets and the editorial study worlds (laptop, phone, notebook, book, document, mug, clock). Inventory actual supported poses, motion, multiple actors and layouts before promising new capabilities. Add only missing original reusable assets and theme-scoped render variants; no copying channel characters, footage, art, titles or voice. Avoid generated artwork in final output. No automatic technical director for this theme.

Start with a short real production sample on a familiar psychology topic using the unified creation route and immutable theme snapshot. Owner reviews style before larger-scale generation. Qualify 15–20 minute documentary consistency through existing modular architecture later, with preserved duration constraints. No new inference or rendering needed to freeze the accepted technical evidence.
