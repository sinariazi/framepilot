# Audio-first timeline (FP-014)

The pure timeline compiler accepts verified scene audio metadata and captions, not filesystem paths. The Node CLI validates current storyboard/brief/theme, loads each speech record, checks the narration hash and exact caption/audio identity, reopens the asset repository, and independently measures the non-silent 24 kHz mono PCM WAV samples. Missing or stale speech/captions, wrong media metadata or invalid timings fail before publishing a manifest. Original scene descriptions and estimates are preserved; measured durations determine frame ranges. Audio starts on the first frame of each scene. Fades are scene-local visual fade-ins; no audio crossfades or overlaps.

## Rounding policy

Use integer millisecond timing. For each scene, the ideal cumulative boundary is ceil(sum(audioMs + requestedPauseMs) * fps / 1000). Its end is at least its start plus max(ceil(audioMs * fps / 1000), floor((audioMs + requestedPauseMs) * fps / 1000)). This guarantees narration fits and a pause target cannot be shortened by a full frame. With sufficient pause slack, rounding does not accumulate (120-scene tests at 24/30/60 fps); without slack, each clip must individually fit, so up to just under one frame per scene of extra padding is unavoidable. Pauses are targets, not exact sample-level durations. No narration speed changes. Maximum 120 seconds per scene and 1800 seconds per video. Captions remain scene-relative milliseconds in the manifest; frame ranges use ceil(startMs * fps / 1000) and exclusive ceil(endMs * fps / 1000), so adjacent cues cannot overlap. Sub-frame cues with no visible frame are rejected rather than silently omitted.

## Ordinary authored closing hold (one-second-v1)

New ordinary authored native Media preparations request an explicit closing
hold after the measured last scene. The timeline compiler extends the last
resolved range by one second (one `fps` worth of frames), bounded by the
existing hard scene/video duration limits. Prior ranges, start frames, audio
assets and measured caption cues are unchanged. The final visual continues
without inventing a caption or extending a WAV file. No change to a frozen
manifest, imported voice profile, historical CLI/brand/automatic defaults or
existing export. At a hard duration limit the hold is shortened or omitted,
not the speech. Source tests cover one and multiple scenes at 24/30/60 fps,
unchanged inputs/cues/assets, and both duration limits. Real playback still
needs its own review.

## Real verification

Complete missing narration/captions for habit3, preserving corrected habit2 captions:

```bash
pnpm --filter @framepilot/media speech:scene habits-demo habit3 af_sarah 1
pnpm --filter @framepilot/media captions:scene generate habits-demo habit3
pnpm --filter @framepilot/cli timeline:audio habits-demo 250
```

Review habit3 cues against its narration; edit caption JSON and export if needed. Re-run compilation after edits. The CLI accepts a uniform inter-scene pause target (0–10000 ms, default 250), zero requested final pause, and uses the original verified speech assets to preserve exact caption bindings. The pure compiler supports per-scene pause targets. Output is a content-addressed snapshot at data/cli/<run-id>/audio-manifests/<sha256>.json; a deterministic repeat produces the same path. It is not a render approval. The command prints actual frame offsets, duration, trailing padding and absolute caption frame ranges. The first two scenes should start at frames 0 and 279 at 30 fps with 250 ms pause; scene 3 should start at 556. Exact final duration depends on habit3. Re-run with 0 ms pause to test no clipping and a distinct snapshot. Keep snapshots and local assets out of Git. Do not modify files concurrently during compilation; a snapshot is not a transaction over the project directory. No rendering or audible synchronization claim yet: FP-015 must consume the compiled manifest and verify final playback.

Status: FP-014 verified. 189 tests and workspace checks passed. Actual 3-scene timeline 796 frames at 30 fps with pauses, 782 without; identical inputs produced identical SHA-256. Corrected habit3 transcription, new snapshot hash 6a02d54961b14381176f6f9c3958beaf28f9de18f792754a49cf164848d48292 retained 796 frames. Deliberate stale audio hash rejected. Final playback remains FP-015.
