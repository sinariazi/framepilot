# Integrated instructional composition

`comparison-v2.presentation: "integrated-v1"` is an opt-in shared
composition. It extends the existing comparison phase contract, not the
production workflow. Each phase has one code or statement panel and an
explicit `focus.actorId`. Optional `focus.transfer: {from,to}` must match
the graph's sole directed edge and reach the focused actor. Exactly two
flat actors, one directed edge, and pinned actor artwork v2 are required.
Existing comparison, instructional, guided flow and mechanism board
presentations remain unchanged. The two-actor limit is deliberate; complex
architecture still uses the existing guided flow contract.

The measured caption window controls code snapshots, highlighting, actor
emphasis, and the optional illustrative transfer. There are no independent
author timestamps, unspoken operations, live state, or code execution.
A transfer is not inferred from code. The marker uses the protected
corridor between stable actor slots, including reverse spatial orientation
when the directed edge runs against actor ordering.

Portrait stacks the illustrated graph above the evidence; landscape uses
a side-by-side composition with a vertical actor graph. The compact code
panel adapts typography to the longest line and row count across the
scene, maintains row alignment, and does not fill the entire stage with an
empty editor. The summary and focused note are retained; an exactly
repeated note is omitted visually. Captions are reserved by the canonical
viewport. Statement and code phases maintain graph identity.
Studio preserves authored bindings and describes the integrated mode;
it does not invent focus or transfer data. Author those in the storyboard.

## Qualification

`bash scripts/qualify-composed-artwork.sh --integrated --source-only` covers
the shared regression contracts. Without `--source-only` it renders
both native 60-second fixtures: the six previously qualified instructional
scenes followed by two integrated examples, with cache and queue actor
sets, documented Python/JavaScript evidence, and measured phase changes.
Inspect 45–60 seconds at native and phone scale, including transfer
start/midpoint/arrival and statement transitions. Inspect earlier scenes
for regressions. Use real narrated Studio preview and export before
editorial approval; synthetic fixture audio is not editorial evidence.

No deployment or publication approval follows from source tests. Preserve
the prior editorial HOLD and reviewed evidence.


## Owner engineering qualification — 2026-12-20

Owner Mac baseline before integrated changes: `12799db7`. Integrated patch was applied in the working tree; workspace and E2E typecheck passed, all four local skill links verified, 175/175 focused tests across 10 files and 28 exact bundled artwork identities verified. Both eight-scene native fixture MP4s passed stream, decode and frame checks (60 seconds / 1800 frames each, zero inference and production mutation). Evidence: `tmp/composed-artwork-review-sAVeC4jt`.

Uploaded artifacts independently matched the reported hashes:

- landscape 1920×1080: `9d5545f20576cf298587d47023a052fba4a793f87c789df753c3fefb52fc354f`
- portrait 1080×1920: `21d8915f4b73e6dc30f8c46a899e736fdccd08ce58d1b52ca791f920c743845f`

Manual sampled-frame review (28 timestamps per orientation across 0–59.9 sec): the response at 8.6 sec is in the route corridor rather than crossing the Application label; sampled state transitions preserve actor identity, and integrated sections at 45–60 sec reveal code snapshots and focus/transfer progressively without visible overlap at the sampled frames. Integrated code panels are more compact than standalone instructional panels. Portrait still leaves substantial whitespace in some layouts, and standalone instructional phases at 35 and 44.9 sec repeat their takeaway as a note. Sampled frames are not exhaustive motion/audio/factual review. Contrasting themes and synthetic silent fixture audio do not establish channel-specific live playback, a publishable video, or production activation.

Decision: **engineering-qualified candidate; editorial HOLD remains**. Prior reviewed source and hash history are preserved. Next use an actual approved authored storyboard through the normal Studio Media/Preview/Export path, inspect measured narration and final visual/audio quality, then seek owner approval. Do not start another speculative renderer batch simply because a fixture is not a finished production.
