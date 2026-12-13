import { effectiveScene, VideoManifestSchema } from "@framepilot/schemas";
import {
  COMPOSITION_ID,
  validateNarratedManifest,
  type CaptionMode,
} from "./contracts.ts";
import {
  illustratedMetadata,
  validateIllustratedManifest,
} from "./illustration-contracts.ts";

export const NARRATED_ILLUSTRATED_ID = "FramePilotNarratedIllustrated";

// Both projections must pass the existing independent capability gates.
// No audio, caption or image asset can be silently omitted.
export function splitIllustratedNarration(input: unknown, mode: CaptionMode) {
  const manifest = VideoManifestSchema.parse(input);
  const visuals = validateIllustratedManifest({
    ...manifest,
    assets: manifest.assets.filter((asset) => asset.kind !== "audio"),
    scenes: manifest.scenes.map((entry) => ({
      ...entry,
      scene: effectiveScene(entry),
      choreography: undefined,
      illustratedMotion: undefined,
      executionBinding: undefined,
      audioAssetId: undefined,
      audioDurationMs: undefined,
      captions: [],
    })),
  });
  const narration = validateNarratedManifest(
    {
      ...manifest,
      assets: manifest.assets.filter((asset) => asset.kind === "audio"),
      scenes: manifest.scenes.map((entry) => ({
        ...entry,
        assetIds: [],
        illustration: undefined,
      })),
    },
    mode,
  );
  return { manifest, visuals, narration };
}

export function narratedIllustratedMetadata(
  input: unknown,
  captionMode?: CaptionMode,
) {
  if (captionMode === undefined) return illustratedMetadata(input);
  const { manifest, visuals } = splitIllustratedNarration(input, captionMode);
  return {
    ...illustratedMetadata(visuals),
    props: { manifest, captionMode },
  };
}

// Keep legacy exports on the original composition. Only an explicit binding
// selects the illustrated path; invalid bindings never fall back silently.
export function selectNarratedRender(input: unknown, mode: CaptionMode) {
  const manifest = VideoManifestSchema.parse(input);
  if (manifest.scenes.some((entry) => entry.illustration !== undefined)) {
    const { visuals, narration } = splitIllustratedNarration(manifest, mode);
    return {
      manifest,
      compositionId: NARRATED_ILLUSTRATED_ID,
      visuals,
      narration,
    };
  }
  return {
    manifest: validateNarratedManifest(manifest, mode),
    compositionId: COMPOSITION_ID,
    visuals: undefined,
    narration: manifest,
  };
}
