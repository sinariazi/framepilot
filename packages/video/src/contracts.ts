import {
  VideoManifestSchema,
  type VideoManifest,
  type Scene,
  type Theme,
  type VideoFormat,
} from "@framepilot/schemas";

export const COMPOSITION_ID = "FramePilot";
export const COMPONENT_VERSION = "0.1.0";
export type MasterProps = { manifest: VideoManifest };

export type SceneViewProps<T extends Scene = Scene> = {
  scene: T;
  theme: Theme;
  format: VideoFormat;
  durationInFrames: number;
  seed: number;
};

// Explicit capability gate: do not silently omit media or unimplemented scene types.
export function validateRenderManifest(value: unknown): VideoManifest {
  const result = VideoManifestSchema.safeParse(value);
  if (!result.success)
    throw new Error(
      "Invalid render manifest: " +
        result.error.issues
          .map((issue) => issue.path.join(".") + " (" + issue.code + ")")
          .slice(0, 5)
          .join("; "),
    );
  const manifest = result.data;
  if (manifest.componentVersion !== COMPONENT_VERSION)
    throw new Error(
      "Unsupported component version. Expected " + COMPONENT_VERSION + ".",
    );
  if (
    manifest.assets.length ||
    manifest.scenes.some(
      (entry) =>
        entry.audioAssetId !== undefined ||
        entry.assetIds.length ||
        entry.captions.length,
    )
  )
    throw new Error(
      "This renderer currently supports silent, asset-free scenes only.",
    );
  if (manifest.scenes.some((entry) => entry.scene.type !== "typography"))
    throw new Error(
      "Only typography scenes are implemented in FP-006. Other scene types require FP-007.",
    );
  return manifest;
}

export function compositionMetadata(value: unknown) {
  const manifest = validateRenderManifest(value);
  return {
    width: manifest.format.width,
    height: manifest.format.height,
    fps: manifest.format.fps,
    durationInFrames: manifest.durationInFrames,
    props: { manifest },
  };
}
