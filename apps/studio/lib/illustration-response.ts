import { isDeepStrictEqual } from "node:util";
import type { Asset } from "@framepilot/schemas";
import type { LocalAssetStore } from "@framepilot/media";
import { assetResponse, MediaIntegrityError } from "./media-response.ts";

export async function illustrationResponse(
  request: Request,
  store: LocalAssetStore,
  asset: Asset,
  expectedSha256: string,
) {
  if (
    asset.kind !== "image" ||
    asset.mimeType !== "image/png" ||
    asset.sha256 !== expectedSha256 ||
    asset.provenance.source !== "generated" ||
    asset.provenance.provider !== "comfyui"
  )
    throw new MediaIntegrityError();
  const receipt = await store.readIllustration(asset.id);
  const loaded = await store.read(asset.id);
  if (
    !isDeepStrictEqual(receipt.asset, asset) ||
    !isDeepStrictEqual(loaded.asset, asset)
  )
    throw new MediaIntegrityError();
  return assetResponse(request, loaded.bytes, asset.mimeType, asset.sha256);
}
