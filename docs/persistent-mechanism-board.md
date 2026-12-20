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
