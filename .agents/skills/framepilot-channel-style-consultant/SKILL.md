---
name: framepilot-channel-style-consultant
description: Create or revise a persistent, original channel style bible from sample videos, YouTube channels, existing approved artwork, or explicit creative direction. Export exact live FramePilot channel context before authoring, analyze reference evidence, define complete channel identity and theme-specific variants, save reviewed immutable editorial style versions, and hand off to framepilot-video-authoring. Use for channel setup, style alignment and whenever a video request lacks an approved current style guide. Do not copy reference creators' protected expression or change normal automatic generation.
---

# FramePilot channel style consultant

## Hybrid production default — 2027-01-01

For new FramePilot videos, including Shorts and long form, default to hybrid authoring unless the owner chooses another mode. ChatGPT researches and supplies the script, scene direction, artwork choices and timed animation instructions. FramePilot owns the saved channel project, local speech, measured alignment, rendering and export. Preserve the existing automatic workflow and reproducibility of older projects. This is a workflow preference, not evidence that a Hybrid button, custom renderer or automatic import exists. Check the actual checkout and Studio before promising capabilities. When resuming without history, use the channel ID, playlist, project and revision IDs, current authoring export and verified files. Never infer completion from a previous chat.

For Systems of Tomorrow (`systems-of-tomorrow`), use the owner-approved local Sina Qwen voice `sina_clone_v1` at 1.0, profile `qwen-sina-clone-en-us-1.0-authored-v1`, subject to current channel and runtime verification. Keep private reference audio and runtime secrets local. Use native Mac Studio and Worker, PostgreSQL in Docker, no paid inference, hosted recovery or remote Ollama. Avoid redundant local script generation. Preserve required health checks and resource limits.

The AWS order-tracking pilot was rendered separately and appeared as a read-only import under Videos and Systems of Tomorrow on the owner's Mac. Its script-based segment captions are unverified. Local patches may be absent from GitHub. Never present an imported MP4 as an editable revision, a registered native export or a verified publication.

Treat playlist styling as a scoped choice. Cloud & Distributed Systems has a bright AWS training-inspired pilot with original composition, high-contrast type and exact AWS service artwork. Preserve the channel's existing dark default. Check approved theme bindings, icon digests, permitted use and phone readability. Verify the pilot with the owner before expanding to long form. If playlist themes are unavailable, describe the limitation and keep any style proof separate. Never overwrite the channel default to simulate playlist support.

## Start from current evidence, not memory

Read the newest verified `sinariazi/framepilot` main (Mac checkout `~/Projects/framepilot`): AGENTS.md, the top of todo.md, docs/production-handoff.md (sections 1–6), the capability catalog and scoped contracts. Use `framepilot-project-continuity` to recover missing runtime evidence. Global ChatGPT's continuity skill includes a bundled production-handoff fallback; it is a routing guide, not authority to mutate when current repo/live evidence is unavailable. Use exact installed sibling skill names if repository-relative links do not resolve. A cloud checkout, successful test, commit or git pull is not active Mac runtime evidence.

Respect the current active queue. As of the 2026-12-27 suspension, Systems of Tomorrow is active; The Human Paradox and further illustrated animation development stay suspended until actual profit and explicit owner resumption. Do not start a video for an engineering, cleanup, skill or channel-only request. No paid inference, destructive cleanup, automatic approval or publication. Preserve existing source, content, retained media and approved revisions; follow the owner's current push authorization.

For an existing channel, reuse exact live approved style version, theme digest, voice preference and eligible inventory. Refresh only changed context; never revise approved style because one shot needs correction. Style is creative direction, not runtime availability or film/publication approval. Preserve channel identity; do not transfer technical style or voice to a human narrative channel.

## Shared production line — mandatory reuse

Read [the shared production-line contract](../../../docs/production-line.md) and AGENTS.md from the FramePilot checkout. Each new channel is a data/configuration onboarding on the same qualified engine: original style bible, existing/approved native theme, character and artwork selections, channel-specific video-package rules. Do not rebuild foundations, clone the application, add a channel-specific renderer or implement a second workflow. Use actual capabilities exposed by fresh context, including generic data-driven primitives. For supported new technical authoring prefer the corrected composed artwork binding (version 2) with the authored-native-artwork-v2 policy; legacy designs are historical only. Identify unsupported style requirements explicitly as shared reusable capability gaps, with cross-topic qualification; do not promise unsupported visual quality. The assistant supplies all creative files for subsequent videos; ordinary production changes no engine source. Keep publishing text and personalized thumbnail deliverables in chat. Preserve the existing channel and historical styles. Final video review remains necessary.

## 0. New channel creation is a complete onboarding deliverable

Trigger this skill whenever the owner asks to create/add a new FramePilot channel, including when a screen recording is the only style reference. Do not treat this as merely adding a database channel name or palette. Derive a stable lowercase filesystem-safe slug from the requested name (e.g. `new-channel-name`); check for collisions in the live context and existing repository paths. Keep the display name separate. Never overwrite another channel's files. Reuse an existing ID only for an explicitly intended update.

For a channel that does not yet exist, first provide the exact command using the proposed slug:

```bash
cd ~/Projects/framepilot
git pull --ff-only origin main
pnpm --filter @framepilot/storage channel:authoring bootstrap NEW_CHANNEL_ID
```

Request the same three returned context files as for an existing channel. Bootstrap is read-only: it exports existing preset heads, channel names/IDs, asset inventory and capabilities, not fabricated channel/theme/style identities. If the ID already exists, use the normal export command for that ID instead of attempting duplicate creation. Do not claim a new channel exists because its directory exists.

Analyze the supplied reference and produce a self-contained onboarding package under `content/<channel-id>/` every time. Required files:

- `README.md`: channel purpose, target audience, exact folder conventions, style version history pointers, new-video workflow and status.
- `channel-setup.json`: proposed channel ID/display name, planned exact native themes or exact reusable theme references, default theme, initial settings and setup status. This is an editorial setup plan, not a new executable API schema. For new themes save separate strict native-theme creation requests in `themes/<preset-id>-v1.json`; do not invent stored SHA-256 values.
- `style/reference-analysis.md`: timecoded observations from the screen recording or other references, what is observed/uncertain, style adaptation decisions, analysis limits, and what must not be copied. Do not commit raw reference footage or third-party assets by default.
- `style/style-proposal.md`: complete creative identity covering every section below, including original character sheets or detailed character specifications when appropriate, exact existing candidate assets and required new capabilities. Do not label speculative details as observed or supported.
- `style/visual-authoring-standard.md`: channel-specific reference-led writing/visual composition, approved-artwork selection, meaningful measured motion and actual export acceptance rules (the context exporter reads this exact committed path alongside `video-package.md`). Create it during initial onboarding, before the first post-registration export; do not reuse another channel's visual standard.
- `style/production-requirements.md`: scene/shot vocabulary, artwork and renderer mapping, motion and timing, sound/captions, aspect ratios and duration conventions, reusable assets and precise capability gaps; define concrete editorial and technical acceptance criteria.
- `style/channel-style-v<N>.json` and `style/channel-style-v<N>.md`: the complete strict database-ready style and matching human-readable version, created once exact persisted channel and theme IDs/versions/digests have been returned. Keep the proposal clearly separate until then; never fabricate the roster/digest to complete a strict file prematurely.
- `video-package.md`: channel-specific instructions for all seven required files (research.md, narration.md, scene-direction.json, artwork-selection.json, animation-direction.json, storyboard.json, authoring-receipt.json), including how the style applies to each. Every actual requested video gets its own `<video-slug>/` with all seven completed files, not empty placeholders. A channel-only request does not invent an unrelated video topic; when the owner requests the first video as part of setup, complete its seven-file package after the style and supported pipeline are qualified.

Use the existing Studio/native theme and creator channel APIs to create the requested channel and exact theme(s) after review (existing POST `creator-native-themes` with `{preset: ...}` and POST `creator-channels` with `{channel: ...}`). Provide precise local setup commands with validated payloads and read back actual stored references; never insert live SQL or modify existing unrelated presets. Re-export the new channel with `channel:authoring export <id>` before finalizing and saving the strict style bible. Mark setup incomplete until these actual steps succeed. Channel creation, style approval and video/publication approval are separate. No automatic job, paid inference, database migration or rendering from onboarding alone.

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

A screen recording alone is sufficient input to begin a channel style analysis. Inspect available frames, shot progression, scene boundaries, framing, compositions, typography, palette, lighting, characters, props, object detail, motion, transitions, caption treatment, narration structure and audio if accessible. Use multiple timecoded samples across the recording; when frame/audio access is unavailable, state that explicitly and request representative stills, transcript or audio only if necessary. Do not require a YouTube link or full manual questionnaire when the recording and known context suffice. For supplied public channel/video links, use available web/video research and accessible transcripts, stills, owner-supplied clips or timecoded samples. Record exact URLs or uploaded reference IDs, observation locations/timecodes, what is directly observed versus inferred, and analysis limits. If only a transcript is accessible, do not claim to have watched visuals or heard music. Analyze multiple representative sections when available: opening, explanation, transitions, payoff, ending; do not infer entire channel identity from one thumbnail. Respect platform access and copyright. Use references for general high-level pacing, staging, storytelling, visual grammar and design principles; create original characters, scripts, artwork, shot arrangements and branding. Never clone voice, imitate exact character design, copy footage, reproduce scripts, logos, music or distinctive frame-by-frame sequences without verified permission. Do not assume asset rights from technical availability.

## 3. Define the complete identity

Create `content/<channel-id>/style/channel-style-v<N>.json` using ChannelEditorialStyleV1Schema and a matching human-readable `channel-style-v<N>.md`. The JSON is the canonical persisted value; Markdown explains it with reference evidence and examples, not conflicting settings. Keep all earlier versions. Bind the exact channel editVersion and every selected presetId, presetVersion, sha256. A channel can have multiple themes: define shared identity once and exact theme-specific variations. If the owner changes a theme or roster, retrieve context again and append a reviewed style; no silent drift.

Cover all fields:
- Identity: audience, promise, positioning, subjects and exclusions, language, research/factual standard.
- Storytelling: hook, narrative arc, level of detail, chapter structure, examples, pace, voice and delivery, short/long conventions, endings and prohibited patterns.
- Art direction: visual vocabulary, color/lighting, typography, composition, camera/shot types, environments, layout variation, recurring objects and meaning, forbidden visuals.
- Characters: stable original IDs, silhouette, proportions, palette, facial/hair features, outfit, expression/pose vocabulary, motion, recurring relationships and continuity; explicitly no characters for a non-character channel. Keep a character sheet if necessary and supported, with verified asset IDs and rights. Mark missing assets as capability gaps, not available.
- Artwork: exact allowed candidate IDs, semantics, theme-specific uses, restrictions, rights status, disallowed substitutions; label missing assets as requires-capability or hold. Design original generic objects instead of falsely applying vendor logos. Record the approved object vocabulary and alternatives.
- Animation: narration-driven beats, timing precision, camera behavior, object actions, state changes, transitions, hold rules, visual variety and prohibited motion.
- Sound: voice identity/speed, music/effects policy, mixing, pronunciation, caption presentation. Mark unsupported features explicitly. Read the actual approved channel export and exact enabled authored pacing profile; never hard-code a historical voice as the current default. Systems of Tomorrow uses the approved Qwen Sina clone when the live context confirms it; preserve older Michael/Sarah revisions and other channels. Do not silently substitute.
- Packaging: title language, descriptions, recurring brand identity. Include the channel-specific mandatory chat-only YouTube publishing handoff in its video-package.md, linking the framepilot-youtube-publishing skill. Do not store individual video upload text or thumbnail assets in the channel or app.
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

Once context and style are current and approved, invoke framepilot-video-authoring. It must deliver a complete research/claims report, original narrative and per-scene budgets, detailed visual/shot descriptions, exact object/asset graph selections, measured-phrase animation instructions, executable storyboard request, and validation/provenance receipt linking the exact style version/digest, theme version/digest, context source/deployed identities and assets. Record those in video-specific files rather than rewriting the channel bible on every request. Commit authored content to main; provide ordinary draft import command only after checking support. In the same video handoff invoke [framepilot-youtube-publishing](../framepilot-youtube-publishing/SKILL.md) for copy-ready upload text and mandatory personalized thumbnail in chat; maintain the seven-file production package. Do not label an editorial direction as rendered output. No automatic changes to the normal Fast/Manual workflow, existing projects, model authorization or media.

At style handoff, specify the visual subject that should dominate the opening, how the mechanism should be composed, code/text reading time and final payoff. Test the chosen style against actual phone-width and native frames, not just a palette or list of artwork. Use current verified semantic role/artwork roster and available foreground, connected, evidence and illustrated treatments; distinguish style intent from implemented runtime capability. See docs/visual-authoring-workflow.md and docs/foreground-composition.md. Retain the approved style version unless the owner explicitly requests a new one.

Channel consistency means recognizable art, palette, typography and storytelling standards, not a mandatory order of layouts. Require topic-led shot rationale, static framing by default, and camera motion only for a specific otherwise unreadable action. Do not encode one film’s composition sequence as a channel style rule.


After actual narrated production and owner listening approval, append an immutable reviewed style only if the owner explicitly requests a change. Re-export fresh authoring context and select the exact enabled profile from it. Never overwrite an existing approved style or silently switch voice.

Personalized thumbnails: follow the mandatory owner-photo thumbnail policy in `framepilot-youtube-publishing` for every new landscape or portrait video. Ask for a reference photo if unavailable; deliver the rendered image outside the seven-file production package.

## Audience-led topic and packaging decisions
Before choosing new topics, inspect the actual channel roster, recent performance, audience retention, impressions, CTR and relevant search/competitor evidence when accessible. Avoid duplicate topics unless a distinct viewer promise is justified. Prefer useful technical failure stories, concrete stakes and truthful curiosity over generic definitions. Rank candidates by audience fit, evidence, novelty and feasible native visuals; distinguish estimates from measured data. Preserve approved style and presenter identity. Follow the publishing skill for owner-photo thumbnails in both orientations; never change the channel style or renderer merely for a thumbnail experiment.
