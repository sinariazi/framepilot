# Shared visual authoring workflow

This is the durable selection and acceptance map for new authored videos, not a new engine or a replacement for the channel style. The two FramePilot skills (video authoring and project continuity) are the operational instructions. Always check actual deployed context and the capability catalog.

## Workflow

1. Resolve actual channel or explicit standalone, topic, target duration, orientation, audience, language, voice and theme. Export a fresh channel context with `pnpm --filter @framepilot/storage channel:authoring export <channel-id>`; inspect context, artwork inventory and storyboard wire schema. Require approved current style and exact theme/artwork identities.
2. Research claims and plan a causal story: hook, mechanism, worked example, tradeoff, payoff. Budget narration with the actual calibrated profile, including inter-scene pauses. No visual filler or fabricated evidence.
3. Design the visual explanation before finalizing the storyboard. Select an appropriate shared treatment: directed flow for transport, guided flow for progressive mechanisms, layered actors or persistent mechanism board for state, unit stack for discrete count, comparison/chart/table for evidence, instructional text/code for a focused concept, integrated diagram plus text/code for implementation logic. Use distinct but coherent compositions, stable semantic actor IDs, exact pinned artwork, and measured spoken anchors. See the scoped presentation docs and current authoring skill for exact schema limits. Do not copy a reference video.
4. Produce the seven files under `content/<channel-id>/<slug>/`: research.md, narration.md, scene-direction.json, artwork-selection.json, animation-direction.json, storyboard.json, authoring-receipt.json. Storyboard is the executable truth; other files document the editorial intent and evidence. Validate against the actual strict request schema, duration/word budgets, references, semantic continuity, and visual audit.
5. Import through `scripts/import-authored-storyboard.py <storyboard> --create` into the normal editable Studio draft. Do not repair ordinary videos with renderer changes or direct SQL. Owner reviews and approves the saved version, then uses Media → Preview → Export.
6. Canonical worker prepares Kokoro speech, Whisper cues/reconciliation, measured choreography, actual duration, frozen manifest, shared renderer and applicable standard/modular final mastering. No invented measured times, inference grants or approvals; no automatic publishing.
7. Inspect real narrated preview/export at native and phone size, including all event boundaries, caption legibility and meaning, artwork scale, composition, continuity, motion, and reading time. Listen to the final audio. Fix authored creative defects in a successor draft; only reproduced shared runtime defects or essential missing primitives justify engine work. Keep factual, rights and publication review separate, and complete the chat-only YouTube package.

## Cumulative shared capabilities

Connected mechanism v1 adds measured gated links, sequential attempts, bounded illustrative occupancy and stable actor slots. [Contract](connected-mechanism.md). Demonstrate the narrated action, not merely its resulting status.

| Capability                                            | Purpose                                                                                                               |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Authored artwork v2, viewport and caption corrections | Exact role-eligible artwork bindings; responsive framing and caption protection; measured semantic cue reconciliation |
| Layered actor states and unit stack                   | Visible state differences and discrete illustrative or sourced quantities                                             |
| Persistent mechanism board                            | Stable actor slots and validated adjacent-scene opening states                                                        |
| Guided direction                                      | Progressive actor/token reveal, protected route corridors, visible travel and bounded camera                          |
| Instructional presentation                            | Phase-bound statements and inert readable code with explicit highlights                                               |
| Integrated presentation                               | Two pinned actors, one directed edge, explicit focus/optional transfer with a compact code or statement panel         |

All treatments are shared schema/Studio/worker/renderer contracts, not hardcoded video recipes. Existing modes, historical exports, automatic workflow and modular mastering remain protected. Each opt-in requires actual runtime support; a new fixture does not establish production delivery.

## Acceptance and evidence

Use the current cumulative composed-artwork qualification flag for engineering changes, not for each new routine video. Source checks, decoded fixture clips, real narrated production qualification and owner editorial/publication approval are distinct gates.

See [integrated presentation](integrated-presentation.md) for the latest integrated qualification and observed remaining visual limitations. Do not replace historical review records or remove HOLD on the basis of engineering evidence alone.

See [authoring context correction](channel-authoring-metadata.md) for the role-eligible shortlist, source evidence vs runtime distinction, and immutable style update procedure.

### Open semantic composition

When connected actors benefit from a cleaner scene, select the optional open mechanism composition only after runtime support is verified. Place explicit focus on the actor whose change or action is narrated; use null for a phase with no meaningful focus. Keep the same open layout across continued boards. Do not invent animation targets or activity, use focus as a replacement for the semantic state, or assume an open board is always appropriate. Keep code/diagram ties on the existing integrated instructional contract. Inspect actual phone-width and native frames plus full movement at gates and actor arrival. Read [the open composition contract](connected-mechanism.md#open-composition-v1).

### Adaptive framing and integrated code focus

Use adaptive-open connected composition when a causal mechanism merits a more centered, larger-art frame. Choose a camera group of one or two actual actor IDs or null for each spoken phase; choose focus independently by narrated semantic importance. No authored coordinates, cropped subjects, invented action or automatic camera moves. Keep the same layout across continued scenes; all actors and links remain visible. For code plus causal diagrams, select integrated-v1 with open-focus-v1 framing where the existing two-actor and directed transfer contract applies; explicitly bind the current actor, transfer and code highlights. Verify exact runtime support and review actual motion, protected labels/captions and legibility at native and phone sizes. See [contract](connected-mechanism.md#adaptive-composition-v1).

### Editorial shot design and real-film polish

The actual Cache Stampede narrated export (59.133 s, 1080 × 1920, 1774 frames, SHA-256 `c0ce2571fb407b04af7a20b8013cb6f26a25064143fa40954f1119c259b23856`) decoded; sampled frames exposed a generic opening subject, small routed tokens, weak final emphasis, short full-code reading time, and isolated subtitle tails ("expires.", "busy.", "work."). This is sampled visual evidence, not full audio/editorial approval.

- The script and visual direction must make the same opening subject visible, reserve a complete-code reading beat, and finish with an established outcome. Missing contextual artwork is an explicit limitation, not permission to invent an asset.
- Shared guided flow uses a larger geometry-bounded token budget and an audible-phase-safe settled inventory treatment; neither adds semantic movement nor asserts success.
- New authored artwork-v2 diagram preparation can merge a brief lower-case sentence tail with its prior cue if text/duration/gap limits and all measured semantic and authored motion windows remain unchanged (24/30/60 fps). Raw and reconciled evidence remain distinct; finalized cues feed the same manifest used by subtitles, preview and both export modes. An unsafe merge remains unchanged. This is segment precision, not word alignment. Existing manifests and manual edits are not rewritten.
- Both native synthetic orientations passed the cumulative contextual artwork gate (228 tests); real narrated review is pending. This is not a new composition family or a claim that the reference has been matched.

### Original contextual illustrations

Use the verified original contextual family for a technically meaningful, recognizable subject rather than relying on abstract icons everywhere. In a new v2 binding choose exact role-compatible IDs from the fresh inventory; don't infer state or occupancy from fixed artwork. Keep continuity and all measured choreography unchanged. See [original artwork contract](contextual-artwork.md). This extends the shared actor library, not the set of animation semantics.

### End-to-end quality triage

The 2026-12-21 context at e9869acd has matching canonical inventory and wire digests, 43 source-verified eligible actor identities and the approved style v3. Stopped Docker images at 100bdd56 cannot establish native production support; the native Studio and Worker process identities must be verified before producing the next film. Do not select assets by catalog size or assume an older approved board inherits a new artwork family.

| Boundary | Verify on the real candidate | Correction owner |
| --- | --- | --- |
| Channel / theme / source | Exact approved style, digest, eligible role, source and active process revision | Source metadata or runtime; do not mutate style silently |
| Story and direction | Opening subject exists in executable board; actor roles match actual concepts; each scene reveals a new causal fact; code has a real reading beat | Authored package, not renderer |
| Schema / import / revisions | Exact same request persisted; approved revisions remain immutable; no automatic generation or duplicate project | Canonical API / authoring |
| Narration / captions / motion | Listen to actual narration, check alignment and phase timing, arrival, blocking, occupancy and continuity | Measured media/choreography or authored phrase anchors |
| Layout / render | Final output at phone width, protected captions and routes, dominant artwork, fitting code/text, no wasted space that harms hierarchy | Shared renderer only for reproduced layout defects |
| Mastering / export | Exact frozen manifest, audio/video sync, decode, mastering receipt and actual final playback | Canonical export pipeline |
| Editorial | Compare real film against channel style and evaluate factual meaning, clarity and payoff | Owner editorial decision; engineering pass is not approval |

Use one real narrated acceptance candidate through ordinary Studio. Preserve prior content and exports; fix creative issues in a successor draft, shared defects in a single consolidated release. Reuse scoped engineering evidence for unchanged code. Do not cycle synthetic fixtures or produce duplicate projects merely to demonstrate a verified capability.

### Foreground composition correction and actual successor

The actual contextual Cache Stampede successor (59.433 s, SHA-256 `a47692f8b5cd25815868e2b9ff976481683c881d44c2fcc4717b5cd0a9309aba`) decoded and showed improved contextual actor identity, state sequence and complete code. Sampled frames still exposed small enclosing flow cards and disconnected evidence spacing. Use the audited [foreground composition contract](foreground-composition.md) for the shared opt-in and boundary-by-boundary review. Preserve both actual export hashes and editorial HOLD. Source gate passed 243 tests; Mac native rendering passed; actual narrated editorial qualification pending.

## Topic-led scene selection and motivated camera motion

Before constructing a storyboard, choose the visual idea for each narrated beat independently from the previous video's scene sequence. Inspect recent authored packages and current supported catalog families. State what the viewer needs to see, why the chosen composition communicates it better than an alternative, where the focal subject sits, and what changes on screen. Do not copy a previous video's diagram → state board → comparison → integrated code → takeaway sequence or force every available feature into a film. Maintain channel identity (palette, type, art language), not identical composition. Use a single continuing shot when the causal mechanism needs continuity; cut to a full-size code shot, evidence/record/chart, contrasting view, text or illustration only when the topic warrants it. No arbitrary quota of scene types; repeating a layout is valid only when it aids comparison or continuity.

Default to a locked camera and stable actor scale: physical transfer, state change, occupancy, highlight and meaningful reveal carry the motion. Where supported, explicitly set `motion: "action-only-v1"` on flow-v2, state-sequence-v1 and comparison-v2, and use null adaptive camera groups. Never add a camera pulse merely because a narration phase changes. If a particular action is hard to read at the existing scale, record the exact object, action, spoken anchor, what detail becomes readable, and why a static close composition or highlight is insufficient. Use a supported bounded camera treatment only for that justified beat; do not pulse every phase or oscillate for engagement. Avoid integrated/open legacy pulse treatments when stable motion is not supported. Never invent camera fields. Preserve historical manifests; use a successor for already approved videos. Audit the actual cut for unexplained zoom, repetitive composition and real action at each beat; do not claim a schema pass proves quality.

For guided flow-v2, use the optional initialActorIds declaration after verifying the fresh wire and runtime. Show actors that already exist while explaining a hold; preserve hidden future actors and tokens until their authored events. Never add decorative traffic to make a previously empty diagram visible. Inspect frame zero and the full hold. Use the actual measured speech for duration planning; distinguish one-film evidence from voice profile qualification. See docs/foreground-composition.md and docs/narration-quality.md.
