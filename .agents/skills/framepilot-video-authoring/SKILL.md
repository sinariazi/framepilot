---
name: framepilot-video-authoring
description: Author complete, channel-specific FramePilot video production packages when the owner asks to create, make, generate or prepare a video (short or long-form) from a topic. Research the subject, write narration, design semantic scene descriptions and diagrams or supported illustrated visuals, specify narration-grounded animation, validate against the current production contracts, commit directly to main, return a Mac command to import a new editable project in the selected channel, and deliver the required chat-only YouTube text-only publishing package. Do not use for requests merely to brainstorm topics, analyze existing videos or repair an existing production job.
---

# FramePilot video authoring

## Fresh-conversation recovery

Resolve the canonical repository https://github.com/sinariazi/framepilot (main; owner checkout `~/Projects/framepilot`). Use `framepilot-project-continuity` first when memory or runtime state is missing, and read the actual current AGENTS.md, todo.md, capability catalog and scoped contracts. In a cloud skill, relative repository links below may not resolve; discover the sibling skill by its exact installed name or read `.agents/skills/<name>/SKILL.md` from the repository. Do not assume the cloud checkout is the owner's Mac or that a git pull means deployment. Fresh exported context and verified receipts supersede old chat memory. For ordinary supported videos reuse the deployed engine; do not repeat unrelated qualification, make a topic-specific engine change or grant paid inference.

## Definition of done

Produce the complete externally authored creative input for the canonical Studio pipeline. The owner should be able to run one local Bash block, open the new project in the intended channel, inspect its storyboard in the ordinary editor and approve it exactly as for an automatically generated draft. Do not return only a prompt, prose script, sample scenes or a test fixture. Do not claim that authoring is video rendering.

This workflow supersedes repeated automated creative generation for owner-requested authored videos. It does not replace the ordinary automatic workflow, the canonical application, or the user's editorial control.

## Permanent production-line rule

Once qualified and deployed, use the explicit `authored-technical-documentary-v2` import policy for mixed technical long-form videos instead of forcing every scene into an architecture diagram. Retain the 900–1200 second English ordinary-theme contract and exact duration budget. Use existing supported labeled charts with explicit illustrative or creator-provided provenance, typography, comparison, whiteboard, takeaway text, and exact standard-artwork diagrams with complete authored motion or structured execution. Prefer the generic conceptual visual contracts for diagrams. Never invent evidence, replace actual unsupported artwork with a generic glyph, or request an automatic storyboard or AI scene proposal under v2. Edit the existing authored data instead. Do not assume v2 is deployed merely because it exists in source.

Audio mastering is engine-owned, not a per-video authoring step. Once qualified and deployed, native standard/modular exports use narration-master-v1 on the final timeline only, preserving exact picture and narration timing. Do not manually amplify or alter source narration, invent mastering receipts or introduce per-video flags. Require actual measured output and final listening review; verify deployment rather than assuming source availability.

Read [the shared production-line contract](../../../docs/production-line.md) and AGENTS.md from the FramePilot checkout before each actual video. Systems of Tomorrow qualifies the engine for subsequent channels; it is not a template to copy wholesale. For every supported video, generate all creative variation in the seven authoring files and existing saved style/theme/asset data. The assistant owns narration, visual composition, all visible instructional text, semantic actors, timeline/chart/table/code data, exact caption phrase actions and their schema-valid executable representation. Use generic deployed primitives first. Prefer state-sequence-v1 for authored actor states and comparison-v1 for authored relative-time lanes and statement panels once their deployment is verified. Supply all instructional copy, example positions and tones in scene data. Relative positions are illustrative, never measured delays or frame timestamps; exact caption phrases determine actual reveal windows. Prefer comparison-v2 once qualified and deployed for full-width inert code examples (up to six lines, explicit highlighted line indices), record tables (2–3 columns, up to four rows, explicit highlighted row indices and illustrative or actual creator-provided source label), and descriptive metric cards (up to three per phase). Code is text only, not executed; supplied records are not independently verified. Do not invent evidence, live telemetry, measured values or source labels. Use existing chart scenes for supported numerical series only when the actual authored policy and deployed capabilities permit them. Numeric dashboard panels remain a separate capability gap. Prefer flow-v1 once deployed for bounded illustrative occupancy and directed token transfer between 2–4 ordered flat actors. Supply unique token identities and initial actor locations, exact spoken transfer/hold phases, explicit source/target routes and all visible instructional copy; do not infer actual delivery, queue capacity, throughput or execution state. For branching, nonadjacent routes, optional disjoint presentation groups and simultaneous illustrative transfers, prefer flow-v2 once qualified and deployed. Supply only existing actor IDs and declared directed edges; parallel transfers must use distinct tokens and routes. Grouping is visual only, not a new execution or membership contract. Stay within four actors, six tokens and six spoken phases. Arbitrary nested groups and larger topology remain explicit gaps. Reuse qualified components and tests; do not add a per-video/scene/channel renderer, hardcoded script, special workflow, migration or Docker rebuild to produce routine content. Do not make the owner implement or manually repair scenes. An unsupported essential primitive is an explicit shared capability gap, not an excuse for a topic-specific adapter or silent fallback. Check source, runtime and actual qualification; source-only support is not ready. Validate the package and give one ordinary import command; Studio handles existing measured media, preview and export. Use bounded review scripts only for engine qualification, never as the standard authoring workflow. Retain final per-video audiovisual, factual and rights review; no claim of guaranteed perfection.

## 0. Mandatory channel context and style gate

All channels use the same seven-file video package contract under `content/<actual-channel-id>/<video-slug>/`; Systems of Tomorrow is only an example, never the default directory for another channel. For a request to create a channel from a screen recording, follow the style consultant's complete new-channel onboarding first, including its channel-specific `video-package.md`. Do not invent a video topic or commit blank video artifacts merely to scaffold a channel. When a first video is requested, complete all seven actual files against the approved channel style and verified runtime.

For each new channel video request, follow [framepilot-channel-style-consultant](../framepilot-channel-style-consultant/SKILL.md) first. Give the owner the exact local context export command and receive fresh context.json, artwork-inventory.json and storyboard-wire-schema.json before writing final content. Require the current approved editorial style version/digest and exact channel theme reference; resolve a missing/draft/stale style through explicit owner review. Do not treat source-only capabilities as deployed or source artwork as approved. Do not replace unavailable visual requirements with repetitive generic diagrams. Standalone requests without channel membership retain the existing explicit standalone route.

## 1. Read the actual production contract

Work in `sinariazi/framepilot`, directly on `main`. Fetch current files, not stale conversation summaries. Read `AGENTS.md`, `docs/capability-catalog.md`, `todo.md`, and the relevant current schemas, import script, channel/theme records, pacing and renderer contracts. Primary sources:

- `packages/schemas/src/creator-native-theme.ts`, `creator-channel.ts`, `storyboard.ts`, `scenes.ts`, `primitives.ts`, `projects.ts`
- `packages/schemas/src/diagram-objects.ts`, `queue-worked-example.ts`, `cache-worked-example.ts`, `conceptual-detail.ts`, `choreography.ts`, `object-animations.ts`, `technical-continuity.ts`, `channel-execution-plan.ts`
- `packages/ai/src/pacing.ts`, `packages/schemas/src/scene-proposals.ts` (correctionWordCount)
- `packages/storage/src/workflow.ts`, `apps/worker/src/documentary-pacing.ts`, `apps/worker/src/production.ts`, `apps/worker/src/measured-choreography.ts`
- `scripts/import-authored-storyboard.py`, `content/systems-of-tomorrow/message-queues-authored-v1.json` (authored reference, not a universal template), `docs/creator-workflow.md`, `docs/narration-choreography.md`.

Verify both source support and deployed runtime evidence. A successful Git commit is not a successful import. Check exact duration, orientation, language, scene family, import contract, theme, media and renderer support before authoring. Never fake an inference job, bypass approval, rewrite live SQL or resurrect a research renderer to force compatibility.

Ordinary automatic initial draft creation retains 5–120 or 900–1200 seconds. The opt-in `authored-native-video-v1` source contract extends complete imported English ordinary-theme storyboards to 5–1200 seconds for channel/standalone and both orientations, with the same mixed composition rules and calibrated Kokoro af_sarah speed 1 as v2. It does not enable special cartoon/brand presentation or new scene families. Read the current capability catalog and exact activation/film acceptance receipts rather than treating historical qualification as the latest state. Recheck exact deployed capability before use; never change requested duration, remove policy markers or pass unsupported fields.

**New authored technical videos:** use the newer composed artwork policy `authored-native-artwork-v2` and `actorArtwork: {version:2,nodes:[{nodeId,assetId,sha256}]}` only when the exact deployed contract supports it. Select pinned role-eligible assets from the fresh context, one illustration family per scene. Use flow-v2 for directed motion, state-sequence-v1 for actor states and comparison-v2 for concrete evidence. For flow-v2, set a token's optional `introducedInPhase` to the one-based spoken phase when it first exists; omit for actual initial inventory. Do not invent timing. Never use legacy whiteboards, icon sequences or obsolete designs for new authored technical videos; preserve them for existing projects. Keep at least one third composed scenes and two distinct families for six or more scenes. Validate the board before import and review actual narrated playback before publication. Source or synthetic qualification does not prove visual quality; if runtime does not support the corrected binding, ask for qualification/activation instead of silently falling back.

## 2. Resolve video requirements and channel identity

Collect from the request and existing project context: channel, title/topic, target duration in seconds, audience, language, orientation, theme and voice/speed. Use explicit choices first, then the saved channel default. Ask only when an essential choice cannot be recovered or reasonably defaulted. State any assumed choice. Do not repeatedly ask for known preferences.

Fetch the channel's exact saved theme references (preset ID, version, SHA-256), theme visual style, allowed artwork, character/brand identity, colors, typography, captions, transitions, voice and published editorial conventions. Use the existing local creator API or verified receipts where applicable. Do not invent a digest, channel ID, character, asset or theme. A channel can have multiple saved themes; select the requested one, otherwise the confirmed default. A standalone project has no channel membership unless asked. Preserve the existing style across episodes, while varying compositions to serve the subject.

Known direction (verify actual saved records before use):

- **Systems of Tomorrow:** original professional software architecture explainers for engineers and solution architects; use the existing architecture theme, standard technical artwork, legible topology, meaningful operations and failure states, factually precise tradeoffs, consistent visual vocabulary. Known channel ID `systems-of-tomorrow`; known native theme `systems-of-tomorrow-architecture` version 1. Do not use generic magnifier, wrench or meaningless decorative icons. Avoid falsely implying named vendors. Prefer concrete mechanisms and one worked example rather than a stream of unrelated generic diagrams.
- **The Human Paradox:** psychology and human-behavior storytelling; use only the selected, actually saved original illustration/character/style contract; maintain character identity, emotional continuity, locations and visual composition across scenes. Distinguish evidence from interpretation, avoid diagnosing viewers and avoid unsupported universal claims. Do not presume a planned channel or experimental psychology profile has been deployed or editorially accepted.
- Any additional channel: read the actual saved profile and previous accepted outputs. Do not carry technical-diagram defaults into human storytelling or vice versa.

Default when no choice is established: English, landscape 1920x1080 at 30 fps for long-form; portrait 1080x1920 for an explicitly requested Short; otherwise use the channel convention and disclose it. Use only supported format combinations. A 60-second video is not necessarily a Short; honor stated orientation.

## 3. Research and editorial design

Verify niche, current and material factual claims using appropriate primary sources: official documentation/specifications, original research and reputable evidence. Record source URLs, dates, claims and limitations in a separate editorial file. For software, distinguish protocols, products, configuration, guarantees, failure modes and illustrative vs measured behavior. For psychology, distinguish association from causation, evidence strength and population limits. Never invent quotes, benchmark results, citations or numbers.

Make an outline first, with a specific opening hook, clear question/promise, causal progression, concrete example, tradeoffs or implications, and payoff. Long form has chapter-level goals and transitions; shorts have one focused mechanism and payoff, not a miniature encyclopaedia. Avoid filler, duplicated explanations, generic calls to action and exaggerated claims. Use natural spoken English, explain acronyms at first use, make technical tokens pronounceable, use original wording. On revision, preserve accepted content unless a change is required.

## 4. Budget narration before writing

Read the current canonical `pacing.ts` and actual voice identity. Do not assume a universal words-per-minute rate. The measured Kokoro af_sarah English 1.0x documentary profile is 162.22523884841604 WPM, with a verified model/voices/adapter fingerprint. The uncalibrated English production heuristic is 120 WPM; it is not the measured voice rate. Use the measured profile only where the actual workflow and voice support it. Do not claim calibration for another voice, speed, language or unsupported import.

Plan N scenes with a meaningful visual purpose and allocate T seconds. The current Worker adds 0.25 seconds after each nonfinal scene. Check current code and reserve other genuine holds or intro/outro budgets if applicable.

- Whole-film speech budget: `round((T - 0.25*(N-1) - otherReservedSeconds) * WPM/60)`.
- For planned scene duration d_i, subtract its actual interscene pause (zero on final scene) and any other reserved hold, then compute `round(speechSeconds_i*WPM/60)`. Use exact canonical word counting: `Intl.Segmenter("en",{granularity:"word"})`, count segments with `isWordLike`, as in correctionWordCount.
- Canonical calibrated generation tolerance is ceil(0.9*target) through floor(1.1*target); uncalibrated bounds are ceil(0.8*target) through floor(1.15*target). Use these as outer validation bounds only. Aim near the target, preferably within 3% at whole-film level; avoid using tolerance as permission to overfill.
- Use `productionNarrationBudget` and `plannedSceneDurations` from the existing code where applicable; allocate tenths of seconds to sum exactly to the requested total. Verify every scene after edits, including last-scene pause and chapter boundaries. Count the spoken text, not scene headings or visual metadata. Consider number/abbreviation pronunciations and sentence pauses; word count is not actual TTS duration.
- Example planning at calibrated 162.225 WPM: 60s / 6 scenes ≈159 words; 600s / 36 scenes ≈1599 words; 900s / 48 scenes ≈2402 words. At the uncalibrated 120 WPM heuristic, 60s / 6 scenes ≈118 words. These are illustrative estimates, not evidence that these lengths are supported or guarantees of playback duration.
- Typical technical short 4–8 meaningful scenes; longer explainers often 12–25 seconds per scene and a varied count. Allocate by complexity and visual readability, not rigid equal sections. Respect current schema max scene count and durations. For example, a 15-second calibrated nonfinal scene targets about 40 words; a 10-second nonfinal scene about 26. The 123-word micro-scene in the automatic benchmark was an avoidable failure.
- If measured speech falls outside the approved tolerance, report it and propose bounded edits to affected scenes, preserve other accepted content, remeasure and recompile. No arbitrary audio acceleration, truncation, silence padding or fabricated exact measured timings.

### Spoken text and caption preflight

Write narration for the actual speech engine, not just for reading. Separate technical on-screen notation from natural spoken wording wherever the current executable scene contract permits it. Avoid ambiguous standalone status codes, version strings, paths and acronyms when a precise spoken name is available. For the canonical HTTP queue example, the exact spoken phase `The API returns an HTTP Accepted response to the client.` is supported in source alongside the historical numeric form; the execution label remains `202 Accepted`. Check deployment before using it. Other numbers must retain their exact intended meaning; do not strip factual quantities or accept a recognizer's different number. Actual first-film evidence: both Base and Small Whisper transcribed the same verified Kokoro WAV as "200 to accepted"; the protected numerical mismatch correctly held media preparation. A larger model alone was not a solution.

Preflight pronunciation-sensitive scenes using the intended Kokoro voice/speed and actual production caption provider in a bounded isolated local run before approval when possible. Verify actual cues, duration, transcript reconciliation and structured phase anchors. If a candidate fails, change spoken wording transparently, recalculate its word budget, remeasure and retest. Never weaken numeric/negation safeguards or silently replace raw recognition evidence. After approval, use a normal successor draft for corrections, preserving the approved revision and compatible project-level media caches. Do not claim a speech-friendly phrase passed until measured on the installed runtime.

## 5. Author each scene as a complete creative unit

For every scene, author the actual narration and its concrete visual purpose, not another model instruction to invent them. Assign a unique stable scene ID and a title. Each scene must have:

1. spoken narration, exact planned duration, word count and word-budget check;
2. scene description: what is visible at the start, progression, visual payoff, relevant actors/objects, labels, composition, foreground/background and continuity from adjacent scenes;
3. executable scene properties accepted by the current storyboard schema: actual supported scene type, IDs, props and semantic object/connection graph or the appropriate illustrated composition;
4. animation direction: explicit ordered spoken-phrase anchors, exact existing node/edge/character IDs, supported action, intended state or outcome, ending state, and why the action corresponds to what is said. Use an actual supported structured worked example where appropriate. Write conceptual emphasis separately from real execution.

For supported semantic diagrams, use the explicit `authoredMotion: {version:1, anchors:[...]}` scene contract (source implemented; confirm deployment). Each anchor is `{type:"highlight",nodeId,phrase}` or `{type:"packet",edge:"from:to",phrase}`. Use exact unique ordered, nonoverlapping spoken phrases and existing diagram targets; conceptual diagrams permit highlights only. Queue/cache structured examples use their own canonical measured execution contract, not authoredMotion. Every scene of a fully authored technical board needs one of these contracts; no generative planning fallback is permitted. The shared compiler resolves measured caption segments, binds creator motion to the exact audio and scene, and rejects absent/ambiguous phrases. No invented measured caption IDs. For successor revisions with unchanged narration, run `apps/worker/src/authored-motion-preflight.ts` against actual retained media before deployment or approval. Opt-in `authoredMotion.version:2` source also supports enter/exit/pulse/reject, explicit `state` with existing ObjectStatusSchema, `move` with existing direction, and directed `draw`/`probe` actions in nonconceptual diagrams. Use V2 only after actual source tests and deployed capability evidence; the canonical compiler validates action order and visibility/route/state prerequisites against measured captions. Conceptual remains highlight-only; no new queue occupancy, cross-scene causal state or illustrated authored motion is implied. Do not claim source-only changes are deployed.

Keep the machine-importable JSON strict. Put extra editorial metadata in a companion review file keyed by scene ID, rather than adding unknown fields to the strict request. Do not confuse an editorial sidecar with an executable animation binding: inspect current runtime to determine what is consumed. If the requested animation is not representable in existing scene fields or current measured compilation, record it as unimplemented and, when implementing the requested video, extend and qualify the canonical contract rather than claiming the instructions are already used. Prefer explicit supported scene properties and existing compiler paths. No invented caption IDs, WAV digests, timestamps, frame positions, raw SVG, arbitrary code or fake measured values before actual speech preparation. Use exact unique spoken phrases in the authored direction; the existing measured caption compiler resolves actual timing. An authored storyboard is not a frozen render manifest.

### Mandatory premium visual-quality gate — all future videos

Before selecting scenes, read the selected channel's actual `video-package.md` and linked visual-authoring/review standards. Treat an owner-supplied reference and corrective feedback as a concrete creative requirement, not a generic palette preference; record a per-scene executable composition and motion check. Where the renderer cannot realize an essential treatment, state the gap rather than returning a generic diagram as if it matched.

Never deliver a basic, repetitive, text-panel slideshow merely because it satisfies the schema. Technical eligibility is necessary, not editorial acceptance. Apply this gate before import and again on actual Studio playback/export, across every channel and orientation.

- **Legacy sketch library exclusion (owner directive):** Never select the old four-symbol whiteboard renderer (`whiteboard` steps `observe`, `idea`, `action`, `check`), magnifying-glass/lightbulb/checkmark/arrow stock sketches, or generic diagram glyphs as the main scene artwork in new authored technical videos, including successor drafts. Do not repair repetition by rotating these same symbols. Keep legacy components for historical playback; ordinary routing arrows, chart marks and semantic animation tokens are not prohibited. Select meaningful existing approved artwork first, matched to actual objects/operations, and verify exact executable bindings and actual scene rendering. Audit distinct selected asset IDs, per-scene coverage and repeated generic glyphs; explicit content-driven illustrations, architecture, records, charts and code may complement real artwork, never decorate empty panels with stock symbols. If a necessary asset or composition is unavailable in the deployed contract, HOLD and qualify a reusable path; do not silently fall back to the legacy library.
- First design the scene as a visual explanation: a distinct focal subject, meaningful composition, clear foreground/background hierarchy, visible mechanism and payoff, and a timed progression of visual beats. Narration must explain what the image demonstrates, not replace missing imagery. Plan substantive visual changes during longer scenes (normally every 4–8 seconds of speech where appropriate), using supported measured phrase anchors or actual scene cuts; intentional reading/continuity holds are allowed, not filler.
- Use the best _deployed_ scene vocabulary deliberately: interactive-looking architecture/flow or state changes, meaningful comparisons, graphs of illustrative quantities, code/record evidence, substantive sequences, typography as a brief emphasis, and eligible original/illustrated assets where available. Do not equate style consistency with identical layouts. Design the opening, chapter transitions, worked example and conclusion as distinct compositions. Prefer compact physical/semantic demonstrations to repeated cards. Never invent asset IDs, pass unapproved generated art as an approved asset, or claim a reference image is an executable scene.
- Audit the executable storyboard, not just its editorial sidecars. Inventory scene families, node counts, exact topology/layout fingerprints (including repeated background framing), visible panels, motion/phase counts, durations and chapter-level variation. Flag any repeated base graph outside a justified continuous sequence, consecutive scenes with the same composition and only changed labels/text, extended-static holds, meaningless highlights, or absent narrated actors. For long-form, aim for at least four meaningfully distinct visual treatments if suitable and supported; a numerical variety count alone cannot pass. Any repeated framing must genuinely demonstrate a new visible state, event or quantitative insight, with explicit rationale. Reject a film that derives most of its visuals from repeated simple two-node diagrams or one dominant generic UI pattern.
- For each scene, record the executable visual evidence and planned review check in scene-direction.json; record composition/duplicate/beat audit, exceptions and unsupported essentials in the existing authoring-receipt.json. Treat a failed visual gate or unavailable essential primitive as a HOLD: redesign with supported alternatives, or identify and qualify a reusable production capability before final authoring. Never silently substitute a basic design or add a per-video renderer.
- Before bulk media preparation, show representative high-value compositions from the actual supported storyboard/preview path where feasible. When live preview is required, label package quality provisional and review opening, difficult mechanism, numerical example, transitions and ending in real Studio playback. Check legibility, motion, hierarchy, continuity and actual narration synchronization across the whole film. Do not declare a video high-quality, finished or publishable from schema/tests alone. If playback fails editorial review, use an ordinary successor draft and preserve eligible narration/media; reconfirm approval and render only after revision. Owner approval is required for public release.

### Technical visual rules

- **Instructional text and code (all technical videos):** Use concise, meaningful text boxes for definitions, constraints, consequences and key takeaways, and readable code snippets for implementation-level concepts whenever they improve understanding. Use the existing caption-bound statement panels, comparison-v2 full-width inert code panels and typography/takeaways according to the deployed contract. Author the actual example, language, relevant line highlights and spoken anchors in the storyboard; distinguish illustrative pseudocode from executable examples. Prefer short examples, preserve indentation, allow reading time and check phone-size readability in the measured export. Do not copy narration into decorative boxes, force code into conceptual scenes or execute displayed code. Combine diagrams with text/code where supported; simultaneous free placement, advanced syntax highlighting or per-line animation beyond existing bindings require reusable qualification, never a topic-specific renderer. Apply this across channels, standalone videos, Shorts and long-form. Record essential unsupported treatments as a shared capability gap.
- The opt-in `comparison-v2.presentation: "instructional-v1"` is a shared candidate for focused statement and code shots. Require pinned artwork v2, one statement or code panel per phase, at most six printable ASCII code lines of up to 34 characters; use short examples, exact phase phrases, explicit line highlights and staged code snapshots. The same renderer handles both orientations; code is inert, lexical highlighting is approximate, and unsupported languages remain plain. Verify deployed context and real narrated export before routine use. Never invent line-level timestamp actions or independently positioned overlays.

- Every scene must demonstrate the narrated mechanism, tradeoff or state. Include actual producer/consumer, database, external dependency, retry and dead-letter actors when the scene discusses them. Split a complex mechanism into connected steps when the current standard-artwork contract limits the node count. Use exact supported role labels/kinds and catalog version; primary and dead-letter queues must be distinguishable. Use vendor art only for that vendor's actual product. No generic fallback or fabricated assets.
- Each diagram must connect all functional nodes (unless a deliberate disconnected state is explicitly supported and narrated). Declare direction for every edge, including reverse responses. Do not depict a successful packet through a blocked route or make acknowledgement stand for a business commit. Distinguish timeout from cancellation, acceptance from durability, retry from visibility timeout, and transport-level from business-level exactly once. Keep actor identities, order, layout and inherited state stable across continuous scenes; do not reorder the same roster for decorative variety.
- Use `visualIntent: "conceptual-v1"` with reveal and caption-grounded highlights only where explaining concepts. Use canonical `queueExample` or `cacheExample` if the exact schema and narration match. For concrete execution, use declared routes, supported operations and measured causal chronology; no made-up state transitions, timers, numbers or telemetry. Separate conditional failure scenarios and actual depicted outcomes.
- Vary visual composition for meaningful reasons, not random layout changes. Use diagrams, sequences, comparisons, charts, code, tables, illustration or characters only when supported by the selected theme/policy and renderer. Charts require actual data or explicit illustrative status; do not use unsupported families under the catalog-only technical policy. Use legible labels at the chosen orientation and avoid crowding.

### Human-centered visual rules

Use the exact allowed registered illustrations/characters/poses, consistent character appearance, meaningful action, location and emotional progression, narrative-specific objects, supported illustration/storybook props and existing transition contract. Do not replace real scenes with repetitive decorative compositions. Use original assets and respect licensing. No invented asset IDs, unapproved generated final artwork or external asset downloads.

## 6. Package and validate

For new channel videos write under `content/<channel-id>/<video-slug>/` (preserve existing package paths on revisions). Deliver `storyboard.json` as the executable strict native-video request, `research.md` with claim/source/date/evidence, `narration.md` with exact script and scene budgets, `scene-direction.json` with visual beats, framing and continuity, `artwork-selection.json` with exact eligible IDs, provenance and capability gaps, `animation-direction.json` with supported actions and unique spoken anchors, and `authoring-receipt.json` with exact style version/digest, context digest, theme reference, source/deployed identities, file checksums and truthful validation results. Use the actual current `CreateNativeVideoRequestSchema`: title, brief, exact reference, channelId when appropriate and authoredStoryboard. Brief and board must agree on format, theme, duration, language/policy and supported visuals. Use the explicit authored route, not `automaticPrivateExport`. Preserve the original benchmark and other projects.

Keep the executable storyboard as the source of truth for narration. The human-readable narration copy must match scene-for-scene and be checked against the storyboard; no independent divergent script. Separate supported executable fields from editorial sidecars. Do not import if essential art direction or animation is not implemented. Recheck the live approved style and theme before import; do not silently use a stale version. Keep editorial evidence explicit that authoring is external. No credentials, paid grants, raw database exports, live secrets or generated media in Git.

Before committing:

- Parse the entire package using the actual repository schema, not a locally invented JSON validator. Use the existing test runner or read-only Node TypeScript import and `CreateNativeVideoRequestSchema.parse`. If a tool cannot run code, do not claim tests passed; provide exact local validation command before import.
- Independently audit all scenes: unique IDs, exact duration total in tenths, per-scene/aggregate word budgets, no empty narration, all valid role/asset/edge references, connected graphs, stable continuity, visual-narration correspondence, supported animation, source evidence and accurate provenance. Audit every chapter and the final scene. Check strict size/limits and the exact theme reference.
- Run relevant focused tests, format only intended files, `git diff --check`, and typecheck/lint affected runtime packages when changing code. Do not run costly general qualification without reason.
- Keep package-only commits separate from application changes. Commit directly to `main`, never create branches, overwrite unrelated files or delete approved content. Verify remote path and commit ID. If import/runtime changes are required, test and deploy through the canonical safe deployment process, not ad hoc image builds or a duplicate engine. No new paid authoring calls unless explicitly authorized.

## 7. Return one executable Mac import command

Use the actual committed path and full or unambiguous commit SHA; no placeholders in the final command for a real video. When the deployed runtime already supports this package, content-only changes require no Docker rebuild. Example shape (substitute real values):

```bash
bash <<'BASH'
set -euo pipefail
cd ~/Projects/framepilot
test -z "$(git status --porcelain)"
git switch main
git pull --ff-only origin main
git merge-base --is-ancestor <actual-commit> HEAD

# Validate the actual strict request before any local mutation.
node --experimental-strip-types --input-type=module - < <(cat <<'JS'
import { readFileSync } from "node:fs";
import { CreateNativeVideoRequestSchema } from "./packages/schemas/src/index.ts";
CreateNativeVideoRequestSchema.parse(JSON.parse(readFileSync("<actual-package-path>", "utf8")));
console.log("Authored storyboard schema: valid");
JS
)

result="$(python3 -B scripts/import-authored-storyboard.py \
  <actual-package-path> --create)"
printf '%s\n' "$result"
url="$(printf '%s' "$result" | python3 -c 'import json,sys; print(json.load(sys.stdin)["url"])')"
open "$url"
BASH
```

Simplify/adapt validation to the actual Node runtime and existing test scripts. If source support was added, give the real focused qualification and safe activation instructions first; do not assume installed images changed after git pull. Use current reviewed security/resource gates; do not include stale CVE exceptions by default. Import through the canonical local API, verify exact theme, channel membership, persisted brief/storyboard and externally authored provenance. Check for an identical existing project before creating; never overwrite a modified project. If runtime rejects import, diagnose actual logs, not blind retry. Never write directly to live SQL or mark a synthetic job completed.

After import the result must be a draft, with ordinary storyboard editing and explicit approval available, no authoring inference job and no fabricated provider grant. The owner reviews/approves in Studio, then uses ordinary Media, Preview and Export. Actual Kokoro speech, Whisper captions, measured choreography (which may still use local inference), frozen manifest and Remotion/FFmpeg rendering remain downstream. No automatic approval, export or publication unless separately requested and supported.

## 8. Mandatory YouTube publishing handoff

For every actual new video, invoke [framepilot-youtube-publishing](../framepilot-youtube-publishing/SKILL.md) without a separate user request. Return all upload texts, title alternatives, SEO research/keywords, paste-ready tags and hashtags, first/pinned comment, Studio settings and launch plan directly in chat. Do not generate thumbnails or covers. Keep the existing seven-file production package unchanged; no per-video publishing files, media registrations or app changes. Label draft packaging provisional and finalize against actual measured export, including exact chapter times and relevant disclosures. If the owner explicitly uses the automatic/manual app workflow with chat assistance, retrieve its actual video evidence and still deliver the publishing package; do not modify the automated application to do so. Never publish without separate authorization.

## 9. Report status without overclaiming

Return title, channel/theme, requested/planned length, chapter and scene counts, total words vs target, per-scene budget audit result, supported visual/animation strategy, files and verified main commit, one local import block, and exact blockers/unexecuted checks. Distinguish source-validated, deployed, imported, editorially approved, measured, rendered and publishable. Do not claim perfect timing or quality before actual audiovisual review. If the user requests only the skill or its update, save the workflow and do not invent a new video.

### Real authored export regression gate

Use the current shared presentation and caption pipeline described in
`docs/production-line.md#authored-production-presentation-and-caption-correction-2026-12-20`.
Inspect the actual rendered export at phone width, not just authoring sidecars
or a passing fixture. Require readable chart axes and records, correctly
introduced/transferred tokens outside protected labels, useful content area,
visible narration-bound progression, and exact spoken/script meaning in
captions. Use `scripts/review-authored-export.py` to retain the exported MP4's
hash, decode result and review frames; this never grants editorial approval.
For a failed video, preserve its original revision and export, fix shared
runtime defects in the canonical pipeline, and qualify a normal successor
revision. No per-video hacks or silent loss of prior capability. The original
reference-based visual style is still the target, not a guarantee of
current renderer support.

### Reference-directed layered and quantity treatments

See `docs/reference-directed-visual-presentation.md`. When the actual
deployed authoring context and wire schema expose these opt-ins, choose
`state-sequence-v1.presentation = "layered-actors-v1"` for evolving actor
states instead of another table. Choose `comparison-v2` with
`unit-stack-v1` for explicitly sourced or clearly illustrative discrete
counts; author the unit, labels, counts and exact narration phrases.
Keep actors stable, show only reached row identities, and use one colored
tile per authored unit. Avoid redundant titles, repeated panels and
decorative charts. Preserve the existing semantic contracts, original
artwork identities, timing and provenance. Do not select these treatments
for continuous measurements or unsupported quantitative claims.
Source tests are not editorial qualification: run the existing
`scripts/qualify-composed-artwork.sh --layered` gate in both orientations,
check event frames at phone width, and then inspect a real authored export.
Do not declare the reference style achieved until those reviews pass.

### Persistent mechanism boards (next visual treatment)

When the exported authoring schema exposes `state-sequence-v1.presentation =
"mechanism-board-v1"`, use this optional larger-actor layout for mechanisms
where changing states, rather than a table or traffic, tell the story.
For a true continuation, keep actor order, IDs, labels, roles, exact pinned
artwork and graph relationships stable. Author continuity.previousSceneId
with the immediately preceding scene ID and continuity.opening as a list of
{nodeId, cell:{text,tone}} copied exactly from that board's final cells.
Allow spoken lead-in before the first new state when visual carryover matters.
Never carry a state across an unrelated scene or invent a new state before
its measured spoken anchor. Validate the package and run
`scripts/qualify-composed-artwork.sh --persistent` in both orientations.
This is source capability until event frames and a normal authored export
receive actual editorial review. Preserve other supported treatments.

### Guided visual direction and continuity

When the fresh deployed context and wire schema expose `direction: "guided-v1"`,
use it on `flow-v2` scenes for progressive mechanism explanation and on
`state-sequence-v1` with `presentation: "mechanism-board-v1"` for persistent
state changes. Both require pinned actor artwork v2. For guided flows, make
every actor participate in actual authored inventory or a measured transfer.
Do not invent a transfer to reveal an actor; use the standard presentation for
an overview. Provide a narrated first event promptly rather than a long blank
opening. Author a real source, destination, token and exact quoted phrase.
The engine owns movement corridors, arrival holds and bounded camera framing;
never supply coordinates, zoom amounts or timestamps. For a continuation,
keep the same direction as the preceding board and retain exact actor IDs,
artwork and final-state opening cells. Do not select direction for unrelated
scene families. Source-only features must not be used in a deployed authoring
package until supported by the actual context.

Review rendered motion, not only still frames or successful tests:
check short routes for visible travel and arrival, future actors/tokens for
event-appropriate introduction, actor and label clearance, stable opening
states across scene cuts, stage usage and caption-safe framing in the intended
orientation. Avoid repeated subtitles/notes that say the same thing. Use
meaningfully different supported visual treatments across the film. The
qualification command for this capability is
`scripts/qualify-composed-artwork.sh --guided`; real authored audiovisual
review and owner approval remain separate.
