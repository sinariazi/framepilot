# Persistent mechanism board

Status: source implementation; rendered and actual authored export qualification pending.

The optional mechanism-board-v1 presentation extends state-sequence-v1 without
replacing the existing table or layered actor modes. It uses pinned actor
artwork v2, stable stage slots, larger illustrations and an accent ring on
narration-bound changes. Portrait stacks actors; landscape arranges them
side-by-side. Unreached values are absent; comparisons show only changed prior
values. Native theme and caption area are preserved.

Optional continuity carries the immediately previous board's final state into
the opening of the next scene. The full storyboard validates adjacency,
ordered graph roles, labels, artwork digests, graph relationships and exact
opening cells. Internal manifest adjacencies are checked again. A modular
manifest may start at a continuation: the opening is already frozen in the
validated scene, so no previous rendering or external state is required.
This is an illustrative state sequence, not a simulator or runtime telemetry.
The saved theme's scene transitions remain unchanged; this does not add
cross-scene camera tracking or guarantee a seamless fade.

Studio exposes the new presentation selector; continuity is explicitly
authored via the normal wire contract. The channel export and authoring skill
describe the same feature. No migration or separate renderer is required.

Qualification:

- Existing composed and layered fixtures remain supported.
- Run `bash scripts/qualify-composed-artwork.sh --persistent --source-only` for
  schema, geometry, measured choreography and manifest regression coverage.
- Run `bash scripts/qualify-composed-artwork.sh --persistent` with the native
  Chrome executable configured. Inspect opening/closing and anchor event
  frames at phone width, plus both full MP4s.
- Inspect an actual authored video through Studio Media, Preview and Export;
  verify caption timing and audio separately. Synthetic fixture silence is
  not a substitute for real speech. No editorial approval is inferred.

## Guided direction (next combined batch)

The optional `direction: "guided-v1"` field is supported on `flow-v2`
and `state-sequence-v1` with `presentation: "mechanism-board-v1"`,
with pinned actor artwork v2. It is an additive authoring choice, not a
second renderer. Studio and channel context expose it. Existing unmarked
boards, flows, comparison, and chart contracts remain available.

- Route correction for all artwork-v2 composed flows: clamp the path inset
  to 24% at either endpoint, so a short route cannot collapse to its midpoint.
  Dynamic marker clearance still protects actor and group labels. Historical
  recorded exports remain immutable; re-rendered v2 flows use the correction.
- Guided flow: choose orientation-aware actor geometry and wider corridors
  in the existing diagram layout. Adjacent flat actors form a linear stage;
  nonadjacent or grouped actors use the existing bounded packing and routing.
  Actors appear when introduced by authored inventory or a reached transfer.
  Every actor must participate; use the standard presentation for a static
  overview. The projected inventory and transfer windows remain authoritative.
  Transfers have a short arrival hold inside their allocated window where
  sufficient frames exist. Guided camera frames the complete protected stage
  with a bounded ease-in/ease-out and active phase focus; captions are untouched.
- Guided mechanism boards: larger portrait artwork, bounded active-actor
  emphasis and reduced redundant phase labels. Continued boards must keep
  identical direction as well as actor identities, graph and opening cells.
  The native theme's transitions remain unchanged; no arbitrary camera paths,
  arbitrary transformations, new execution events or global transition policy.
- Existing unit stacks and other evidence panels retain their prior treatment.

The Mac persistent fixture at 01f6bc71 (evidence
`tmp/composed-artwork-review-mmuXQ0IV`) passed all 134 focused tests and
both 900-frame native exports. The exact uploaded clips were visually sampled:
state continuity at 17.50 seconds worked, with the next change at 20 seconds.
The response marker was effectively stationary at 7.5–10 seconds, including
8.6 seconds, which motivated the correction above. Editorial HOLD remains.

Run `bash scripts/qualify-composed-artwork.sh --guided --source-only` or
the full native render with `--guided` (same four-scene fixture, 30 seconds).
Inspect actual motion, final arrival, safe routes, meaningful stage filling,
each orientation, and the unchanged queue-to-next-message boundary.
Compare the rendered fixture with the reference and inspect a real measured
narrated export before editorial acceptance. Source qualification does not
imply deployment or publication.

## Guided direction Mac qualification (2026-12-20)

- Evidence: `tmp/composed-artwork-review-fTJHnnvL`.
- Focused regression tests: 151/151 passed.
- Workspace and E2E typecheck: passed.
- Both native 900-frame exports passed stream, decode and frame checks.
- Landscape SHA-256: `6882cd00af43fb0cd9622a50d30c6239966c4e8adaef0083fd7c6d4d0811f752`.
- Portrait SHA-256: `5ee5f91c3f25247f19ed2a8b1e25a20388fcfe6a85cf11645d82cce32382b52b`.
- Uploaded render hashes verified against Mac qualification.
- Sampled visual review confirms improved response motion,
  progressive visibility, label clearance and actor continuity.
- No inference requests or production mutations.
- All four repository-linked global skills verified.
- Editorial HOLD remains: artwork scale, composition density,
  evidence visualization and actual narrated production
  still require qualification.
