import {
  type Asset,
  type Caption,
  type VideoManifest,
  VideoManifestSchema,
  withoutChoreography,
} from "@framepilot/schemas";
import { WorkflowError } from "@framepilot/storage";

export function replaceRegeneratedScene(
  source: VideoManifest,
  sceneId: string,
  audio: Extract<Asset, { kind: "audio" }>,
  captions: Caption[],
  id: string,
  mode: "captions" | "narration",
): VideoManifest {
  const selected = source.scenes.find((entry) => entry.scene.id === sceneId);
  if (
    !selected ||
    !selected.audioAssetId ||
    !selected.audioDurationMs ||
    id === source.id
  )
    throw new WorkflowError("Invalid regeneration source.");
  const fps = source.format.fps;
  const oldAudioFrames = Math.ceil((selected.audioDurationMs * fps) / 1000);
  const tail = selected.durationInFrames - oldAudioFrames;
  const duration =
    mode === "captions"
      ? selected.durationInFrames
      : Math.ceil((audio.durationMs * fps) / 1000) + tail;
  let startFrame = 0;
  const scenes = source.scenes.map((entry) => {
    const next =
      entry.scene.id === sceneId
        ? {
            ...withoutChoreography(entry),
            audioAssetId: audio.id,
            audioDurationMs: audio.durationMs,
            captions,
            durationInFrames: duration,
          }
        : { ...entry };
    next.startFrame = startFrame;
    startFrame += next.durationInFrames;
    return next;
  });
  const used = new Set(
    scenes.flatMap((entry) => [
      ...entry.assetIds,
      ...(entry.audioAssetId ? [entry.audioAssetId] : []),
    ]),
  );
  const assets =
    mode === "captions"
      ? source.assets
      : [
          ...source.assets.filter(
            (asset) => used.has(asset.id) && asset.id !== audio.id,
          ),
          audio,
        ];
  return VideoManifestSchema.parse({
    ...source,
    id,
    scenes,
    assets,
    durationInFrames: startFrame,
  });
}
