# Narrated rendering (FP-015)

Use the verified audio manifest from FP-014. Render approval is tied to an exact manifest SHA-256 (not a moving latest pointer). The CLI validates the file hash and manifest, verifies all audio assets by content hash and measured PCM, and copies only those WAVs into a temporary public directory. Remotion uses scene-local Html5Audio with staticFile, scene sequences, and optional caption overlays. No additional package is needed. See https://www.remotion.dev/docs/html5-audio and https://www.remotion.dev/docs/options/public-dir. Silent commands retain their existing capability gate.

```bash
pnpm --filter @framepilot/cli render:audio habits-demo 6a02d54961b14381176f6f9c3958beaf28f9de18f792754a49cf164848d48292 --burned-in --approve
```

Use --sidecar instead for full-size visuals without overlay. Both modes export global SRT and WebVTT. Burned-in mode reserves the bottom 16% for readable caption text and scales the visual scene to 84%; it rejects text over 120 characters per cue (split or edit long cues before compiling). This is a simple initial layout, not typography-quality assurance. Sidecar timing offsets use nearest integer milliseconds; burned-in timing uses exclusive frame boundaries. The reviewed snapshot retains original speech levels to avoid changing audio binding. Peak normalization is available separately, not automatically applied here.

Each successful export is a directory under data/cli/<run-id>/narrated-exports/<manifest-sha256>-<mode> containing video.mp4, captions.srt/vtt, manifest, render props, approval and verification reports. Existing exports are never intentionally overwritten. FFprobe checks H.264 frame count, dimensions, FPS and duration, one AAC stream, start times and audio/container duration within 120 ms (codec padding); FFmpeg decodes AAC and rejects effectively silent output. These are structural checks, not proof of intelligibility or alignment. Inspect actual playback. Render timeout 15 minutes; subprocess and temporary directory handling is for trusted single-user local operation. Forced termination may leave a lock or pending directory; inspect before cleanup. The rendered snapshot may intentionally represent an older reviewed revision: recompile if current edits should be used. Render approval does not claim the current project files match an older snapshot.

## Milestone acceptance

First render the 26.533-second habits-demo smoke video (796 frames at 30 fps). Then generate, review, narrate, caption, compile and render a 60–90 second educational video using real local AI. Review both visual and auditory playback, ensure no cut narration and check readable captions. A short smoke alone does not satisfy FP-015/M2. Review Remotion licensing before commercial deployment.

Status: pending local verification.
