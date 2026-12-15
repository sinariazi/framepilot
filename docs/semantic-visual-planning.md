# Semantic visual planning (FP-048)

**Current model policy:** The approved roster has passed offline migration checks. Hosted execution still requires fresh consent for the exact operation, model, rates and budget. Historical scene receipts and read-only reference inspection remain available. See [the model policy](ai-providers.md) and [current capability catalog](capability-catalog.md).

Slice 1 shares a registry-aware visual selection policy between full storyboard generation (prompt 1.4.0) and scene proposals (scene-1.1.0). It explains the meaning of each supported scene type, warns against unsupported character actions and fabricated measurements, and prefers meaningful non-chart alternatives when quantitative data is unnecessary.

A narrow English keyword heuristic identifies all-typography plans containing a possible process, feedback loop or example. The existing bounded repair mechanism makes at most one additional visual generation attempt. If the repair remains all-text or is structurally invalid, the best already validated storyboard remains usable. No narration, IDs, scene timing or approved snapshots are changed. Transport errors and cancellation remain errors. The heuristic is not semantic or factual verification, can miss opportunities and can flag valid typography plans. No hard diversity quota.

Chart provenance metadata, visible labels, editorial review, and real generation/render acceptance remain subsequent slices. No database migration or renderer change in this slice.

## Slice 2: chart provenance

Optional chart provenance is illustrative or creator-provided. Absence is legacy/unspecified and is not injected on parse. Full generation and selective proposals always label generated charts illustrative, even if the model claims creator provenance. New Studio charts start illustrative; creators may explicitly change the declaration, which is not factual verification. Explicit provenance is rendered beneath the axis labels with reserved space; legacy charts retain their previous rendering and receive an editor review notice. No migration or component-version bump: legacy manifest JSON and visual layout are unchanged. Real preview/render verification subsequently passed.

## Slice 3: trusted character actions

Optional action enum: reading, watering, computer-work. Reading/computer-work require sitting; watering requires standing; all support idle/appear only. Studio action selection sets compatible pose and motion; changing pose clears action. Fixed renderer-owned SVG book, laptop/desk and watering can/plant with deterministic drops and typing motion. No arbitrary markup, paths or model-generated code. Existing action-free figures remain unchanged. Run `pnpm --filter @framepilot/video render:semantic` for ten landscape/portrait stills of the three actions and two chart disclosures. 336 tests/41 files and workspace/API checks passed; ten native stills reviewed, with recognizable actions and readable chart disclosures in both orientations. Still review does not establish animation or caption-band behavior.

## Slices 4/5: editorial review

Studio derives advisories from the current editable draft. All-typography boards, chart provenance, narrow English action hints and weakly disconnected diagrams are flagged; scene buttons navigate to the editor. No automated factual verification, no universal action recognition, no mutation of content, and no additional approval gates. A clean review is not a quality certificate. Existing structural and immutable-approval rules remain unchanged. Six pure regression cases cover these rules; all 342 tests/42 files and workspace/API checks passed. Maintainer confirmed live browser advisory behavior and real generation acceptance for all three briefs.

## Production integration — 2026-11-30

Verified by maintainer: Docker services healthy, older projects accessible, successful storyboards for Semantic Habits, Semantic AI and Semantic Finance, meaningful character/process visuals or suitable alternatives, accurate illustrative values or non-chart alternatives, live advisories, scene navigation, updates on edits and nonblocking approval. Exact scene payloads were not supplied, so these are maintainer confirmations rather than independent semantic measurements. Initial Docker update left an older Studio container running alongside the updated worker. Explicit Studio recreation resolved the observed blocker; when schema-bearing packages change, verify both running image IDs against freshly built images. Animated preview, caption interaction, final MP4 acceptance and active render cancellation/retry subsequently passed.

## Final acceptance — 2026-11-30

Maintainer confirmed media preparation and preview for all three projects, applicable character motion and readable chart provenance, synchronized narration/captions without visual overlap, and three playable final MP4s. Active render cancellation, retry and both history entries also confirmed. FP-048 and FP-029 are closed. Exact generated payloads and new render job IDs were not supplied; real production acceptance is maintainer-reported. Static pose/composition polish and more general semantic understanding remain future improvements.

## Private channel editorial review (FP-060)

The editorial director proposes semantic events, persistent object states and per-caption shot, layout and character actions together. It compiles them against the exact channel profile and measured narration, then performs a separate coverage review. Only the selected candidate of a completed, authenticated run can supply render props. Provider acceptance means **ready for human review**, not ready to publish.

Director 1.6's reusable reference mode requests visual-beat track version 2. A contextual cut-in can focus on the equipment, desk task or held prop already present in the compiled world. The same actor pose, object state and measured cue continue through the shot. Transfers with explicit subcue timing continue to use their compiled endpoint sequence. Version 1 plans remain readable and keep their original staging.

Use the existing channel profile version editor to opt into `channel.visual.editorialPack` on a **new immutable profile revision**. The first pack accepts `{ "version": 1, "allowedAssets": [...] }`: technology assets are `ai-agent`, `tool`, `memory` and `database`; everyday assets are `document`, `laptop` and `phone`. These are renderer-owned original vector assets, including existing technical diagram glyphs; no new third-party artwork is included. Use only what the channel needs. The original roster and recurring `person-v1` identity remain unchanged. The premium model ID can be saved as a preference, but is not billing authorization and cannot change the local-only CLI mode.

The private Worker commands require an existing channel storyboard and authenticated measured narration for every intended scene. They use the configured local database and asset store. Set `FP_CHANNEL_NARRATION_JOURNAL` to the absolute private narration receipt directory and `FP_CHANNEL_NARRATION_KEY` and `FP_CHANNEL_DIRECTOR_KEY` to the absolute paths of the respective operator-owned 32-byte key files (mode 0600). Keep the keys out of Git and out of the input JSON.

```sh
pnpm --filter @framepilot/worker workflow editorial-direct-local <project> <revision> <scene> <narration-sha> <qwen3-digest> <private-run-dir>
pnpm --filter @framepilot/worker workflow editorial-review <project> <revision> <scene-refs-json> <burned-in-or-sidecar> <private-target>
```

Give each direction attempt its own existing mode-0700 directory. Keep completed run fingerprints and assemble the JSON array in storyboard order: each element contains `sceneId`, the absolute run `directory`, `narrationReceiptSha256`, and the selected run's `runSha256`. A blocked run is not eligible. The review target must be an empty mode-0700 directory under the workspace's `tmp/`, with a name beginning `fp060-editorial-video-` (for example, create one with `mktemp -d "$PWD/tmp/fp060-editorial-video-XXXXXXXX"`).

Review produces a cut-only MP4, SRT/VTT and byte fingerprints for that exact frozen draft and format. No generation runs during review; it reuses and checks each narration WAV and writes one frame-aligned audio track. It does not update project status, activate the production Worker, issue editorial approval or publish anything. Hosted and premium requests are not exposed by these CLI commands. Do not start a hosted run while prior usage is unresolved or before explicit applicable budget authorization.

### Cinematic scene worlds

On a new profile revision, add an `allowedWorlds` list to the existing editorial pack. For `system-workspace-v1`, allow `ai-agent` and `tool` (optionally `memory` or `database`). For `illustrated-study-v1`, retain `person-v1` and allow `laptop` and `phone` (optionally an existing clock or document). These are versioned, original renderer-owned SVG variants. Existing profile versions and card compositions do not change.

- **System workspace:** deep blue perspective grid and layered hardware silhouettes; teal outward data and amber return data use the same physical ports. Fixed upper callouts and responsive composition keep labels and captions separate. The workspace, controller, exchange and tool cameras draw attention to different parts of the same mechanism.
- **Illustrated study:** warm paper-textured room, purple/orange window light, teal character costume and a consistent face. The camera reframes around the same desk for room, person, phone and task shots. Gaze anticipates reaching; the phone attaches to the hand only after contact, and must be put down before typing. The time cue is illustrative, not a calibrated clock.

The director proposes the world and a sparse list of shot starts tied to caption IDs. The world owns framing, prop anchors and easing; shots persist across captions and the underlying semantic events and states still control data direction and visible context. World selection and prop continuity are validated before the reviewer sees them and again when the authenticated candidate is recovered for rendering. Existing per-caption framing remains available outside these worlds.

The private authored comparison uses the exact verified narration and pre-existing baseline video. It renders through the same Remotion entry as existing editorial previews and exports matched before/after clips and comparison sheets locally. It is an art reference, not automatic direction or an editorial pass. To reproduce it with the retained FP-060 baseline:

```sh
export FP060_ART_COMPARISON_TARGET="$(mktemp -d "$PWD/tmp/fp060-art-comparison-XXXXXXXX")"
pnpm --filter @framepilot/worker exec tsx src/channel-art-comparison.ts --private-art-comparison
```

### Reusable visual sequences and reference qualification

The reference director uses a versioned visual-beat track on the existing editorial layout. It can hold an established world, stage a choice or assignment, zoom in on an operation, show connected transfers, or distinguish evidence from a conclusion. Beats refer to registered objects and measured caption starts or midpoints. The compiler rejects missing actors, hiding a live transfer and text without time to read. A subcue can explicitly direct a short transfer sequence; it cannot silently rewrite a semantic event. The standard review renderer consumes the same accepted track in both orientations.

Run `pnpm --filter @framepilot/worker exec tsx src/channel-premium-reference-run.ts --inspect-reusable-reference` to check the retained reference preparation and reconciliation hashes without credentials or inference. A fresh authorized batch uses `--run-reusable-reference <private-authorization-json>` with the isolated restored reference database. The grant binds `purpose: "fp060-reusable-reference-v1"`, `operatorApproved: true`, the reported `directorVersion`, `preparationSha256`, `reconciliationSha256`, an explicit `selection` (model, routing, dated rates and per-scene ceiling), `videoBudgetNanoUsd` and `aggregateBudgetNanoUsd`. It reuses the measured narration, tries only the selected model, and renders both orientations from the same authenticated selections. A prior grant, historical access probe or successfully generated fixture does not authorize a new attempt.
