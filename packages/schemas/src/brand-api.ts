import { z } from "zod";
import { BrandPresetSchema } from "./brand-preset.ts";
import {
  EditVersionSchema,
  ExportArtifactMetadataSchema,
  JobDetailResponseSchema,
} from "./api.ts";
import { BrandRenderPlanSchema } from "./brand-render-plan.ts";
import { LegacyNarrationSettingsSchema } from "./media.ts";
import { IdSchema, TimestampSchema } from "./primitives.ts";
import { ProjectRevisionSchema } from "./projects.ts";

export const StoredBrandPresetSchema = z.strictObject({
  preset: BrandPresetSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: TimestampSchema,
});
export const BrandPresetListResponseSchema = z.strictObject({
  presets: z.array(StoredBrandPresetSchema).max(100),
  nextCursor: IdSchema.nullable(),
});
export const BrandPresetHistoryResponseSchema = z.strictObject({
  versions: z.array(StoredBrandPresetSchema).max(100),
  nextBefore: EditVersionSchema.nullable(),
});
export const CreateBrandPresetRequestSchema = z.strictObject({
  preset: BrandPresetSchema.refine((preset) => preset.revision === 1),
});
export const AppendBrandPresetRequestSchema = z
  .strictObject({
    expectedVersion: EditVersionSchema.max(2147483646),
    preset: BrandPresetSchema,
  })
  .refine((value) => value.preset.revision === value.expectedVersion + 1);
export const ApplyBrandPresetRequestSchema = z.strictObject({
  expectedVersion: EditVersionSchema.max(2147483646),
  presetId: IdSchema,
  presetVersion: EditVersionSchema,
});
export const ApplyBrandPresetResponseSchema = z
  .strictObject({
    revision: ProjectRevisionSchema,
    editVersion: EditVersionSchema,
    binding: StoredBrandPresetSchema,
  })
  .refine(
    ({ revision, binding }) =>
      revision.status === "draft" &&
      revision.brief.themeId === binding.preset.theme.id &&
      revision.storyboard?.themeId === binding.preset.theme.id,
  );

const DigestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const PrepareBrandMediaRequestSchema = z.strictObject({
  expectedPresetSha256: DigestSchema,
  narrationSettings: LegacyNarrationSettingsSchema.optional(),
});
export const SubmitBrandRenderRequestSchema = z.strictObject({
  brandPlanId: IdSchema,
  brandPlanSha256: DigestSchema,
  captionMode: z.enum(["burned-in", "sidecar"]),
});
export const FrozenBrandPlanResponseSchema = z.strictObject({
  plan: BrandRenderPlanSchema,
  sha256: DigestSchema,
  createdAt: TimestampSchema,
});
export const BrandRenderStatusSchema = z
  .strictObject({
    job: JobDetailResponseSchema,
    request: SubmitBrandRenderRequestSchema,
    exportId: IdSchema.nullable(),
  })
  .refine(
    ({ job, exportId }) =>
      job.kind === "render-brand" &&
      (job.status === "completed") === (exportId !== null),
  );
export const BrandProductionResponseSchema = z
  .strictObject({
    projectId: IdSchema,
    revisionId: IdSchema,
    prepared: FrozenBrandPlanResponseSchema.nullable(),
    render: BrandRenderStatusSchema.nullable(),
  })
  .refine(({ projectId, revisionId, prepared, render }) => {
    if (!prepared) return !render;
    const { content } = prepared.plan;
    return (
      content.projectId === projectId &&
      content.revisionId === revisionId &&
      (!render ||
        (render.job.projectId === projectId &&
          render.job.revisionId === revisionId &&
          render.request.brandPlanId === content.id &&
          render.request.brandPlanSha256 === prepared.sha256))
    );
  });

export const BrandExportArtifactMetadataSchema = z
  .strictObject({
    ...ExportArtifactMetadataSchema.shape,
    manifestSha256: z.never().optional(),
    brandPlanSha256: DigestSchema,
    captionMode: SubmitBrandRenderRequestSchema.shape.captionMode,
  })
  .superRefine((value, ctx) => {
    const { brandPlanSha256, captionMode, ...metadata } = value;
    if (
      !ExportArtifactMetadataSchema.safeParse({
        ...metadata,
        manifestSha256: brandPlanSha256,
      }).success ||
      !SubmitBrandRenderRequestSchema.shape.captionMode.safeParse(captionMode)
        .success
    )
      ctx.addIssue({ code: "custom", message: "Invalid branded export." });
  });
export const BrandExportDetailResponseSchema = z.strictObject({
  id: IdSchema,
  jobId: IdSchema,
  projectId: IdSchema,
  revisionId: IdSchema,
  brandPlanId: IdSchema,
  createdAt: TimestampSchema,
  artifacts: BrandExportArtifactMetadataSchema,
});
export type BrandExportDetailResponse = z.infer<
  typeof BrandExportDetailResponseSchema
>;
