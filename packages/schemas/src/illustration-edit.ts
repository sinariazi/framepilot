import { z } from "zod";
import { AssetSchema, type Asset } from "./media.ts";
import { IdSchema } from "./primitives.ts";
import {
  IllustrationMotionSchema,
  VideoManifestSchema,
  type VideoManifest,
} from "./manifest.ts";

export const MAX_STAGED_ILLUSTRATION_BYTES = 64 * 1024 * 1024;

export const IllustrationEditCapabilitySchema = z.strictObject({
  enabled: z.boolean(),
});

const target = { expectedManifestId: IdSchema, sceneId: IdSchema };
export const IllustrationEditRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({
    ...target,
    action: z.literal("attach"),
    assetId: IdSchema,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    motion: IllustrationMotionSchema.optional(),
  }),
  z.strictObject({ ...target, action: z.literal("remove") }),
]);
export type IllustrationEditRequest = z.infer<
  typeof IllustrationEditRequestSchema
>;

// Only the selected visual binding and the required asset references change.
// Asset bytes and their durable receipts are checked by the calling service.
export function replaceSceneIllustration(
  source: VideoManifest,
  input: IllustrationEditRequest,
  newId: string,
  verifiedAsset?: Asset,
): VideoManifest {
  const manifest = VideoManifestSchema.parse(source);
  const request = IllustrationEditRequestSchema.parse(input);
  if (manifest.id !== request.expectedManifestId || newId === manifest.id)
    throw Error("Illustration snapshot conflict.");
  const used = new Set<string>();
  for (const entry of manifest.scenes) {
    if (
      !entry.audioAssetId ||
      !entry.captions.length ||
      (!entry.illustration && entry.assetIds.length)
    )
      throw Error("Prepared narrated scenes required.");
    used.add(entry.audioAssetId);
    if (entry.illustration) used.add(entry.illustration.assetId);
  }
  if (manifest.assets.some((asset) => !used.has(asset.id)))
    throw Error("Unexpected unused asset.");
  const selected = manifest.scenes.find(
    (entry) => entry.scene.id === request.sceneId,
  );
  if (!selected || selected.scene.type !== "typography")
    throw Error("An existing typography fallback scene is required.");
  const previous = selected.illustration?.assetId;
  let asset: Asset | undefined;
  if (request.action === "attach") {
    asset = AssetSchema.parse(verifiedAsset);
    if (asset.id !== request.assetId || asset.sha256 !== request.sha256)
      throw Error("Illustration identity mismatch.");
    if (
      previous === asset.id &&
      (request.motion === undefined ||
        request.motion === (selected.illustration?.motion ?? "static"))
    )
      throw Error("Illustration already attached.");
    const existing = manifest.assets.find((entry) => entry.id === asset?.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(asset))
      throw Error("Illustration metadata conflict.");
  } else if (!previous || verifiedAsset !== undefined) {
    throw Error("An attached illustration is required for removal.");
  }
  const scenes = manifest.scenes.map((entry) => {
    if (entry.scene.id !== request.sceneId) return entry;
    const updated = { ...entry, assetIds: asset ? [asset.id] : [] };
    if (asset && request.action === "attach") {
      updated.illustration = {
        assetId: asset.id,
        fit: "contain",
        ...(request.motion && request.motion !== "static"
          ? { motion: request.motion }
          : {}),
      };
    } else delete updated.illustration;
    return updated;
  });
  const assets = manifest.assets.filter(
    (entry) =>
      entry.id !== previous ||
      scenes.some((scene) => scene.assetIds.includes(entry.id)),
  );
  if (asset && !assets.some((entry) => entry.id === asset?.id))
    assets.push(asset);
  if (
    assets.reduce(
      (sum, entry) => sum + (entry.kind === "image" ? entry.sizeBytes : 0),
      0,
    ) > MAX_STAGED_ILLUSTRATION_BYTES
  )
    throw Error("Illustration staging size exceeds 64 MiB.");
  return VideoManifestSchema.parse({
    ...manifest,
    id: newId,
    assets,
    scenes,
  });
}
