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
