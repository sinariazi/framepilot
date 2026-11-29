import type { VideoManifest } from "@framepilot/schemas";

export function clampPreviewFrame(frame: number, durationInFrames: number) {
  if (
    !Number.isFinite(frame) ||
    !Number.isSafeInteger(durationInFrames) ||
    durationInFrames < 1
  )
    return 0;
  return Math.max(0, Math.min(durationInFrames - 1, Math.round(frame)));
}

export function previewSceneIndex(manifest: VideoManifest, frame: number) {
  const current = clampPreviewFrame(frame, manifest.durationInFrames);
  return manifest.scenes.findIndex(
    (scene) =>
      current >= scene.startFrame &&
      current < scene.startFrame + scene.durationInFrames,
  );
}

export function previewTime(frame: number, fps: number) {
  const milliseconds = Math.floor((Math.max(0, frame) * 1000) / fps);
  const minutes = Math.floor(milliseconds / 60000);
  const seconds = Math.floor(milliseconds / 1000) % 60;
  return (
    String(minutes).padStart(2, "0") +
    ":" +
    String(seconds).padStart(2, "0") +
    "." +
    String(milliseconds % 1000).padStart(3, "0")
  );
}
