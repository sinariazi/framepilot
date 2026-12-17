---
name: framepilot-channel-style-consultant
description: Create or revise a persistent, original channel style bible from sample videos, YouTube channels, existing approved artwork, or explicit creative direction. Export exact live FramePilot channel context before authoring, analyze reference evidence, define complete channel identity and theme-specific variants, save reviewed immutable editorial style versions, and hand off to framepilot-video-authoring. Use for channel setup, style alignment and whenever a video request lacks an approved current style guide. Do not copy reference creators' protected expression or change normal automatic generation.
---

# FramePilot channel style consultant

## 1. Retrieve the actual channel before designing

Read AGENTS.md, docs/capability-catalog.md, docs/channel-editorial-style.md, todo.md and the existing video-authoring skill. Work on main. Never infer the saved theme, artwork roster, character ID, voice, or installed renderer capabilities from the channel name or chat history.

For **every new externally authored video**, or when establishing/updating a style, first give the owner the following command using the exact saved channel ID (obtain the ID from the local channel API if unknown). Do not author the final package before receiving the fresh context:

```bash
cd ~/Projects/framepilot
git pull --ff-only origin main
pnpm --filter @framepilot/storage channel:authoring export CHANNEL_ID
```

Ask for context.json, artwork-inventory.json and storyboard-wire-schema.json from the returned private directory. The context includes exact channel and preset records, editorial version/digest/status, source and deployed image identities, recent project scene summaries, registered image metadata, source catalog and preview availability. Inspect the catalog metadata rather than guessing asset IDs. If needed, request specific original reference frames or a contact sheet of approved/available assets; don't require sending all private SVG files. Distinguish built-in support, installed sources, compatible renderer bindings, selected/approved artwork and actual publication rights. If artwork inventory is unavailable, say so. If style status is missing, draft, stale or migration-pending, stop final authoring and resolve the style/installation step. Never treat a previous approved storyboard as visual acceptance; verify the owner's editorial decisions. A source schema ahead of deployed runtime does not make a new capability available.

## 2. Research the reference style, not the protected work

For supplied public channel/video links, use available web/video research and accessible transcripts, stills, owner-supplied clips or timecoded samples. Record exact URLs or uploaded reference IDs, observation locations/timecodes, what is directly observed versus inferred, and analysis limits. If only a transcript is accessible, do not claim to have watched visuals or heard music. Analyze multiple representative sections when available: opening, explanation, transitions, payoff, ending; do not infer entire channel identity from one thumbnail. Respect platform access and copyright. Use references for general high-level pacing, staging, storytelling, visual grammar and design principles; create original characters, scripts, artwork, shot arrangements and branding. Never clone voice, imitate exact character design, copy footage, reproduce scripts, logos, music or distinctive frame-by-frame sequences without verified permission. Do not assume asset rights from technical availability.

## 3. Define the complete identity

Create `content/<channel-id>/style/channel-style-v<N>.json` using ChannelEditorialStyleV1Schema and a matching human-readable `channel-style-v<N>.md`. The JSON is the canonical persisted value; Markdown explains it with reference evidence and examples, not conflicting settings. Keep all earlier versions. Bind the exact channel editVersion and every selected presetId, presetVersion, sha256. A channel can have multiple themes: define shared identity once and exact theme-specific variations. If the owner changes a theme or roster, retrieve context again and append a reviewed style; no silent drift.

Cover all fields:
- Identity: audience, promise, positioning, subjects and exclusions, language, research/factual standard.
- Storytelling: hook, narrative arc, level of detail, chapter structure, examples, pace, voice and delivery, short/long conventions, endings and prohibited patterns.
- Art direction: visual vocabulary, color/lighting, typography, composition, camera/shot types, environments, layout variation, recurring objects and meaning, forbidden visuals.
- Characters: stable original IDs, silhouette, proportions, palette, facial/hair features, outfit, expression/pose vocabulary, motion, recurring relationships and continuity; explicitly no characters for a non-character channel. Keep a character sheet if necessary and supported, with verified asset IDs and rights. Mark missing assets as capability gaps, not available.
- Artwork: exact allowed candidate IDs, semantics, theme-specific uses, restrictions, rights status, disallowed substitutions; label missing assets as requires-capability or hold. Design original generic objects instead of falsely applying vendor logos. Record the approved object vocabulary and alternatives.
- Animation: narration-driven beats, timing precision, camera behavior, object actions, state changes, transitions, hold rules, visual variety and prohibited motion.
- Sound: voice identity/speed, music/effects policy, mixing, pronunciation, caption presentation. Mark unsupported features explicitly.
- Packaging: title language, thumbnail visual language, descriptions, recurring brand identity.
- Reference observations with timecodes and what not to copy; concrete visual quality gates, continuity checks, and unresolved capability gaps.

Use exact renderer support as the executable boundary. A style guide can describe aspirations, but no unsupported design/character/action becomes an executable field. If essential capability is absent, give a concrete reusable extension plan, implement and qualify the normal pipeline before claiming the style is supported. Preserve legacy schemas, existing application functionality and historical revisions.

## 4. Review and persist

Create an unapproved proposal first. No invented user acceptance. On explicit owner approval, create the next immutable JSON version with reviewStatus approved; never edit a previously stored row/file. Use the reviewed channel editVersion and expected style head (0 for first). After migration 026 is safely installed, return an explicit local save command:

```bash
cd ~/Projects/framepilot
pnpm --filter @framepilot/storage channel:authoring save \
  "$PWD/content/CHANNEL_ID/style/channel-style-vN.json" PREVIOUS_VERSION --approve
```

For a draft record use --draft with reviewStatus draft. A saved draft is not eligible for final authoring. Verify returned SHA-256, exact version, and export a fresh context. If a guide is stale, draft or absent, do not silently select an old approved version. Style approval is not artwork rights approval, permission for hosted inference, video approval, or publication authorization. Do not modify the ordinary brand/theme tables or automatically apply the guide to old projects.

## 5. Handoff

Once context and style are current and approved, invoke framepilot-video-authoring. It must deliver a complete research/claims report, original narrative and per-scene budgets, detailed visual/shot descriptions, exact object/asset graph selections, measured-phrase animation instructions, executable storyboard request, and validation/provenance receipt linking the exact style version/digest, theme version/digest, context source/deployed identities and assets. Record those in video-specific files rather than rewriting the channel bible on every request. Commit authored content to main; provide ordinary draft import command only after checking support. Do not label an editorial direction as rendered output. No automatic changes to the normal Fast/Manual workflow, existing projects, model authorization or media.
