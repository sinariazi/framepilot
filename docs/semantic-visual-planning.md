# Semantic visual planning (FP-048)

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
