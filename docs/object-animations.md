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

### Slice 2 source qualification

At `e10f968da84bc842609074c76001545651718bab`, formatting, typecheck,
lint and 24/24 focused engine tests passed. Full regression:
1,031/1,031 tests across 101 files. Both architecture fixtures passed
moving-route clearance tests in both orientations.

## Slice 3a: explicit animation renderer

The semantic renderer accepts an optional typed animation plan. With
a plan it evaluates the detached engine at the local frame, draws
persistent entrance and exit state, independently moves and emphasizes
cards, tracks route ports and displays distance-sampled data packets.
Group boundaries remain visible in explicit plans. Active routes have
a foreground stroke and background separation above the inactive
routes, with packets layered above cards for visible port arrivals.
Request and response follow their actual directed edges; no traffic
semantics are inferred from IDs or colors.

Without a plan the original semantic reveal path remains unchanged.
No storyboard or manifest field is added in this slice, and no active
caller supplies a plan. The legacy diagram renderer remains untouched.
Tests compare rendered markup against engine state, seek order, frame
boundaries and both formats. Browser and native video acceptance,
larger movement and shared-path refinement remain pending.

### Slice 3a source qualification

At `0064d68ce49d151ad4553f1984753f61811e945c`, formatting, typecheck,
lint and 58/58 combined focused tests passed. Full regression:
1,042/1,042 tests across 102 files, clean synchronized repository.

## Slice 3b: offline browser frame qualification

Four cases use the existing agent and distributed architecture
fixtures in both orientations. Each captures eight actual renderer
frames at native resolution, covering entrance, drawing, request
start/middle/arrival, response, inactive state and exit. Chromium
checks rendered geometry, opacity, label bounds, active path identity,
packet position against SVG path length and unobscured packet centers.
A repeated middle frame after later frames must produce identical PNG
bytes. Dark and light themes are exercised. Minimum effective label
size is recorded for review, not treated as an automatic quality pass.

The browser loads static markup from the real React renderer with
network requests blocked; no Studio or Remotion Player session is
launched. Repeat captures do not certify live Player seeking or
continuous animation playback. No additional inference, production
deployment or native MP4 rendering is performed. Local execution
and visual review remain pending.

### Slice 3b qualification

At `df19e97f4cf228c2d7a169e8d6f41206b37b2083`, formatting, typecheck,
lint, four fixture tests and all four offline Chromium gates passed:
32 native-size frames, four identical repeat captures, no browser
errors or external requests, production unchanged.

Evidence: `tmp/fp057-slice3b-bde1c17r`; manifest SHA-256
`2d94ce1a4660cf40d0b21def1eabf63318cd1d8ea53ba693537395e92ed8aa55`.
Assistant review of the eight uploaded request/response screenshots
accepts the functional animated renderer. These uploads are not
byte-level verification of the original PNGs.

| Fixture               | Minimum effective font (px) | Packet diameter (px) |
| --------------------- | --------------------------: | -------------------: |
| Agent landscape       |                       21.94 |                15.53 |
| Agent portrait        |                       24.26 |                19.16 |
| Distributed landscape |                       19.22 |                13.50 |
| Distributed portrait  |                       13.60 |                13.69 |

Shared paths remain ambiguous, packets are small, and dense portrait
group labels and unused space need refinement. This review does not
certify continuous playback or narration timing.

## Slice 4a: visual focus refinement

During an explicit draw or packet event, inactive connection strokes
and arrowheads are muted to 35% without altering their opacity state.
Active routes receive a stronger foreground stroke and separation;
all concurrently active routes remain emphasized. Packet radius
increases from six to eight scaled logical units, with a larger center.
No plan, node position, route, timing, layout or unplanned diagram
rendering changes. No model or production deployment changes.

The next offline browser run verifies the original evidence manifest
and production snapshot, compares identical geometry and label metrics,
checks inactive path emphasis, and requires all 16 sampled packets to
increase in diameter by approximately one third while retaining exact
coordinates. Larger packet footprints may cover a small portion of
endpoint cards or nearby lines; center visibility is checked, not
universal clearance of the entire marker. Concurrent shared paths,
dense portrait layouts and group font sizes remain open for subsequent
layout refinement. Local source and browser verification pending.

### Slice 4a qualification

At `911c72f7b4c1576ac5d1e61449b3446f37fffb42`, formatting, typecheck,
lint and 1,052/1,052 unit tests across 103 files passed. All five
browser gates passed, including 32 native frames, four identical
repeat captures and 16 packet comparisons with approximately 33.33%
larger diameter and unchanged coordinates and label metrics.
Production and source remained unchanged.

Evidence: `tmp/fp057-slice4a-5a3n8ek5`; manifest SHA-256
`1206d337a2d08258ead8c16ba611ca23f2428a1f19c347e5d48c2a2fc12768c5`.
Assistant review of four supplied request stills accepts the focus
refinement; shared routes and dense portrait labels remain limitations.
No continuous playback or narration review is asserted.

## Slice 4b: bounded portrait packing refinement

Only explicit animation plans opt into a deterministic portrait
packing search. Compare the original tree with seven alternative
aspect-ratio targets using the existing bounded packer; prefer the
candidate with the largest uniform scale, preserving the original
candidate on ties. The engine and renderer use the same selection.
The graph, grouping, object order, clearances, route algorithm and
event timing remain unchanged. Landscape and unplanned rendering
retain the original geometry. There is no new persisted layout field.

Tests check bounded nested geometry, route clearance, deterministic
selection, dense fixtures and at least 10% larger distributed portrait
object scale. The comparative browser gate uses the verified Slice 4a
baseline, preserves landscape report metrics exactly and requires
at least 10% improvement to the smallest distributed portrait label,
with no regression in other portrait minimum label or packet sizes.
These targets are pending local verification, not guaranteed by
geometric scale alone. Shared-route separation and larger object
movement remain separate work; no production deployment or new
dependency is introduced.

### Slice 4b qualification

At `8c19dba40da498e6bbec50abde4ea400ba4587b8`, formatting, typecheck,
lint and 1,059/1,059 unit tests across 103 files passed, including
27 layout tests. All five browser gates passed, with 32 native frames
and four identical repeated captures. The smallest distributed
portrait label increased from 13.60 to 15.16 pixels (+11.43%); other
fixtures retained their minimum font metrics and the packet size
gate passed. Production and source remained unchanged.

Evidence: `tmp/fp057-slice4b-7ikx1nnq`; manifest SHA-256
`5f2a750353176305c2329ef0f36687cd61f488a4d28072ff38b168068d06bdd0`.
Assistant review of the two supplied portrait stills accepts the
packing improvement. Group headings remain small in dense scenes
and shared routes still need refinement.

## Slice 4c: bounded shared-route refinement

Explicit animated layouts run a single deterministic refinement pass
over the original safe paths. For each path with positive collinear
overlap, the existing orthogonal grid search uses a penalty of four
times shared segment length and at most one additional lane per
coordinate interval of at least 16 logical units. It keeps existing
endpoint ports and obstacle clearances. A replacement must strictly
decrease pairwise shared length and stay within 1.5 times the original
length plus 32 logical units; otherwise the original route remains.
The packing-only mode is retained as a test reference. Unplanned
diagrams do not opt into the new search.

Tests compare all four representative layouts against packing-only
geometry and verify the overlap metric, endpoint identity, deterministic
selection and route safety. The comparative offline browser gate
checks 32 frames against the checksum-verified Slice 4b evidence,
preserving object state, labels, packet size, timing and moving
ports. Shared length is measured on the stationary frame 105 in
each case; at least one case must improve and none may regress.
This is not a guarantee of zero shared paths, zero crossings,
full marker clearance or improved overlap on every moving frame.
No production changes, new dependency or model inference.
Local source and browser qualification remain pending.

### Slice 4c qualification

At `d2fff42f0b9173861fbdd37eab686f319b46cd1b`, formatting, typecheck,
lint and 1,061/1,061 tests across 103 files passed (29 layout tests).
All five browser gates passed, with 32 frames and four repeat
captures. Production and source remained unchanged.

Evidence: `tmp/fp057-slice4c-lhe8izms`; manifest SHA-256
`c61a4e5496aaddb026503e457e206c11f08abbfa60567bc3ba070cf05de8fb68`.
Stationary frame 105 pairwise shared route length decreased in all
four cases: agent landscape 83.02 to 7.55, agent portrait 375.53 to
8.44, distributed landscape 1290.16 to 32.79 and distributed portrait
1310.17 to 42.37 output coordinate units. The four supplied stills
were reviewed and accepted for this functional scope; additional
bends, crossings and dense headings remain possible.

## Slice 5a: persistable scene and render binding

A semantic diagram scene may carry a creator-owned optional
`objectAnimation: { fps, plan }` field at scene level. This keeps
the graph and its existing wire schema separate from choreography.
Provider-facing generation and proposal wire schemas remain unchanged.
The domain scene validator rejects legacy targets, invalid graph
references, repeated visibility/draw transitions, hidden endpoints
and packets before drawing. The temporal checks previously in the
renderer now run in the shared binding validator, which the renderer
also uses. Storyboards require the authored fps to match the format;
manifests require both the authored fps and exact resolved frame
count. Mismatches fail rather than implicitly dropping, stretching
or clamping events. Estimated duration is not treated as measured
audio timing.

The normal diagram composition now passes an explicit plan to the
qualified renderer. Existing absent-plan scenes retain their original
path. JSON round trips and standard/brand scene projection are tested.
The existing media pipeline can render a plan only when measured
audio plus pause matches its exact frame count. A future editor and
FP-058 must handle measured timing changes explicitly. Ordinary
scene regeneration and narration correction are temporarily blocked
for scenes with explicit plans, rather than silently discarding
choreography; the provider wire and prompts are not changed.

No database migration, new dependency or production deployment is
introduced. Studio editing, actual API/database revision tests,
live preview seeking, measured audio mismatch UX, AI planning and
native animated MP4s remain pending. Local source qualification pending.

### Slice 5a source qualification

At `13ffa2d1e741a04a8de78b318d2d7110e8c6aafa`, formatting, typecheck,
lint and 98/98 focused tests passed, including 13 animation
integration tests. Full regression: 1,074/1,074 tests across 104
files. Repository clean and synchronized.

## Slice 5b: draft animation event editor

Semantic diagram drafts can enable an explicit animation plan,
choose one of seven supported presets, edit existing node/connection
targets, edit scene-local frame ranges and motion direction, remove
events and explicitly remove the plan. The initial duration is the
rounded single-scene estimate at the storyboard fps, not a measured
duration or the exact cumulative allocation. Creators can edit the
authored frame count; a difference from the nominal estimate is
shown as a warning because a measured plan may intentionally differ.
The existing manifest validator still rejects resolved timing
mismatches. No automatic retiming is introduced.

Edits participate in the existing dirty, versioned save and approval
controls. Temporary invalid ranges, overlap and removed graph targets
remain visible for repair; the shared validators block saving and
approval of invalid choreography. Visual type changes are disabled
while a plan exists to prevent accidental loss. AI replacement and
narration correction controls are disabled for the selected animated
scene, while existing proposal cancellation/rejection remains possible.
An explicit empty plan is valid and static. Removing a plan restores
the original rendering mode. Event IDs are scene-local and duplicated
scenes deep-copy plans.

No automatic preview, measured-duration rebinding, database changes,
new dependencies or production deployment. Local source qualification,
browser interactions and persistence/live Player checks remain pending.

### Slice 5b source qualification

At `27c21626954185ce8dc7cb4ec4bdf947a61fef3e`, formatting, typecheck,
lint and 86/86 focused tests passed, including 17 editor tests.
Full regression: 1,091/1,091 tests across 105 files. Source clean
and synchronized.

## Slice 5c: Studio and private database qualification

Reuse the existing isolated Playwright server and intercepted API
fixtures to author request and response events in both orientations.
Check invalid duration and orphaned connection targets block saving,
repair without dropping events, duplicate/delete a draft scene,
cancel plan removal, save/reload and approve. Preview the frozen
fixture manifest in the actual Remotion Player; seek through drawing,
request, response, inactive and repeated request frames. Compare
the repeated packet markup. Fixture audio is silent, not synthesized
narration.

Separately, a disposable PostgreSQL instance with migrations 1–17
exercises the real workflow service: reject invalid choreography and
scene replacement, save, reject stale writes, reload from another
connection, approve, reject approved edits, fork and edit only the
fork. No deployed database access or new migration is needed. The
browser uses API fixtures; the database test uses real service code,
not an actual browser-to-database chain. The harness verifies private
resource cleanup and unchanged production identities and health.
Local qualification remains pending.

### Slice 5c qualification

At `a11de53aab9eb08c41056d4dc7e3c1bff3217b3e`, formatting, typecheck,
lint and all five isolated qualification gates passed. Both Studio
browser cases passed (7.3s and 6.2s), including nonsequential Remotion
Player seeking. Private PostgreSQL workflow persistence, stale edits,
approval and fork protection, fixture cleanup, source and production
integrity passed. Evidence: `tmp/fp057-slice5c-4ke3vui1`; manifest
SHA-256 `fc91dc8dfc32720ab719213b6e2e28a3fee1576c22f3995b916bbab235a30c4d`.
The browser used intercepted API responses and silent fixture audio;
the database used real workflow service code independently.
No complete browser-to-database chain or native video was certified.

## Slice 6a: detached AI animation planner

A separate provider operation accepts a validated storyboard, selected
unanimated semantic diagram and caller-supplied frame count. It sends
only the selected narration, graph and timing to inference. Model
output is restricted to one to twelve preset events, with known node
IDs and bounded frame ranges. FramePilot assigns stable scene-local
event IDs, version, fps and duration. Directed edges, conflicts,
visibility and drawing prerequisites are independently validated by
the existing domain schema. The operation permits one bounded repair
for invalid JSON/schema output, uses the existing 2048-token limit,
and never substitutes invented animation events after failure.

A pure application helper rejects an existing plan, stale selected
scene, incompatible timing and invalid choreography; it changes only
the selected scene's animation field. Callers must still fence the
revision/editVersion and supply authoritative resolved duration when
available. No new automatic invocation, persistence endpoint, worker
job or Studio control is introduced by this slice. Existing generation
and proposal contracts remain unchanged. Timing is not word-aligned;
FP-058 handles narration synchronization. No model or dependency
upgrade, production changes or real inference is performed here.
Source verification and live Qwen qualification remain pending.

### Slice 6a source qualification

At `278007513e76881e0d9b62e03f8e0f296edb08c0`, formatting, typecheck,
lint and 87/87 focused tests passed, including 20 planner tests.
Full regression: 1,111/1,111 tests across 106 files. Repository
clean and synchronized.

## Slice 6b: actual local model qualification

Use the installed qwen3:4b provider on the two existing semantic
architecture graphs, with reviewed synthetic narration, 30 fps
and a fixed 450-frame duration. The agent case requires four
ordered packet transfers from browser to gateway to agent and
back; the distributed case requires three from gateway to queue
to worker to database. Each required packet must start after the
previous required packet ends. Unrelated packets fail the fixture
gate. These are fixture-specific semantic checks, not a general
narration understanding guarantee.

Record the actual accepted plans, unchanged source storyboard,
applied storyboard, model digest, attempt count, final accepted
attempt metrics and packet coverage. No fallback or automatic
additional attempts after the planner's existing retry limit.
The harness checks prior evidence, model release and unchanged
production/source state. The installed model is not pulled or
replaced. Native video, actual speech alignment and automatic
workflow invocation remain outside this qualification.
Local execution pending.

### Slice 6b: semantic flow planner correction

The first actual Qwen3:4b qualification produced structurally valid
entrance, drawing and highlight events but no narrated packet
transfers. Both semantic qualification cases failed.

Flow diagrams with declared directed edges now request an ordered
array of existing edge IDs rather than arbitrary frame events.
FramePilot deterministically compiles the returned sequence into
positive, nonoverlapping packet intervals, assigns stable event
IDs and applies the existing authoritative domain validation.

The original general event planner remains available for reveal
diagrams and diagrams without edges. The correction retains the
bounded two-attempt policy and does not introduce synthetic fallback,
fixture-specific answers or new dependencies.

Equal-duration packet allocation is not speech synchronization.
The model remains responsible for selecting the correct narrated
connections and their order. Structural validation alone cannot
guarantee complete semantic accuracy for arbitrary narration.
The existing actual-model fixture qualification remains unchanged.

Source regression and repeated real Qwen qualification pending.
No production deployment or database migration.

### Slice 6b: narration-grounded semantic reasoning

At commit `224dd8ccdbaee0c7932eddebea37fec3673e8433`,
formatting, typecheck, lint, 30 focused planner tests and
1,121 regression tests passed across 106 files.

Actual Qwen3:4b inference passed the four-transfer agent
scenario but failed the distributed scenario. The latter
included two unrelated edges and omitted the database write.
Production remained unchanged.

The Ollama provider now supports optional reasoning mode.
Existing callers retain the previous non-reasoning default.
Semantic flow planning requests reasoning with a bounded
4,096-token budget and labeled directed connections.

The prompt explicitly distinguishes available graph edges
from narrated communication actions. Deterministic packet
compilation, domain validation, bounded repair behavior and
the existing real-model qualification remain unchanged.

This is a semantic quality improvement, not a guarantee of
general narration understanding. Reasoning may increase
inference time and requires a compatible model and server.
No fixture-specific answers, synthetic fallback, dependency
changes, database migration or production deployment.

Source and repeated real-model qualification pending.

### Slice 6b: accepted live reasoning qualification

At `0bb7d57adb76dd703cb24f0ece6b32747b434da7`, formatting,
typecheck, lint, 64/64 focused tests and 1,123/1,123 full regression
tests across 106 files passed. Qwen3:4b generated the correct four
agent transfers and three distributed transfers on its first attempt
in each case. Reported elapsed inference was 63.641 s and 48.695 s.
All five live qualification gates passed, including model release
and unchanged production. No fallback or native video certification.

Evidence: `tmp/fp057-slice6b-q9zhhb1u`; manifest SHA-256
`354207c297b2fd96a0958a9f6f5c29993b7c10c3c2fe3dbc34714991bc0cb6c8`.

## Slice 7: native export qualification

Run `python3 -B scripts/fp057-native-exports.py` from synchronized
clean main on the local Apple Silicon host. The harness verifies the
accepted evidence, compiles its exact applied storyboards through
the existing CLI silent manifest compiler and renders each 450-frame
fixture at native resolution. It checks H.264 metadata, full decoding,
extracts seven packet midpoint stills and retains checksummed evidence
under tmp. No additional inference, production writes, migration or
deployment. Manual playback and visual review remain necessary.
These are silent exports, not speech synchronization or automatic
production workflow certification. Local execution pending.

### Slice 7: technical native export result

At `0abcbc8d1f56a47f18f59db548afa9c444ac38bd`, formatting and
Python syntax checks passed, and both actual AI plans rendered
successfully as silent H.264 MP4s at 30 fps (450 frames, 15 seconds
each). The agent export is 1920 × 1080 and the distributed export
is 1080 × 1920. Both passed full decoding and metadata verification;
seven distinct packet midpoint samples were extracted. All five
technical gates passed, including prior evidence verification and
unchanged production and source. No additional inference, fallback,
migration or deployment was performed.

Evidence: `tmp/fp057-native-0intwzgv`; manifest SHA-256
`3008a69d64ae7d498803d22ba1258ea05c4ab6fc4d6db71a39a5e08fe1278dbd`.

Manual playback and visual acceptance remain pending; technical
checks do not establish aesthetic quality or visible packet accuracy.
Narration synchronization and automatic measured-duration workflow
integration are not certified. FP-057 remains open.

### Slice 7: distributed portrait visual acceptance

The supplied distributed MP4 and render-props JSON match their
recorded SHA-256 values. The supplied manifest matches the render
props and storyboard scene. Independent probing confirmed silent
H.264, 1080 × 1920, 30 fps, 450 frames and 15 seconds.

Review of 18 sampled decoded frames and three supplied screenshots
accepts the functional portrait visualization. All three intended
packet paths appear in order (gateway to queue, queue to worker,
worker to database); the active path is distinct from muted
connections. Remaining visual limitations include small group labels,
extra routing bends and limited movement over the short queue-worker
path during its four-second interval. Documentary polish and measured
speech synchronization remain later work.

Only the distributed portrait export was supplied for this review.
Landscape agent visual acceptance remains pending. No claim of
continuous real-time playback review, narration synchronization,
automatic workflow integration or publication readiness. FP-057
remains open.

### Slice 7: agent landscape visual acceptance

The supplied agent MP4 and render-props JSON match their recorded
SHA-256 values. The supplied manifest matches the render properties
and storyboard scene. Independent probing and complete decoding
confirmed silent H.264, 1920 × 1080, 30 fps, 450 frames and 15 seconds.

Review of 24 sampled decoded frames (including event boundaries and
intermediate positions) and four supplied screenshots accepts the
functional landscape visualization. The browser-to-gateway,
gateway-to-agent, agent-to-gateway and gateway-to-browser packet
movements follow the intended sequence and direction. Inactive
routes remain muted during the four transfers. The route separation
is adequate, but the diagram could use more horizontal space and
the packet-only motion remains basic.

Both native export visual reviews are now accepted. This is sampled
frame review, not continuous real-time playback or certification of
all animation primitives in native video. No narration, publication
readiness or automatic production integration is certified.

Implement the remaining FP-057 automatic measured-duration workflow
integration together with FP-058 to avoid temporary estimated timing
integration. Keep FP-057 open until this integration is qualified.
Further cosmetic refinements are deferred unless a functional
defect is identified. No production deployment.

## Final functional acceptance — 2026-12-06

At `829e9cba44278dc6c56ed1dd3229cbaf0ed2b1b3`, formatting,
all ten workspace typechecks, E2E typecheck, lint and all 1,161
regression tests across 108 files passed. All retained integration
evidence checksums and all 11 qualification gates were verified.
The successful media qualification at `bdf2d19` was not repeated
for formatting-only corrections. The repository remained clean.

Evidence: `tmp/fp058-integration-s95swa15`; manifest SHA-256
`314426527896d2a8f78e1ab882536cfd9595217e9253d56273798c24712a1065`.
FP-057 and FP-058 are completed within their qualified functional
scope. Exact word-level alignment, continuous listening, actual
standard/branded worker export publication and mid-inference
cancellation remain outside this certification. Applicable remaining
production checks carry forward to FP-059. No production deployment.

## Explicit authored motion v2 (source staged)

The opt-in scene contract `authoredMotion: {version:2, anchors:[...]}` expands the original highlight/packet vocabulary to the existing renderer's enter, exit, pulse, reject, state, move, draw and probe actions. Each anchor quotes an exact unique nonoverlapping spoken phrase and binds an existing node or directed edge; state and move retain their typed status/direction. The existing shared measured compiler allocates caption-segment frames and enforces object-animation graph, visibility, route and state prerequisites. V1 and historical manifests remain unchanged; conceptual-v1 permits highlights only. No generated planning fallback, new scheduler, disconnect/continuity extension or arbitrary executable properties. Local qualification and deployment pending. This change does not add queue occupancy, code panels, new artwork or broader documentary scene eligibility.
