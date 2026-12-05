# FP-056 — Semantic visual objects

## Architecture

Extend the existing diagram scene rather than introducing a new renderer.

The AI produces validated data. Trusted React/SVG components own all
geometry, styling and eventual animation behavior.

The initial contract is intentionally detached from the active scene
union. Integrate it only when the corresponding renderer and editing
support are ready. Existing storyboard and manifest contracts remain
unchanged.

## Slice 1 — Object vocabulary and icon primitives

Thirteen supported object kinds:

| Kind     | Purpose                                    |
| -------- | ------------------------------------------ |
| generic  | Neutral conceptual object                  |
| server   | Compute or application server              |
| database | Persistent data storage                    |
| cloud    | Cloud service or environment               |
| api      | Service interface or gateway               |
| user     | Human actor                                |
| browser  | Browser application                        |
| computer | Local workstation                          |
| queue    | Buffered messages or work                  |
| document | Structured or textual data                 |
| tool     | External capability                        |
| memory   | Working memory or cache                    |
| ai-agent | Autonomous or assisted reasoning component |

The detached version-1 object diagram contract uses stable object IDs,
typed nodes, explicit directed edges, group membership and optional
parent-group references.

Bounds:

- At most twelve nodes and twenty-four directed edges.
- At most four groups and two levels of group nesting.
- Nonempty labels of at most forty characters.
- Nonempty titles of at most eighty characters.
- Horizontal and vertical layouts initially.
- Every group must contain at least one descendant node.
- Node and group IDs share a unique namespace.
- Edges must connect distinct existing nodes.
- Duplicate directed edges, dangling references and cycles in group
  containment are rejected. Cyclic data flows remain valid.

The structural JSON Schema is suitable for future provider requests.
Every response must additionally pass semantic validation.

The renderer-owned glyph library uses original fixed SVG paths within
a shared 48x48 coordinate system. Object styling accepts validated
theme colors. No arbitrary SVG, HTML, external image URLs, executable
code or model-provided styles are supported.

## Compatibility

This slice does not change DiagramScene, the animation registry,
component version, database schema, AI prompts or the active storyboard
schema. Legacy diagram rendering therefore retains its existing path.

No semantic diagram is available in Studio yet. The glyphs are
implemented and tested independently, but are not wired into the
existing video composition.

## Remaining implementation

1. Deterministic bounded responsive group and node layout.
2. Connection routing and renderer integration.
3. Editable Studio controls and persistence qualification.
4. Brand projection, AI planning guidance and proposal integration.
5. Actual landscape and portrait video and legacy visual regression.

Object-level motion and narration cue choreography are FP-057 and FP-058.
Long-form planning and generation are FP-059.

No inference, video rendering, database migration, image rebuild,
security risk approval or production deployment is part of this slice.

## Slice 2 — Responsive layout and connection routing

The detached layout engine operates exclusively on semantically
validated object diagram data and supported video formats.

Recursive packing reserves group headers, nested container margins
and node separation before applying a uniform viewport scale. The
portrait format uses vertical reading order. Stable object identity
and input ordering are preserved.

Directed connections use deterministic orthogonal visibility-grid
routing around expanded node rectangles and group header obstacles.
Connections terminate on the source and destination node boundaries.
Reciprocal edges use opposite port offsets.

The engine rejects invalid contracts before layout and fails explicitly
if it cannot establish a safe route. Geometry is independent of the
edge inventory and does not depend on browser measurements.

Two representative fixtures are provided:

- `examples/object-diagram-agent.json`: browser, gateway, AI agent,
  memory, tools and knowledge store within nested environments.
- `examples/object-diagram-distributed.json`: distributed event
  processing with queue, worker, database, cache and operator.

Tests cover both orientations, maximum supported inventories,
nested containment, collision avoidance, connection endpoints,
orthogonal routing, reciprocal ports and deterministic reflow.

Limitations: edge-to-edge crossings and shared route segments are
permitted; group boundaries may be crossed by connections. This is
not an optimal graph drawing algorithm. Geometric fit does not
establish actual text readability. Dense layouts expose an advisory
flag and require subsequent visual review.

The layout engine and fixtures remain detached from the active
storyboard union and renderer. Actual rendered label readability,
brand composition and preview/export parity remain pending.

## Slice 3a — Standalone semantic diagram renderer

The semantic renderer combines the qualified recursive layout and
trusted SVG glyph library inside the existing SceneCanvas.

Three independent visual layers contain group boundaries, routed
directed connections and semantic node cards. Node, group and edge
identities remain stable throughout the composition timeline.

Object entrance and connection drawing use explicit local frame
progress. Connection drawing follows physical polyline length and
preserves orthogonal turns. Arrowheads follow the last visible
segment without relying on globally scoped SVG marker identifiers.

Labels are rendered as literal text using the existing conservative
font-fitting helper. Theme tokens control colors and font families.

This is a detached visual component. The active storyboard schema,
legacy DiagramScene, animation registry, manifests, database and AI
prompts remain unchanged.

Browser qualification uses actual React-generated markup in offline
Chromium, including landscape, portrait, light and dark themes,
an intermediate animation frame and a maximum-node label stress
fixture.

Actual visual acceptance, integrated Remotion composition behavior,
caption-band presentation and preview/export parity remain pending.
Dense layouts may require editorial simplification. Edge crossing
optimization is outside this slice.

## Slice 3a — Visual acceptance record

Accepted for standalone engineering scope at `efdf00c307963089922f2894aa4aa13bd3e8fa1b`. All 20
qualification gates, 23 new focused tests and 940 full unit tests passed.
Six native-resolution Chromium captures passed automated containment and
browser checks and their uploaded derivatives were visually reviewed.
Evidence: `tmp/fp056-slice3a-ns_xl9it` (manifest SHA-256
`2cc4f4e5299a99aca77950fd91b8add8078c70e1381b74ec94f844fe5ebcafcd`).

Shared connection paths can be ambiguous, complex portrait composition
uses space inefficiently, and the distributed portrait minimum measured
label size was 13.62 px. The dense portrait fixture is a stress test,
not a commercial editorial template. Native PNG files remain in local
evidence; uploaded screenshot derivatives were reviewed visually.

## Slice 3b — Versioned composition integration

The existing diagram scene accepts an explicit `objectVersion: 1`
contract alongside the unchanged strict legacy props. The scene boundary
applies the full semantic validator to versioned diagrams. The existing
DiagramScene dispatches versioned props to ObjectDiagramVisual; the
legacy visual path and component version remain unchanged.

The shared registry therefore supports semantic diagrams in standard and
branded compositions without another scene type. Provider generation and
scene proposals intentionally retain the legacy diagram output schema.
Studio semantic visual properties are temporarily read-only; the existing
legacy editor continues to work. Authoring controls are the next slice.

Source integration tests cover validation, silent timeline preservation,
brand projection, explicit renderer dispatch and legacy rendering. Local
format, typecheck, lint and regression qualification of this commit are
pending. Actual Remotion preview/export parity, caption-band readability,
persistence and AI-generated video qualification remain open. No production
deployment, migration or release authorization is implied.

### Slice 3b source qualification — 2026-12-05

Local verification at `a6ed60ea39e34dd080937b181fdee7d0292ff0bc` passed formatting,
workspace and E2E typechecks, lint and all 948 tests across 97 files,
including seven integration tests. Actual Remotion parity remains pending.

## Slice 4a — Semantic diagram draft authoring

Draft authors may explicitly convert a legacy diagram to the versioned
object contract. IDs, labels, connections and scene metadata are retained.
Radial diagrams convert to horizontal only after confirmation. Conversion
is refused when the shorter semantic title or label limits are exceeded.

The semantic editor supports all thirteen kinds, object labels,
membership, nested group creation around an existing object, group
labels and parent selection, directed edge editing and removal.
Deleting a node removes incident connections. Moving or removing a node
prunes empty boundaries; removing a group promotes its members.
Structural changes must satisfy the full semantic schema before applying.
Text fields use the existing storyboard validation before save.

The existing draft save, revision version and approval boundaries are
unchanged. No migration or new API is introduced. Unit tests cover
conversion, group and edge operations, immutability and serialization.
Local regression and browser-backed save/reload verification remain
pending. AI generation remains gated to legacy output.

### Slice 4a source qualification — 2026-12-05

Local formatting, typecheck, lint and all 957 tests across 98 files
passed at `1a90904480cbd4e712733664b0d814c9660c3e0c`. Nine new authoring tests passed.

## Slice 4b — Browser and persistence qualification

Two Playwright cases exercise legacy conversion, nested grouping,
invalid structural edits, save/reload, approval and semantic preview
in both orientations. The existing browser API fixtures are used.
Separately, a disposable PostgreSQL instance exercises real workflow
persistence, stale-version rejection, approval immutability and fork
isolation. These checks are complementary rather than a single live
browser-to-database session. No provider inference or export is required.

Qualification is pending local execution. Production remains unchanged.

### Slice 4b qualification — 2026-12-05

At `ad6dc4eb6ea1186e52e5ca39269c4d72784e9727`, both Chromium authoring and preview cases and the
separate real PostgreSQL persistence smoke passed. All five qualification
gates passed, including cleanup and unchanged production. Formatting,
typecheck and lint passed. Evidence: `tmp/fp056-slice4b-axk9c_6_`;
manifest SHA-256 `3d5889761362861f7dc2ce9cb8c19c0534257412e735210c59213326e75885cb`.
Browser API fixtures and the real database smoke remain separate;
a live browser-to-database session is not certified.

## Slice 5a — Provider semantic diagram planning

Storyboard generation and selective scene proposals accept the existing
versioned semantic diagram contract alongside legacy diagrams. The
provider wire schema is structural; SceneSchema still enforces semantic
references and containment before a candidate can be accepted. Prompt
guidance prefers concise typed objects, limited groups and meaningful
connections, not arbitrary geometry or code. Legacy output remains valid.

Prompt versions advance to 1.13.0 and scene-1.10.0. Model selection,
token limits, temperatures and bounded repair counts remain unchanged.
The preferred generated node count is guidance, not a new schema limit.
The existing user review, revision and persistence boundaries are retained.

Mock-provider tests cover accepted versioned output, retained narration,
repair of invalid group references, rejection of arbitrary markup fields,
and isolated scene proposals. Source qualification and real local Qwen
inference remain pending. Actual video export and visual review remain
required before FP-056 closure.

### Slice 5a source qualification — 2026-12-05

At `9fcb31efa061bf372b185df279a1aebc20f296b3`, formatting, typecheck, lint and all 963
unit tests across 98 files passed, including 35 generation tests and
18 selective scene proposal tests.

## Slice 5b — Local AI and native video qualification

The local smoke uses the installed Qwen 3 4B model and two reviewed
scripts, without generating or rewriting their narration. The normal
storyboard planning path and bounded repair policy remain in effect.
The request scene must contain relevant typed objects and connections;
no fixture substitution is permitted for a rejected generated plan.

The native render fixture includes the two reference architectures,
the actual generated diagram for that orientation and an unversioned
legacy diagram. It produces a standard landscape composition and a
branded portrait composition at 30 fps. Short three-second samples
use synthetic silent WAV assets and burned-in captions to exercise
caption clearance, not speech quality or narration synchronization.

Decoded frame counts, dimensions, codec and extracted review frames
are checked. Local evidence and production fingerprints are retained.
Human visual review and legacy pixel-equivalence qualification remain
pending. This is not a production deployment or end-to-end narration
generation test.

### Slice 5b live qualification interruption

At `5f3c7f0f18ba9cd2ad2a8d1132d7d5ebb27ce3da`, formatting, typecheck and lint passed.
Both actual Qwen 3 4B visual-plan cases failed structural validation
after bounded repair. No render was started. Production fingerprints
remained unchanged. Evidence: `tmp/fp056-slice5b-lt80rysj`, manifest
SHA-256 `b98ec7012737099ab79a7ffa47f75752ce1b1d24df65a13d00225e62288eb909`.

The exact rejected values were not retained, so the cause is not yet
established. Recovery adds bounded schema paths to repair feedback and
captures only synthetic smoke response content locally. The schema,
model, prompt version and retry limits remain unchanged. No general
production raw-response logging is introduced.

### Slice 5b provider grammar recovery

At `2b8890826d337510c5cda950d821e910dc9fc899`, all 964 unit tests across 98 files,
formatting, typecheck and lint passed. Both live cases failed after
bounded repair. Captured responses showed all four completed inference
requests returning empty objects for semantic titles and labels, while
object kinds, IDs and connections were structurally meaningful. The
semantic text fields use multiple regex constraints; an incompatibility
with structured-output grammar conversion is the working hypothesis,
not yet a confirmed provider defect.

Evidence: `tmp/fp056-slice5b-6kc6is0g`; manifest SHA-256
`2436b4ebfb998b3ff23dfcb782a029d620512788b20767820d34f5f2cdaa8ede`.
Production remained unchanged; no rendering began.

Use a separate provider-only diagram schema with explicit bounded
string fields for title and node/group labels. All other schema fields
remain unchanged. Both storyboard and scene-proposal generation still
validate against the original strict wire and domain schemas. No
coercion or fabricated labels are permitted. Prompt versions advance
to 1.13.1 and scene-1.10.1. Model and retry limits remain unchanged.
Actual inference and render qualification are pending.

### Slice 5b live AI qualification and video recovery

At `60586f11205066929f89d205e3b41862e812d687`, all 972 unit tests across 99 files,
formatting, typecheck and lint passed. Both local Qwen 3 4B cases
passed on the first attempt with valid titles, labels, four typed
objects and three directed connections per requested diagram.
The agent case took 29,995 ms (3,746 prompt and 399 output tokens);
the distributed case took 28,542 ms (3,749 prompt and 412 output tokens).
These two samples do not certify general generation reliability.

Evidence: `tmp/fp056-slice5b-s__e9eop`; manifest SHA-256
`95d549afd6098fd1b810760c77b45d1765ce4934dd87f76d9d6be8885af7019e`.
The landscape encode completed with 360 decoded H.264 frames at
1920x1080, 30 fps, duration 12 seconds. Read-only FFprobe diagnostics
reported `yuvj420p` with `color_range=pc`. The original exact
`yuv420p` assertion interrupted qualification before portrait rendering.
All 16 retained files passed checksum verification; production was unchanged.

The qualification accepts ordinary `yuv420p` or explicitly full-range
`yuvj420p` with `pc` signaling, while preserving codec, dimensions,
frame count and frame rate checks and adding duration and stream-count
checks. Probe reports are saved before validation. Recovery is bound
to the exact retained manifest, source commit and production snapshot.
It reuses the successful model responses and landscape MP4 only after
checksum verification and regeneration of identical render inputs.
No renderer, export encoding policy or production runtime is changed.
Portrait rendering and visual acceptance remain pending.

### Slice 5b native media qualification and assistant visual review

At `0a986e745f7d3c5de0539b88591fa26b0496d9d3`, the checksum-bound recovery
reused both first-attempt Qwen outputs and the existing landscape video.
All seven technical gates passed. The two H.264 exports contain
360 landscape frames (12 seconds) and 480 branded portrait frames
(16 seconds), each at 30 fps with explicitly signaled full-range
8-bit 4:2:0 color. All ten review frames were extracted. Production
remained unchanged; no additional inference was run.

Evidence: `tmp/fp056-slice5b-8pgp1qi9`; manifest SHA-256
`b9a3c5f52ca3d1dddcd85b6778cbe0dcae8f3849d9ed665d790d9a04c1d7a3a9`.
The original outcome records visual review as pending at capture time.
Subsequent assistant review of all ten uploaded images accepts the
functional object-library foundation: recognizable glyphs, nested
boundaries, readable main labels, caption clearance, brand colors and
intact legacy examples in both formats. Uploaded review images are
not a byte-level substitute for the original PNG evidence. No human
review or continuous playback inspection is asserted.

Residual quality issues: the generated landscape vertical chain wastes
horizontal space; dense portrait architecture group headers and objects
are small; several shared or closely spaced routes are difficult to
trace. The generated agent connects tool directly to memory although
the supplied narration assigns storage to the agent. Both live plans
use no groups, so complex model-generated grouping is not live-qualified.
The generated distributed response scene also leaves a server
unconnected; only its request scene was rendered. Schema validity does
not certify conceptual fidelity. No narration synchronization or
commercial documentary quality is certified. The intermediate frame
captures do not establish continuous or narration-synchronized motion.

## Slice 5c — Approved legacy regression

Run the existing native visual comparator in isolated verification-only
mode against the unchanged approved reference. Require all 18 still
comparisons to pass using existing thresholds; separately compare
exact decoded RGB hashes for the landscape and portrait final legacy
diagram stills. Exact equality of these two sampled stills is not
a claim of full-video pixel equivalence. No reference updates,
additional inference or semantic video rerender are needed.
Local execution remains pending.

### Slice 5c closure — 2026-12-05

At `f3083929f4f58c77b7e7792e5583c526e278d0b3`, the unchanged approved legacy comparator
passed 18/18 sampled native stills with zero decoded RGB differences
(mean, changed fraction, tile mean and tile changed fraction all zero).
Both final diagram stills matched exact decoded RGB SHA-256 hashes.
All three qualification gates passed and production remained unchanged.
Evidence: `tmp/fp056-legacy-0cnxxl90`; manifest SHA-256
`068e3aba54da2f89f5103e884412cf7095f6da9cf8bcdecd94b4ef169fc417a7`.

FP-056 is implemented within its qualified functional scope. The
previously documented readability and routing refinements carry into
FP-057; semantic fidelity and generation diversity carry into FP-059.
No full-video pixel equivalence, actual narration, human playback review,
complex provider-generated grouping or production deployment is certified.
