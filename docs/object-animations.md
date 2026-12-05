# FP-057 — Object-level animations

## Slice 1: detached animation contracts

A version-1 plan binds existing semantic diagram nodes and directed
edges to explicit scene-local half-open frame ranges. Presets cover
entrance, exit, highlight, pulse, directional movement, edge drawing
and data packets. Reverse traffic requires a separate declared reverse
edge. IDs are stable and event order is preserved.

The plan is bounded to 96 events and at most 7200 frames; the caller
must verify the exact resolved duration (including the actual fps limit)
before rendering. The schema rejects empty or reversed ranges, negative
or fractional frames, out-of-bounds events, duplicate IDs, unknown keys,
missing targets and overlapping events on the same property channel.
Adjacent ranges and separate channels may coexist. Movement has only
a named direction, not arbitrary coordinates or user-defined code.

The contract is detached: no storyboard, manifest, provider, editor
or renderer behavior changes. Later slices must define entrance/exit
state persistence, bounded movement geometry, endpoint tracking,
visibility and packet prerequisites, emphasis composition and frame
sampling before integration. No animation behavior is qualified yet.
Narration-driven timing is deferred to FP-058. Plans are not silently
rescaled when audio duration changes.

Local formatting, typecheck, lint and regression qualification pending.
No production migration, deployment or new dependency.
