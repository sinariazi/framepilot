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

### Slice 1 source qualification

At `d7219d94cd4e9a0bd1381295f276de1fa66a9a99`, formatting, typecheck,
lint and 35/35 focused tests passed; the full regression passed
1,007/1,007 tests across 100 files. Repository clean and synchronized.

## Slice 2: detached deterministic frame evaluator

The engine compiles a validated binding against the exact format and
resolved duration, sorts a private copy of events, and samples any
scene-local frame without depending on playback history.

Explicit plans start with a static diagram: nodes without an initial
entrance are visible and edges without a draw event are fully drawn.
Entrance and exit alternate, preserve their completed state, and
sample the first increment on the first frame and the completed state
on the final frame of the half-open interval. Draw completes once and
persists. Edge opacity follows endpoint visibility. Explicit edge
events require fully visible endpoints throughout the interval, and
packets must start after any draw has completed. Packets travel by
physical route length, reach the destination on the final active
frame (including one-frame packets), and disappear afterwards.
Reverse packets follow the declared reverse edge.

Highlight and pulse are transient emphasis states. Directional motion
is deliberately a small reversible nudge of at most four logical
units, below the existing eight-unit node clearance; endpoints track
the moving ports using orthogonal elbows, with the route interior
unchanged. This is not arbitrary relocation or a dynamic layout
solver. The later renderer must consume these states and maintain
visible route and label clearance; larger motions remain a separate
layout task. Tests exercise representative nested layouts in both
orientations, independent seeks and input/output isolation.

No active storyboard or renderer changes, no model changes, no
deployment. Local source checks are pending.
