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
