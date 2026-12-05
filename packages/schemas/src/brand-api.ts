import { z } from "zod";
import { BrandPresetSchema } from "./brand-preset.ts";
import { EditVersionSchema } from "./api.ts";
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
