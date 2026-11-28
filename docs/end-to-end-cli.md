# First end-to-end CLI (FP-009)

The local CLI coordinates the existing AI provider, schemas, timeline compiler and Remotion CLI. The user explicitly reviews/edits the storyboard between generation and rendering. The original draft and script remain unchanged; the edited storyboard is the source of truth for silent rendering. Schema validation is not factual verification or editorial approval.

From repository root:

```bash
pnpm framepilot --help
pnpm framepilot generate habits-demo
```

The default creative brief is examples/creative-brief.json (30 seconds, landscape) and theme examples/theme.json. For custom inputs use:

```bash
pnpm framepilot generate my-topic path/to/brief.json path/to/theme.json
```

The run ID is a validated single directory name. Generation refuses an existing run. The CLI deliberately stores this initial proof-of-concept under repository-local ignored data/cli regardless of FRAMEPILOT_DATA_DIR; configurable storage and persistent project IDs are later tasks. No database connection is used by this workflow. It loads the existing runtime configuration for Ollama and render concurrency. Files include brief.json, theme.json, original draft.json with metrics, original script.json, editable storyboard.json and events.jsonl. Failed generation leaves its run for diagnosis; choose a new ID to retry.

Review storyboard.json in your editor, including every scene, narration, chart values and label, duration, and visual/narrative alignment. Edit only this file (and theme.json if intentionally changing colors/font). Review the complete script and storyboard; the renderer uses the edited storyboard narration only as retained text, never as audio. Then:

```bash
pnpm framepilot validate habits-demo
pnpm framepilot render habits-demo --approve
```

Render revalidates the current files and records explicit approval of a normalized storyboard/theme and exact serialized render props snapshot (SHA-256). It saves manifest.json, render-props.json, approval.json and timing/error events. It uses the same FramePilot master composition, pinned Remotion CLI, H.264, yuv420p, muted, configured concurrency (default 1), no parallel encoding. FFprobe verifies codec, dimensions, FPS, frame count, duration and absence of extra streams. Only after successful verification is the temporary MP4 renamed to video.mp4. A failed render does not publish a partial video; a successful existing video is not overwritten. Failed render retries can reuse the run after fixing the problem. If an abrupt process kill leaves .render-lock, confirm no render is active before removing that directory. This local CLI is not a hardened concurrent job runner; stronger cancellation, recovery, isolated asset paths and persistence are deferred.

```bash
open data/cli/habits-demo/video.mp4
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames:format=duration -of json data/cli/habits-demo/video.mp4
ollama ps
```

Default expected output: 1920x1080, 30 FPS, 900 frames, 30 seconds, H.264 and silent (if reviewed durations are unchanged). Watch the full video and verify visual coherence and order. Generated private files and logs must remain ignored. The example brief is the reproducible input, not a guarantee of identical model output. Current limitations: narration estimate can exceed target, chart data may need correction, object actions limited; FP-047/048 track quality. Real audio, captions and editor integration are later tasks.

Status: FP-009 verified; M1 technical gate passed. All 124 tests and workspace checks passed. Actual qwen3:4b run habits-demo generated three typography scenes in 30.150 s; script needed two attempts, visual plan one. Narration estimate 35.5 s for 30 s target. Editorial changes preserved narration/duration and changed scene 2 to a horizontal flow diagram (Small action → Daily repetition → Long-term progress), scene 3 to a pointing guide with gesture animation and label Start small. Stay consistent.; scene 1 added subheadline Consistency over intensity. Validation 4 ms. Render 50.107 s, total render/verify 50.179 s. FFprobe confirmed one H.264 video stream, 1920x1080, 30 fps, 900 frames, 30 seconds. File 480.5 kB; opened and commit completed per playback instruction. No separate visual-quality confirmation supplied. Ollama unloaded. Reproduce with the example brief and editorial review, not by expecting identical inference.
