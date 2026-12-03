import { isDeepStrictEqual } from "node:util";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import {
  IdSchema,
  MAX_STAGED_ILLUSTRATION_BYTES,
  VideoManifestSchema,
  type Asset,
  type VideoManifest,
} from "@framepilot/schemas";
import { LocalAssetStore } from "./store.ts";
import { decodeIllustrationPng } from "./png-validation.ts";

// Create an explicit successor of an asset-free silent manifest. This is
// independent of production revision approval and publication.
export async function attachVerifiedIllustration(
  store: LocalAssetStore,
  input: unknown,
  options: { manifestId: string; sceneId: string; assetId: string },
): Promise<VideoManifest> {
  const original = VideoManifestSchema.parse(input);
  const manifestId = IdSchema.parse(options.manifestId);
  const sceneId = IdSchema.parse(options.sceneId);
  const assetId = IdSchema.parse(options.assetId);
  if (
    manifestId === original.id ||
    original.assets.length ||
    original.scenes.some(
      (entry) =>
        entry.audioAssetId !== undefined ||
        entry.assetIds.length ||
        entry.captions.length ||
        entry.illustration !== undefined,
    )
  )
    throw new Error(
      "An asset-free silent source and new manifest ID required.",
    );
  const scene = original.scenes.find((entry) => entry.scene.id === sceneId);
  if (!scene || scene.scene.type !== "typography")
    throw new Error("An existing typography fallback scene is required.");
  const receipt = await store.readIllustration(assetId);
  return VideoManifestSchema.parse({
    ...original,
    id: manifestId,
    assets: [receipt.asset],
    scenes: original.scenes.map((entry) =>
      entry.scene.id === sceneId
        ? {
            ...entry,
            assetIds: [assetId],
            illustration: { assetId, fit: "contain" },
          }
        : entry,
    ),
  });
}

export { MAX_STAGED_ILLUSTRATION_BYTES };

// Shared publication and render-staging verifier. The expected asset is
// registered metadata, not client-supplied media or decoder configuration.
export async function verifyStoredIllustration(
  store: LocalAssetStore,
  asset: Asset,
  ffmpegPath: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  if (
    asset.kind !== "image" ||
    asset.mimeType !== "image/png" ||
    asset.provenance.source !== "generated" ||
    asset.provenance.provider !== "comfyui"
  )
    throw new Error("Unexpected illustration asset.");
  signal?.throwIfAborted();
  const receipt = await store.readIllustration(asset.id);
  const loaded = await store.read(asset.id);
  if (
    !isDeepStrictEqual(receipt.asset, asset) ||
    !isDeepStrictEqual(loaded.asset, asset)
  )
    throw new Error("Frozen illustration metadata mismatch.");
  const decoded = await decodeIllustrationPng(
    loaded.bytes,
    asset.width,
    asset.height,
    { ffmpegPath, signal },
  );
  if (!decoded.equals(Buffer.from(loaded.bytes)))
    throw new Error("Stored illustration requires unexpected sanitization.");
  return decoded;
}

// The caller owns a fresh private staging root inside an isolated render attempt.
export async function stageVerifiedIllustrations(
  store: LocalAssetStore,
  input: unknown,
  publicDirectory: string,
  ffmpegPath: string,
): Promise<void> {
  const manifest = VideoManifestSchema.parse(input);
  if (!isAbsolute(publicDirectory))
    throw new Error("An absolute fresh staging directory is required.");
  const ids = new Set(
    manifest.scenes.flatMap((entry) =>
      entry.illustration ? [entry.illustration.assetId] : [],
    ),
  );
  if (!ids.size || ids.size !== manifest.assets.length)
    throw new Error("Only explicitly bound illustration assets are supported.");
  if (
    manifest.assets.reduce((sum, asset) => sum + asset.sizeBytes, 0) >
    MAX_STAGED_ILLUSTRATION_BYTES
  )
    throw new Error("Illustration staging size exceeds 64 MiB.");
  const verified = [];
  for (const asset of manifest.assets) {
    if (!ids.has(asset.id) || asset.kind !== "image")
      throw new Error("Unexpected staging asset.");
    const decoded = await verifyStoredIllustration(store, asset, ffmpegPath);
    verified.push({ id: asset.id, bytes: decoded });
  }
  // No existing directory is reused, and no existing file is replaced.
  await mkdir(publicDirectory, { mode: 0o700 });
  const root = await realpath(publicDirectory);
  const directory = join(root, "illustrations");
  await mkdir(directory, { mode: 0o700 });
  for (const { id, bytes } of verified) {
    const path = join(directory, id + ".png");
    await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    if (!(await readFile(path)).equals(bytes))
      throw new Error("Staged illustration readback mismatch.");
  }
}
