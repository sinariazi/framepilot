# Systems of Tomorrow — production requirements

Status: proposed, capability gaps unresolved. Source inspected on 2026-12-17; prior context export predates live application e24be808/schema 27. No new runtime capability, media preparation or render claimed.

## Existing reusable foundation and gaps

The canonical Remotion registry already includes nine scene families (typography, stick-figure, diagram, line-chart, bar-chart, comparison, whiteboard, quote, illustrated-composition). Existing object-level engine has semantic identities, states and actions; measured caption binding and standard architecture rendering are qualified in limited scope. These are not proof that all scene families/actions are available to current authored technical documentaries.

The existing technical-documentary-v1 guard explicitly requires a flat diagram with two to four exact supported standard-artwork roles and v2 catalog binding. AuthoredMotion v1 supports highlight/packet, conceptual scenes only highlights, max 12 anchors; do not bypass or reinterpret historical contracts. Existing 48-scene board is all diagrams, 38 conceptual, 47 authored-motion scenes, 112 highlight/16 packet anchors and one structured execution. Queue/server collapse to generic server artwork. The samples cannot be reproduced satisfactorily within these constraints.

| Treatment | Reuse | Necessary extension/verification |
| --- | --- | --- |
| Original topology, app/device/server/worker | Typed diagram, shared layout, existing transitions | Role-distinct original generic vectors, readable richer layouts, semantic IDs, channel palette |
| Message storage, backlog, cache, partitions | Existing queue/cache examples and object engine where exact contracts match | Generalized typed queue slots, occupancy and movement, per-key lanes, explicit delivery/attempt/commit state |
| Failure/retry/transaction sequence | Existing measured compiler and state validation | Versioned ordered lanes, time axes and explicit causal boundary markers, state transitions beyond highlight |
| Code walkthrough | Existing text/semantic scene framework | Strict code panel with safe text, syntax tokens, line-range highlights and layout; no code execution or arbitrary markup |
| Record/table and evidence cards | Text/comparison and data scene foundations | Typed data rows/cells, selected field state, source text/links/attribution, highlight ranges; no arbitrary HTML or third-party screenshot dependency |
| Metrics and charts | Existing bar/line chart/comparison families | Allow through explicit new documentary policy; verified source/illustrative flag, counters and measured beats, chart labels and units |
| Layering/grouping, camera/reframe | Object layout and composition primitives | Stable cross-scene/beat identity and deliberate view change; prove preview/export parity |
| Short text/statement, chapter transition | Existing typography/quote families | Explicit policy eligibility and measured reveal/handoff; not a fallback for missing visuals |
| Captions/voice | Kokoro, Whisper, caption reconciliation, measured anchors | Validate exact voice and captions after final narration; preserve existing cache where compatible |
| Music/sound design | Existing audio path only where verified | Optional, not P0; verify mixing and rights before enabling |

## Implementation order (canonical app only)

P0a: introduce an explicit versioned technical visual policy for the new style and a typed reusable shot vocabulary. Preserve all old policy/scene/manifest meanings. Use existing scene contracts when they suffice, extend narrowly where not. Add role-specific original vector components with controlled IDs/provenance, state-specific geometry, stable color/status tokens, safe text/code/data rendering and source annotation. Avoid arbitrary SVG, JS or renderer strings in storyboard data. Keep standard-v2 catalog unchanged for historical assets.

P0b: extend the versioned authored animation contract using the existing measured unique-caption resolution and object engine rather than inventing a second scheduler. Validate target IDs, action applicability, edge direction, event order, actual initial/ending state, caption presence and disallowed overlap. Include caption-bound enter/exit/draw, move, state, grouped/record/cell/code-range actions, timeline and comparative reveal only with explicit schema/renderer support. Do not infer frame timestamps or simulate unspoken operations. Preview and export share the canonical Remotion component and frozen bindings. Reject unsupported fields before approving/importing; no generic fallback.

P0c: qualify the six representative existing queue documentary scenes in the normal app. Reuse exact retained speech/captions and hashes; no new paid/local model inference, new narration or full render for visual evaluation. Keep the existing approved revision fe237e10-eaae-4fa4-a1e7-f0544b47d811 and manifest 049d0aa1-cf17-4af3-a3cb-364bd0c8481d untouched. Use isolated bounded previews/render excerpts through canonical composition, not a parallel engine or new production experiment. Resource floor 20 GiB after scratch estimate, recommended 35–40 GiB free before heavy work; latest owner reported 26 GiB, so recover storage before substantial builds/renders.

| Scene | Required new visual behavior | Acceptance focus |
| --- | --- | --- |
| 5 Buffer a temporary spike | distinct message tiles accumulate in storage and drain; stable worker actor | visually understand buffering, no fake measured rates |
| 17 The post-commit crash window | lanes/record showing commit, worker failure before ACK, redelivery of same identity | correct causal order; durable record survives failure |
| 27 Backoff and jitter | comparative illustrative time lanes with clustered/spaced/dispersed attempts | distinguish timing concepts without fabricated actual durations |
| 31 Isolate terminal failures | clear primary queue, worker, terminal route to separate DLQ; normal traffic continues if narrated | no server substitution or impossible successful packet |
| 38 Partition by business identity | two distinct key lanes and conditional within-key ordering | stable key/message IDs and precise scope |
| 47 Observe end-to-end outcomes | original metric/evidence panel tied to actual named signals in narration | no fictitious telemetry; distinguish backlog/age/attempts/completion |

Read exact retained narration before mapping; above are intended treatments from the existing redesign, not new facts or precompiled actions. The existing structured HTTP Accepted scene remains a baseline. Add minimal separate bounded fixture tests for code, evidence and chart panels only as needed for shared capability coverage; don't claim those features pass because the six queue excerpts pass.

P0d: after owner reviews actual excerpts, apply accepted treatment to all 48 scenes in a normal successor revision with exact compatible cache reuse. Use real source schema, theme/roster, supported bindings and measured captions, preserve actual scene IDs and content except explicitly approved edits. Do not auto-approve, submit full render or publish. Validate full preview first.

## Quality gates

1. Original vector semantics and state transitions are correct; exact actual asset/rights evidence; no unrelated logo/third-party copied UI. All essential visual beats supported by executable schema, no decorative-only substitution.
2. Reference-inspired variety: each of six scenes visibly different in mechanism and progression; no repeated generic server layouts. Review code, data and evidence treatments with actual examples. Each beat answers narration, not arbitrary movement.
3. At 1920×1080/30fps and portrait 1080×1920/30fps when supported, inspect representative start/mid/end frames and all action endpoints at mobile scale. No clipped labels, overlaps, hidden tokens, caption collisions or illegible code. Adequate read time. Composition adapts rather than shrinks.
4. Measured caption phrase matching, no fake IDs/times, chronological actions, no causal reversal; unchanged audio/caption fingerprints for retained narration. Test negative cases, boundary and invalid asset/role/action. Historical manifests and automatic/manual workflows unchanged.
5. Canonical preview/export parity, deterministic renders and seek/replay behavior. Existing Studio editor must be able to inspect supported scene types; don't require duplicate menus or separate engine. No new paid calls without fresh approval.
6. Owner visual acceptance on actual excerpts, final audio/video and rights review. Prior technical success is not editorial approval. Publication remains manual and separate.

## Style persistence gate

Export fresh actual context, artwork inventory and storyboard wire schema before strict style creation. Confirm exact channel editVersion/theme roster, new style head, live deployment and capabilities. Bind only saved references, label gaps explicitly, review a proposed palette/theme successor separately; no mutation to previous native preset or approved documentary. A reviewed style JSON is metadata, not runtime implementation. Save through the existing guarded CLI only with explicit owner approval.
