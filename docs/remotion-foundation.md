# Remotion foundation (FP-006)

The video package registers one master composition, FramePilot, via src/entry.ts. Both Remotion Studio and CLI export use the same component and calculateMetadata boundary. Manifest validation derives width, height, fps and exact frame duration from the input. Sequences use zero-based half-open frame ranges. Fade transitions occur within scenes; no overlapping scenes.

The FP-006 baseline implemented silent, asset-free typography (fade-up, scale-in and typewriter). FP-007 extends it to all five scene types through the trusted registry. The renderer still rejects asset/caption inputs and unsupported component versions. See [animation registry](animation-registry.md). FP-008 compiles the timeline, and future tasks handle narration, captions and asset resolution. The example manifests are hand-authored fixtures, not AI-generated video output.

Theme fonts use local system fallback families; no remote fonts/assets or arbitrary generated JSX. Pure frame functions drive animation. Layout uses an 8% margin of the shorter canvas dimension, conservative text sizing and bounded wrapping/clipping; long text and multilingual layout still need FP-028 testing. Determinism is scoped to the same pinned browser/font/runtime environment, not bit-identical output across platforms.

## Verification on the target Mac

Use the root workspace commands for format, lint, typecheck, tests and build. The package build is TypeScript validation; it is not a substitute for a real browser bundle/render. Remotion and CLI are pinned together to 4.0.547. The first render may download a compatible browser and platform binaries; do not commit these caches. Use Remotion Studio only on a trusted local network; do not expose the development server to the internet or supply secrets to the video package. Review [Remotion licensing](https://www.remotion.dev/license) before commercial use (FP-034).

From the repository root:

```bash
pnpm --filter @framepilot/video preview
```

Open http://localhost:3001, select FramePilot and play/scrub the three-second fixture. Stop the preview with Ctrl+C before rendering to conserve memory. Then:

```bash
mkdir -p data
pnpm --filter @framepilot/video render:fixture
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames:format=duration -of json data/fp006-fixture.mp4
open data/fp006-fixture.mp4
```

Expected: H.264 MP4, 1920x1080, 30 fps, 90 frames, 3 seconds, no audio. Verify visual playback, not just metadata.

Optional alternate input props exercise (recommended for acceptance of dynamic metadata):

```bash
pnpm --filter @framepilot/video render:portrait
ffprobe -v error -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames:format=duration -of json data/fp006-portrait.mp4
open data/fp006-portrait.mp4
```

Expected: 1080x1920, 24 fps, 48 frames, 2 seconds. Both CLI commands use one render tab and disable parallel encoding to reduce memory use. These are intentionally conservative initial values for a 16 GiB Mac, not measured optimal settings. No global resource scheduler exists yet.

Status: FP-006 verified. 80 tests and workspace checks passed; actual landscape export played and ffprobe confirmed 1920x1080, 30 fps, 90 frames, 3 seconds. Frame render 4.648 s, encoding 0.861 s, file 127.2 kB. Portrait export succeeded; subsequent FP-007 checks confirmed 1080x1920, 24 fps, 48 frames, 2 seconds, H.264, and the file was opened. Studio defaultProps save warning persists because fixtures are imported; the preview opened and export worked.
