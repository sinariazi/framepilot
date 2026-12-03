import { z } from "zod";
import { AssetSchema } from "./media.ts";
import { IdSchema } from "./primitives.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const dimension = z.number().int().min(256).max(768).multipleOf(64);

export const IllustrationGenerationEvidenceSchema = z.strictObject({
  schemaVersion: z.literal(1),
  provider: z.literal("comfyui"),
  workflowVersion: z.literal("checkpoint-txt2img-v1"),
  workflowSha256: digest,
  promptSha256: digest,
  checkpoint: z
    .string()
    .max(200)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]*\.safetensors$/)
    .refine((value) => !value.includes("..")),
  declaredCheckpointSha256: digest,
  declaredLicense: z.string().min(1).max(200),
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  width: dimension,
  height: dimension,
  sourceImageSha256: digest,
  imageSha256: digest,
  elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export const StoredIllustrationSchema = z
  .strictObject({
    asset: AssetSchema,
    evidence: IllustrationGenerationEvidenceSchema,
  })
  .refine(
    ({ asset, evidence }) =>
      asset.kind === "image" &&
      asset.mimeType === "image/png" &&
      asset.width === evidence.width &&
      asset.height === evidence.height &&
      asset.sha256 === evidence.imageSha256 &&
      asset.provenance.source === "generated" &&
      asset.provenance.provider === evidence.provider &&
      asset.provenance.license === evidence.declaredLicense,
    { message: "Illustration evidence does not match the stored PNG asset." },
  );

export type IllustrationGenerationEvidence = z.infer<
  typeof IllustrationGenerationEvidenceSchema
>;
export type StoredIllustrationReceipt = z.infer<
  typeof StoredIllustrationSchema
>;

export const IllustrationGenerationRequestSchema = z.strictObject({
  prompt: z
    .string()
    .min(1)
    .max(2000)
    .refine(
      (value) =>
        !!value.trim() &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value),
    ),
  width: dimension,
  height: dimension,
  seed: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

export const IllustrationAssetSchema = AssetSchema.refine(
  (asset) =>
    asset.kind === "image" &&
    asset.mimeType === "image/png" &&
    dimension.safeParse(asset.width).success &&
    dimension.safeParse(asset.height).success &&
    asset.provenance.source === "generated" &&
    asset.provenance.provider === "comfyui" &&
    !!asset.provenance.license,
);

export const IllustrationAssetListResponseSchema = z.strictObject({
  assets: z.array(IllustrationAssetSchema).max(100),
  nextCursor: IdSchema.nullable(),
});
