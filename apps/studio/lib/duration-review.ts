import type { VideoManifest } from "@framepilot/schemas";

// Compare the actual frame-rounded timeline, not an estimate or audio alone.
export function durationReview(
  targetSec: number,
  manifest: Pick<VideoManifest, "format" | "durationInFrames" | "scenes">,
) {
  const timelineSec = manifest.durationInFrames / manifest.format.fps;
  const narrationSec =
    manifest.scenes.reduce(
      (sum, scene) => sum + (scene.audioDurationMs ?? 0),
      0,
    ) / 1000;
  const toleranceSec = Math.max(2, targetSec * 0.1);
  const deltaSec = timelineSec - targetSec;
  const status =
    deltaSec > toleranceSec
      ? "over"
      : deltaSec < -toleranceSec
        ? "under"
        : "within";
  return {
    targetSec,
    timelineSec,
    narrationSec,
    toleranceSec,
    deltaSec,
    status,
  };
}
