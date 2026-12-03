import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { AssetSchema, type Asset } from "@framepilot/schemas";
import {
  buildComfyWorkflow,
  COMFY_WORKFLOW_VERSION,
  validateComfyOptions,
  validateComfyRequest,
  type ComfyWorkflowOptions,
} from "./comfy-workflow.ts";
import { ComfyTransport } from "./comfy-transport.ts";
import { decodeIllustrationPng, IllustrationError } from "./png-validation.ts";
import type {
  AssetStore,
  ImageDescription,
  ImageProvider,
  ImageRequest,
  ProducedMedia,
} from "./types.ts";

export const COMFY_IMAGE_PROVIDER_ID = "comfyui";

export interface ComfyImageOptions extends ComfyWorkflowOptions {
  ffmpegPath: string;
  decodeTimeoutMs?: number;
  // Operator declarations, not independently established by the HTTP API.
  checkpointSha256: string;
  license: string;
}

export interface IllustrationGenerationEvidence {
  schemaVersion: 1;
  provider: typeof COMFY_IMAGE_PROVIDER_ID;
  workflowVersion: typeof COMFY_WORKFLOW_VERSION;
  workflowSha256: string;
  promptSha256: string;
  checkpoint: string;
  declaredCheckpointSha256: string;
  declaredLicense: string;
  seed: number;
  width: number;
  height: number;
  sourceImageSha256: string;
  imageSha256: string;
  elapsedMs: number;
}

export interface StoredIllustration {
  asset: Extract<Asset, { kind: "image" }>;
  evidence: IllustrationGenerationEvidence;
}

const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new IllustrationError(
      "ABORTED",
      "Illustration generation cancelled.",
    );
}

function integrityError(): never {
  throw new IllustrationError("IO", "Stored illustration failed verification.");
}

/** Explicit native provider; construction does not contact the service. */
export class ComfyImageProvider implements ImageProvider {
  readonly id = COMFY_IMAGE_PROVIDER_ID;
  private readonly options: ComfyImageOptions;
  private readonly transport: ComfyTransport;
  private active = false;

  constructor(options: ComfyImageOptions, fetcher: typeof fetch = fetch) {
    const workflow = validateComfyOptions(options);
    const decodeTimeoutMs = options.decodeTimeoutMs ?? 30000;
    if (
      typeof options.ffmpegPath !== "string" ||
      !options.ffmpegPath.trim() ||
      !Number.isInteger(decodeTimeoutMs) ||
      decodeTimeoutMs < 1000 ||
      decodeTimeoutMs > 120000 ||
      typeof options.checkpointSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(options.checkpointSha256) ||
      typeof options.license !== "string" ||
      !options.license.trim() ||
      options.license.length > 200
    )
      throw new IllustrationError(
        "INVALID_INPUT",
        "Explicit decoder, checkpoint digest and declared license required.",
      );
    this.options = {
      ...workflow,
      ffmpegPath: options.ffmpegPath,
      decodeTimeoutMs,
      checkpointSha256: options.checkpointSha256,
      license: options.license.trim(),
    };
    this.transport = new ComfyTransport(workflow, fetcher);
  }

  async generateRecorded(request: ImageRequest): Promise<{
    media: ProducedMedia<ImageDescription>;
    evidence: IllustrationGenerationEvidence;
  }> {
    const signal = request.signal;
    checkAbort(signal);
    const input = validateComfyRequest(request);
    if (this.active)
      throw new IllustrationError(
        "INVALID_INPUT",
        "An illustration request is already active on this provider.",
      );
    this.active = true;
    const started = performance.now();
    try {
      const graph = buildComfyWorkflow(this.options, input);
      const raw = await this.transport.retrieve({ ...input, signal });
      checkAbort(signal);
      const bytes = await decodeIllustrationPng(
        raw,
        input.width,
        input.height,
        {
          ffmpegPath: this.options.ffmpegPath,
          timeoutMs: this.options.decodeTimeoutMs,
          signal,
        },
      );
      checkAbort(signal);
      const description: ImageDescription = {
        kind: "image",
        mimeType: "image/png",
        width: input.width,
        height: input.height,
        provenance: {
          source: "generated",
          provider: this.id,
          license: this.options.license,
        },
      };
      return {
        media: { bytes, description },
        evidence: {
          schemaVersion: 1,
          provider: this.id,
          workflowVersion: COMFY_WORKFLOW_VERSION,
          workflowSha256: hash(JSON.stringify(graph)),
          promptSha256: hash(input.prompt),
          checkpoint: this.options.checkpoint,
          declaredCheckpointSha256: this.options.checkpointSha256,
          declaredLicense: this.options.license,
          seed: input.seed,
          width: input.width,
          height: input.height,
          sourceImageSha256: hash(raw),
          imageSha256: hash(bytes),
          elapsedMs: Math.round(performance.now() - started),
        },
      };
    } finally {
      this.active = false;
    }
  }

  async generate(
    request: ImageRequest,
  ): Promise<ProducedMedia<ImageDescription>> {
    return (await this.generateRecorded(request)).media;
  }

  // Publication is explicit. No project, job, manifest or database is modified.
  // The caller must persist the returned evidence in its private record.
  async generateAndStore(
    store: AssetStore,
    request: ImageRequest,
  ): Promise<StoredIllustration> {
    const signal = request.signal;
    const { media, evidence } = await this.generateRecorded(request);
    checkAbort(signal);
    const asset = AssetSchema.parse(
      await store.put(media.bytes, media.description),
    );
    if (
      asset.kind !== "image" ||
      asset.mimeType !== media.description.mimeType ||
      asset.width !== evidence.width ||
      asset.height !== evidence.height ||
      asset.sha256 !== evidence.imageSha256 ||
      asset.sizeBytes !== media.bytes.byteLength ||
      !isDeepStrictEqual(asset.provenance, media.description.provenance)
    )
      return integrityError();
    const loaded = await store.read(asset.id);
    if (
      !isDeepStrictEqual(loaded.asset, asset) ||
      hash(loaded.bytes) !== evidence.imageSha256 ||
      !Buffer.from(loaded.bytes).equals(Buffer.from(media.bytes))
    )
      return integrityError();
    if (signal?.aborted)
      throw new IllustrationError(
        "ABORTED",
        "Illustration cancelled; unreferenced asset retained.",
      );
    return { asset, evidence };
  }
}
