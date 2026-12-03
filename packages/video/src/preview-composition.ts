import { VideoManifestSchema } from "@framepilot/schemas";
import { compositionMetadata } from "./contracts.ts";
import { narratedIllustratedMetadata } from "./narrated-illustration-contracts.ts";

export type PreviewCompositionKind = "standard" | "illustrated";

// A valid explicit binding selects the illustrated path. Invalid illustrated
// input must never fall back to the standard player.
export function previewCompositionKind(input: unknown): PreviewCompositionKind {
  const manifest = VideoManifestSchema.parse(input);
  if (manifest.scenes.some((entry) => entry.illustration !== undefined)) {
    narratedIllustratedMetadata(manifest, "burned-in");
    return "illustrated";
  }
  compositionMetadata(manifest, "burned-in");
  return "standard";
}
