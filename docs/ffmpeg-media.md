# FFmpeg media utilities (FP-012)

The Node-only FFmpegMediaProcessor uses existing FFMPEG_PATH and FFPROBE_PATH configuration. It invokes subprocesses with argument arrays, no shell, a 120 s default timeout, AbortSignal cancellation, bounded stdout/stderr and private temporary directories. Supported initial probe formats: WAV, MP3, M4A, OGG and MP4. Inputs are bounded local bytes, not arbitrary paths or URLs; demuxers are selected from MIME allowlist, and protocols are restricted to local files. The probe validates one audio stream for audio inputs or one video plus optional audio for MP4; other streams are rejected. Probing is metadata inspection, not complete video decoding.

Normalization decodes audio to 24 kHz mono signed 16-bit PCM WAV, measures sample count and applies peak normalization toward -3 dBFS with at most +12 dB boost. Silence is preserved. This is peak normalization, not integrated LUFS/loudness matching. A second probe and PCM inspection verify format, sample count, duration and peak before returning bytes. Input and output are bounded to 64 MiB; the initial audio duration limit is also constrained by the PCM byte budget. A decoded/container duration difference over 100 ms fails rather than silently accepting gross truncation; codecs with unusual padding/edit lists may require later support. Concatenation accepts up to 32 normalized WAVs within total byte/duration bounds, preserves input order and verifies exact combined sample count. It does not insert scene pauses or mix music. No published output is returned on process failure or validation mismatch. Abrupt kill may leave temporary files; no persistent process scheduler yet.

## Verification

Use the existing FFmpeg installation and the two real narration assets from FP-011. The smoke command also probes the FP-009 video and a generated 16 kHz PCM fixture, verifies 24 kHz resampling, normalizes each narration, concatenates them, and exercises malformed input and missing executable failures. Original speech records and assets remain unchanged. New normalized and combined assets are stored separately via LocalAssetStore.

```bash
pnpm --filter @framepilot/media media:smoke <first-audio-id> <second-audio-id>
```

Use the printed combined WAV path with ffprobe and afplay. Expected 24 kHz mono PCM, duration equal to the sum of normalized samples, with no clipping above the chosen peak target. The fixture is 250 ms / 6000 output samples; the video is H.264 1920x1080 30 fps 30 s. The smoke command needs data/cli/habits-demo/video.mp4 and valid audio IDs in the configured data directory.

No new external runtime dependencies beyond existing FFmpeg and ffprobe. Unit tests verify metadata parsing, bounds, gain calculation, missing process and pre-cancellation; real decoding and resampling require smoke verification. Caption alignment and audio-first frame allocation remain FP-013 and FP-014.

Status: FP-012 technical acceptance verified. All 167 tests and workspace checks passed. Real fixture resampled to 6000 samples at 24 kHz; video probe matched H.264 1080p 30 fps 30 s. Two normalized scenes 216559 and 216047 samples with peak 23198 each; combined 432606 samples. Independent ffprobe mono pcm_s16le 24000 Hz, 18.025250 s. Malformed media and missing executable rejected. Playback was invoked then interrupted; complete listening review unconfirmed.
