import {
  ExportDetailResponseSchema,
  ExportFileNameSchema,
  type VideoManifest,
} from "../packages/schemas/src/index";
import { frozenFixture, sha256 } from "./media-fixture";

function timecode(ms: number, separator: string) {
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms / 60000) % 60;
  const seconds = Math.floor(ms / 1000) % 60;
  return (
    [hours, minutes, seconds]
      .map((value) => String(value).padStart(2, "0"))
      .join(":") +
    separator +
    String(ms % 1000).padStart(3, "0")
  );
}

export function exportFixture(
  manifest: VideoManifest,
  jobId: string,
  id: string,
  timestamp: string,
) {
  const cues = manifest.scenes.flatMap((entry) =>
    entry.captions.map((cue) => ({
      text: cue.text,
      start:
        Math.round((entry.startFrame * 1000) / manifest.format.fps) +
        cue.startMs,
      end:
        Math.round((entry.startFrame * 1000) / manifest.format.fps) + cue.endMs,
    })),
  );
  const sidecars = {
    "captions.srt": Buffer.from(
      cues
        .map(
          (cue, i) =>
            i +
            1 +
            "\n" +
            timecode(cue.start, ",") +
            " --> " +
            timecode(cue.end, ",") +
            "\n" +
            cue.text +
            "\n",
        )
        .join("\n"),
    ),
    "captions.vtt": Buffer.from(
      "WEBVTT\n\n" +
        cues
          .map(
            (cue) =>
              timecode(cue.start, ".") +
              " --> " +
              timecode(cue.end, ".") +
              "\n" +
              cue.text +
              "\n",
          )
          .join("\n"),
    ),
  };
  // Only sidecars are materialized. Other fingerprints are explicitly simulated
  // metadata, not evidence of real rendered files. MP4 requests return 503.
  const files = Object.fromEntries(
    ExportFileNameSchema.options.map((name) => {
      const bytes =
        name === "captions.srt" || name === "captions.vtt"
          ? sidecars[name]
          : Buffer.from("Unmaterialized browser fixture: " + id + "/" + name);
      return [name, { sizeBytes: bytes.length, sha256: sha256(bytes) }];
    }),
  );
  const manifestSha256 = frozenFixture(manifest, timestamp).sha256;
  const durationSec = manifest.durationInFrames / manifest.format.fps;
  const detail = ExportDetailResponseSchema.parse({
    id,
    jobId,
    manifest,
    manifestSha256,
    createdAt: timestamp,
    artifacts: {
      schemaVersion: 1,
      manifestSha256,
      files,
      video: {
        codec: "h264",
        width: manifest.format.width,
        height: manifest.format.height,
        fps: manifest.format.fps,
        frames: manifest.durationInFrames,
        durationSec,
        audioCodec: "aac",
        audioSampleRate: 48000,
        audioChannels: 2,
        audioDurationSec: durationSec,
        containerDurationSec: durationSec,
      },
      renderElapsedMs: 0,
      decodedPeakDbfs: -20,
      modelRelease: "not-loaded",
    },
  });
  return { detail, sidecars };
}
