# Semantic visual planning (FP-048)

Slice 1 shares a registry-aware visual selection policy between full storyboard generation (prompt 1.4.0) and scene proposals (scene-1.1.0). It explains the meaning of each supported scene type, warns against unsupported character actions and fabricated measurements, and prefers meaningful non-chart alternatives when quantitative data is unnecessary.

A narrow English keyword heuristic identifies all-typography plans containing a possible process, feedback loop or example. The existing bounded repair mechanism makes at most one additional visual generation attempt. If the repair remains all-text or is structurally invalid, the best already validated storyboard remains usable. No narration, IDs, scene timing or approved snapshots are changed. Transport errors and cancellation remain errors. The heuristic is not semantic or factual verification, can miss opportunities and can flag valid typography plans. No hard diversity quota.

Chart provenance metadata, visible labels, editorial review, and real generation/render acceptance remain subsequent slices. No database migration or renderer change in this slice.

## Slice 2: chart provenance

Optional chart provenance is illustrative or creator-provided. Absence is legacy/unspecified and is not injected on parse. Full generation and selective proposals always label generated charts illustrative, even if the model claims creator provenance. New Studio charts start illustrative; creators may explicitly change the declaration, which is not factual verification. Explicit provenance is rendered beneath the axis labels with reserved space; legacy charts retain their previous rendering and receive an editor review notice. No migration or component-version bump: legacy manifest JSON and visual layout are unchanged. Real preview/render verification pending.
