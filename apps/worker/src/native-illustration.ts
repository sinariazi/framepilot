import { isDeepStrictEqual } from "node:util";
import {
  verifyStoredIllustration,
  type ComfyImageProvider,
  type ImageRequest,
  type LocalAssetStore,
} from "@framepilot/media";
import {
  IdSchema,
  type Asset,
  type StoredIllustrationReceipt,
} from "@framepilot/schemas";
import type { AssetRepository } from "@framepilot/storage";

type RegistrationResult = {
  asset: Asset;
  receipt: StoredIllustrationReceipt;
};

// This service is an internal primitive for the future native runner.
// Construction has no network, filesystem or database effects. It is not
// registered as a Worker queue handler and is not exposed through HTTP.
export class NativeIllustrationService {
  private generating = false;

  constructor(
    private readonly store: LocalAssetStore,
    private readonly repository: Pick<AssetRepository, "registerIllustration">,
    private readonly provider: Pick<ComfyImageProvider, "generateAndStore">,
    private readonly ffmpegPath: string,
  ) {}

  async register(
    assetId: string,
    expectedSha256: string,
    signal?: AbortSignal,
  ): Promise<RegistrationResult> {
    IdSchema.parse(assetId);
    if (!/^[a-f0-9]{64}$/.test(expectedSha256))
      throw new Error("Expected illustration digest required.");
    signal?.throwIfAborted();
    const receipt = await this.store.readIllustration(assetId);
    if (receipt.asset.sha256 !== expectedSha256)
      throw new Error("Illustration registration digest mismatch.");
    await verifyStoredIllustration(
      this.store,
      receipt.asset,
      this.ffmpegPath,
      signal,
    );
    signal?.throwIfAborted();
    const asset = await this.repository.registerIllustration(receipt);
    if (!isDeepStrictEqual(asset, receipt.asset))
      throw new Error("Illustration registration readback mismatch.");
    return { asset, receipt };
  }

  // Persist the receipt before registration. A failed database write can
  // be recovered by registering the same ID/digest, without new inference.
  async generateReceipt(
    request: ImageRequest,
  ): Promise<StoredIllustrationReceipt> {
    request.signal?.throwIfAborted();
    if (this.generating)
      throw new Error("Native illustration generation already active.");
    this.generating = true;
    try {
      const result = await this.provider.generateAndStore(this.store, request);
      return await this.store.recordIllustration(result);
    } finally {
      this.generating = false;
    }
  }
}
