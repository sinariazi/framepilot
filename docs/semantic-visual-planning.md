# Semantic visual planning (FP-048)

Slice 1 shares a registry-aware visual selection policy between full storyboard generation (prompt 1.4.0) and scene proposals (scene-1.1.0). It explains the meaning of each supported scene type, warns against unsupported character actions and fabricated measurements, and prefers meaningful non-chart alternatives when quantitative data is unnecessary.

A narrow English keyword heuristic identifies all-typography plans containing a possible process, feedback loop or example. The existing bounded repair mechanism makes at most one additional visual generation attempt. If the repair remains all-text or is structurally invalid, the best already validated storyboard remains usable. No narration, IDs, scene timing or approved snapshots are changed. Transport errors and cancellation remain errors. The heuristic is not semantic or factual verification, can miss opportunities and can flag valid typography plans. No hard diversity quota.

Chart provenance metadata, visible labels, editorial review, and real generation/render acceptance remain subsequent slices. No database migration or renderer change in this slice.
