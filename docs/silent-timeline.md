# Silent timeline compiler (FP-008)

The pure @framepilot/timeline package depends only on domain schemas. compileSilentTimeline accepts unknown storyboard and theme input plus explicit manifest/project/revision identity, component version, seed and optional per-scene transitions. It validates input, theme identity, scene IDs and props, allocates integer frame ranges, then validates the resulting VideoManifest. It preserves narration text but produces no audio/captions/assets. No I/O, clock, random IDs or renderer dependencies.

Frame ranges are half-open [startFrame, startFrame + durationInFrames). Each end is the nearest frame of cumulative estimated seconds times FPS; a tiny numerical tolerance stabilizes half-frame ties. Adjacent scenes share a boundary, and the final duration is the last boundary, not the sum of independently rounded estimates. Supported FPS: 24, 30, 60. Cut is default; an optional fade-in occupies existing scene frames and never overlaps another scene. Unknown scene IDs, invalid fades, invalid inputs and limits fail explicitly.

The FramePilotTimeline fixture composition compiles examples/storyboard.json with examples/theme.json and uses exactly the same MasterComposition and calculateMetadata as FramePilot. The original single-scene composition and fixture render commands remain unchanged. The timeline fixture has five scenes, 930 frames, 30 FPS, 31 seconds:

| Scene        | Start frame (inclusive) | End frame (exclusive) | Seconds |
| ------------ | ----------------------: | --------------------: | ------: |
| Typography   |                       0 |                   150 |       5 |
| Stick figure |                     150 |                   330 |       6 |
| Diagram      |                     330 |                   540 |       7 |
| Line chart   |                     540 |                   780 |       8 |
| Bar chart    |                     780 |                   930 |       5 |

Diagram uses a 12-frame fade-in from the theme background, inside its existing seven-second range. Entrance animations may intentionally have a blank or partially visible first frame; that is not an unassigned timeline gap.

## Verification

From repository root, run normal workspace checks, then:

```bash
pnpm --filter @framepilot/video preview
```

Open http://localhost:3001 and select FramePilotTimeline. Scrub across 5, 11, 18 and 26 seconds; check scene order and the intentional short diagram fade. Stop Studio before rendering.

```bash
mkdir -p data
pnpm --filter @framepilot/video render:timeline
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames:format=duration -of json data/fp008-timeline.mp4
open data/fp008-timeline.mp4
```

Expected: one H.264 video stream, 1920x1080, 30 fps, 930 frames, 31.000000 seconds. Play the full video and verify scene order and cuts. The fixture is hand-authored; real AI-to-MP4 CLI is FP-009. Audio-first timing is FP-014.

Status: FP-008 verified. 114 tests and workspace checks passed. Real 31-second multi-scene H.264 export confirmed 1920x1080, 30 fps, 930 frames; frame render 46.694 s, encoding 1.768 s, file 934.8 kB. User confirmed clean playback. Preview server built successfully.
