import { VideoManifestSchema } from "@framepilot/schemas";
import {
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
