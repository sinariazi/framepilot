# Animation registry (FP-007)

The trusted registry maps the five SceneSchema discriminants to React/SVG components. All rendering goes through the same master composition and full manifest validation. No generated JSX, arbitrary styles, external assets, scripts or URLs are executed. The manifest remains silent and asset-free until the media milestones. Scene-local fades are non-overlapping, and visual movement depends only on the current frame, FPS, scene props and duration.

- Typography: fade-up, scale-in, typewriter.
- Stick figure: person/guide, standing/sitting/thinking/pointing/walking, five facial expressions, idle/walk/gesture/appear.
- Diagrams: horizontal and vertical grid layouts and radial layout, bounded nodes, directed edges and staged reveal/flow.
- Line/bar charts: progressive drawing and growth, zero baseline, negative/constant values, sampled and shortened axis labels for dense charts.

These are initial general-purpose visuals, not an illustration engine. No object props (e.g. plants), narration or caption support. Dense diagrams, edge routing/crossings, long labels and portrait readability require editorial review and FP-028 layout work. Chart rendering faithfully uses supplied numbers; factual grounding and provenance remain FP-048. Local fonts may vary across platforms.

## Verification

From the repository root run the standard workspace verification and then:

```bash
pnpm --filter @framepilot/video render:registry
```

The command sequentially renders five independent hand-authored two-second fixtures from examples/registry/ into data/fp007-*.mp4. Each should be 1920x1080, 30 fps, 60 frames, H.264, silent. It stops on the first failed render. To inspect metadata and playback:

```bash
for type in typography stick-figure diagram line-chart bar-chart; do
  echo "$type"
  ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames:format=duration -of json "data/fp007-$type.mp4"
done
open data/fp007-*.mp4
```

Verify each scene visually, especially text, character poses and chart/diagram motion. These standalone fixtures do not test multi-scene timeline compilation (FP-008). No new dependencies are required.

Status: FP-007 verified. All 96 tests and workspace checks passed. Five independent two-second H.264 videos rendered successfully; ffprobe confirmed 1920x1080, 30 fps, 60 frames for each. User confirmed character motion, diagram reveal and chart animation. Frame rendering took 3.130–3.148 s per fixture at concurrency 1, excluding bundling and encoding. Complex layout and sustained workload benchmarks remain pending.

## FP-037 Slice 1 — Character gesture rig

The existing stick-figure discriminant gains two optional typed actions: waving (raised moving hand) and presenting (two open gesturing arms). Both require standing and idle/appear, with a shared exhaustive action-to-pose map used by the schema and Studio. The fixed two-joint arm rig derives forearm angles from the scene-local frame and FPS; forearm lengths remain constant. Existing action geometry, scene types, component version, stored manifest shape and SVG-only fallback remain unchanged. AI planning and scene proposal prompt versions advance to describe the two actions honestly; unsupported actions still use diagram/typography fallback. No generated SVG, dependencies, new assets or database migration. The existing deployed images do not yet support these new action values; use only isolated source fixtures until coordinated qualification/deployment. Unit and real motion export verification pending.

### FP-037 Slice 1 acceptance and Slice 2 presentation stage

99f7400: 676/676 tests (77 files), format/lint/typecheck passed; four real silent 1080p H.264 gesture renders at 30 fps/60 frames, 59/60/60/60 distinct decoded frames, 29/29 local evidence checksums, production fingerprints unchanged. Evidence tmp/fp037/gesture-cRE6VK. Uploaded waving-landscape.mp4 independently decoded, 47707 bytes, SHA-256 9ccb8e8fde7ff7f104023f158f04dfd48882e6062275d48eb3951c2b2272734f, 60 frames/59 distinct. Eight supplied WebP stills inspected: poses and limbs recognizable, no visible clipping in both orientations; unused space particularly landscape limits storytelling. Other three original MP4s not independently inspected. Accept the primitive, not complete editorial quality.

Slice 2 adds an optional typed presentation board to presenting only, title up to 80 characters and one to three points up to 64 characters. Studio editing clears incompatible board state. Frame-local staged reveal, fixed bounded stage geometry with side-by-side landscape and stacked portrait, theme tokens and conservative text fit. Legacy scenes have no new property and retain their existing rendering path. Reveals are scene-local, not aligned to individual spoken words. A host resource gate precedes each board render. AI prompt versions advance; no new dependencies, migration or deployment. Run the gesture render script with --presentation-board for four normal/dense both-format source fixture renders; local and visual verification pending.

### FP-037 Slice 2 acceptance and Slice 3 comparison scenes

9b70a0b: format/lint/typecheck and 688 tests (78 files) passed. Two initial resource gates correctly refused rendering at swap 6220.25 and 6204.25 MiB. Confirmed macOS restart resolved accumulated swap; all four normal/dense board renders at 1080p, 30 fps, 60 distinct frames each, full decode and 29/29 local evidence checksums passed. Four supplied final-frame WebPs independently opened at original dimensions and visually reviewed: maximum text wraps and no visible clipping in both orientations. Deliberate W strings are stress fixtures, not editorial content. Earlier frames and original MP4 bytes were not independently inspected. Production identities and fingerprints unchanged; final swap 0 MiB and memory availability indicator 45%. Evidence tmp/fp037/presentation-QI2nnZ. Accept board primitive, not complete documentary editorial quality or continuous workload readiness.

Slice 3 adds a sixth typed scene type, comparison: two qualitative panels with bounded title/labels/details, deterministic built-in schematic hub/network/sequence/cycle geometry, staggered reveal, responsive side-by-side/stacked layout. Both draft generation and scene proposal schemas include comparison, Studio defaults/editing and generation summaries updated. Legacy five scene types unchanged. No invented measurements, custom SVG, new assets/dependencies or migration. New source fixture and --comparison render mode exercise both symbol pairs and max-length text in both formats. No production deployment. Local source, render and visual checks pending.

### FP-037 Slice 3 acceptance and Slice 4 whiteboard drawing

ba403e6: 706/706 tests (79 files), format/lint/typecheck passed; four real comparison fixture renders (58/60/56/58 distinct decoded frames, H.264 1080p, 30 fps, 60 frames), full decode and 29/29 local evidence checksums. Four supplied final-frame WebPs reviewed at 1920x1080 and 1080x1920: recognizable hub/network/sequence/cycle symbols, no visible clipping, dense text wraps. Original MP4s and earlier frame bytes not independently inspected. Schematic rather than measured data or cinematic editorial output. Production fingerprints unchanged, final memory indicator 40%, swap 0 MiB, disk 48 GiB. Evidence tmp/fp037/comparison-XneFx0.

Slice 4 adds a seventh typed scene, whiteboard: ordered two-to-four steps, bounded title and labels, trusted built-in observe/idea/action/check line drawings with sequential per-path stroke animation and label reveal. Draw within the first 80% of scene duration (at most six seconds), hold completed drawing; no generated paths, custom code, external media, dependencies or migration. Responsive horizontal/stacked stage, editable labels, symbols, addition/removal and step order. AI plan and proposal contracts and versioned guidance extended. New standalone fixture and --whiteboard mode render normal/dense both-format samples under the existing resource gate. Legacy rendering paths unchanged. Local verification pending; no deployment. Reveal timing is not word-aligned, and compound subpaths may draw simultaneously; no simulated hand or arbitrary illustration drawing.

### FP-037 Slice 4 acceptance and Slice 5 quote compositions

1095727: 726/726 tests (80 files), format/lint/typecheck passed; four real whiteboard renders (54/60/58/59 distinct decoded frames, H.264 1080p, 30 fps, 60 frames), full decode and 29/29 local evidence checksums. Four supplied final-frame images visually accepted: all four icons recognizable, dense text wraps, no visible clipping in either format. Uploaded whiteboard-landscape.mp4 independently decoded, 83884 bytes, SHA-256 eeee2e6dacbdf29be6837a1b2fa3934740dd109a6dd6262196bbe0ef007c513a, H.264 1920x1080 30 fps, 2 seconds, 60 frames/54 distinct; sampled frames 4/12/20/28/36/44 show successive partial strokes and label reveals. Other three original MP4s not independently inspected. Production unchanged, final memory indicator 36%, swap 0 MiB, disk 48 GiB. Evidence tmp/fp037/whiteboard-9oQPMs. Accept the fixed drawing primitive, not arbitrary hand drawing or full documentary visual quality.

Slice 5 adds an eighth typed scene, quote, with two distinct strict modes: unattributed takeaway (model-generated or creator-edited), and quotation with required creator-supplied attribution and source. Both generation and scene proposal wire schemas explicitly restrict quote to takeaway, rejecting generated quotation mode or attribution fields. Studio supports editing either mode, removes attribution on switching to takeaway, and requires nonblank metadata before approval. Attribution is not source/rights verification; quotations visibly identify their creator-supplied unverified status. Full text and metadata reveal deterministically with bounded typography, an editorial accent rule and theme colors in both orientations. No fabricated real attribution in fixtures. Standalone fixture and --quote mode exercise normal takeaway and dense synthetic creator-supplied quotation. No new dependencies, assets, migration or deployment. Local and visual verification pending.

### FP-037 Slice 5 acceptance and Slice 6 illustration camera movement

8ee5a86: 746/746 tests (81 files), format/lint/typecheck passed; four real quote fixture renders (43/49/49/48 distinct decoded frames, H.264 1080p, 30 fps, 60 frames), full decode and 29/29 local evidence checksums. Four supplied final-frame images reviewed: maximum text, author and source visibly fit in both orientations; separate takeaway and creator-supplied unverified quotation modes. Original MP4 bytes and earlier frames not independently inspected. Production unchanged, final memory indicator 38%, swap 0 MiB, disk 48 GiB. Evidence tmp/fp037/quote-0OC5HT. Accepted bounded composition, not factual attribution verification or complete editorial quality.

Slice 6 adds optional frozen illustration motion presets static/push-in/pull-out/pan-left/pan-right, scene-local smooth progress, maximum 18% scale increase and 6.5% horizontal displacement from center. A clipped viewport prevents movement into header/footer; absent motion retains the old exact static rendering branch. Existing verified attachment transaction supports explicit same-image motion changes (and static reset) while preserving audio, captions, timing, metadata and source snapshot. Studio chooses motion after inspecting a registered asset; current disabled illustration-edit capability remains unchanged. No AI-generated paths, arbitrary transform, new media, inference, dependency or migration. The existing verified silent staging helper and a dedicated camera render script exercise all four moves in both orientations using retained verified native image bytes. Local source/render and integrated preview/publication qualification pending; no deployment. Cropping is intentional and may obscure edge subjects; manual preview is required. No claim of full-frame documentary imagery or generic uploaded-image support.

### FP-037 Slice 6 acceptance and Slice 7 extended movement

a461552: 757/757 tests (82 files), format/lint/typecheck passed; ten actual static/motion 1080p H.264 fixtures at 30 fps/60 frames, full decode and 65/65 local evidence checksums. Eight animated samples each have 60 distinct decoded frames; static references have 30/60, so decoded frame counts alone are not proof of movement or exact historical pixel parity. Exact retained native image hash verified locally; no inference. Uploaded push-in-landscape.mp4 (609008 bytes, SHA-256 d7680cb9e31e8e890fac65eef15d7f814fe54b3417b62b76f936a46a95c2f21e) and pan-left-portrait.mp4 (798625 bytes, SHA-256 58a3d156a4d04662822c679cf376ee16ab8a960beaf0beaeedee26c9477cae02) independently fully decoded, 60 distinct frames each. Frames 0/30/59 show intended zoom/pan, fixed header/footer and no visible overflow. Other eight original MP4s not independently inspected. Production unchanged, final memory indicator 41%, swap 0 MiB, disk 48 GiB. Evidence tmp/fp037/camera-nfnYKf. Accept bounded camera primitive, not historical pixel parity or full-bleed composition; integrated preview/publication still pending.

Slice 7 adds explicit walking-cycle and celebrating actions with schema-enforced poses, existing Studio action selector and updated AI planning/proposal guidance. Walking-cycle uses deterministic in-place alternating two-segment legs (one foot at ground height), fixed-length counter-moving arms and scene-local one-second cycle; celebrating uses raised oscillating forearms. Old pose/animation and action paths remain unchanged. No world-space foot locking, character travel, jumping, lip sync, generated geometry, assets, dependencies, migration or deployment. Local render mode --movement verifies both orientations. Source, motion and integrated checks pending.
