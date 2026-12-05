import {
  AppendBrandPresetRequestSchema,
  ApplyBrandPresetRequestSchema,
  ApplyBrandPresetResponseSchema,
  BrandPresetHistoryResponseSchema,
  BrandPresetListResponseSchema,
  CreateBrandPresetRequestSchema,
  IdSchema,
  StoredBrandPresetSchema,
  BrandProductionResponseSchema,
  BrandExportDetailResponseSchema,
  PrepareBrandMediaRequestSchema,
  SubmitBrandRenderRequestSchema,
  SubmitJobResponseSchema,
  ExportFileNameSchema,
  type ExportFileName,
  type NarrationSettings,
  type BrandPreset,
} from "@framepilot/schemas";
import { apiRequest } from "./studio-client";

const path = (id: string) => encodeURIComponent(IdSchema.parse(id));
const version = (value: number) => {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647)
    throw Error("Invalid preset version");
  return String(value);
};
const post = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export type StoredBrand = ReturnType<typeof StoredBrandPresetSchema.parse>;

export const listBrands = (after?: string, signal?: AbortSignal) =>
  apiRequest(
    "brand-presets?limit=50" + (after ? "&after=" + path(after) : ""),
    BrandPresetListResponseSchema,
    { signal },
  );
export const brandHistory = (
  id: string,
  before?: number,
  signal?: AbortSignal,
) =>
  apiRequest(
    "brand-presets/" +
      path(id) +
      "/versions?limit=50" +
      (before ? "&before=" + version(before) : ""),
    BrandPresetHistoryResponseSchema,
    { signal },
  );
export const createBrand = (preset: BrandPreset) =>
  apiRequest(
    "brand-presets",
    StoredBrandPresetSchema,
    post(CreateBrandPresetRequestSchema.parse({ preset })),
  );
export const appendBrand = (preset: BrandPreset, expectedVersion: number) =>
  apiRequest(
    "brand-presets/" + path(preset.theme.id) + "/versions",
    StoredBrandPresetSchema,
    post(AppendBrandPresetRequestSchema.parse({ preset, expectedVersion })),
  );
export const getBinding = (id: string, signal?: AbortSignal) =>
  apiRequest(
    "revisions/" + path(id) + "/brand-preset",
    StoredBrandPresetSchema.nullable(),
    { signal },
  );
export const applyBrand = (
  id: string,
  expectedVersion: number,
  preset: StoredBrand,
) =>
  apiRequest(
    "revisions/" + path(id) + "/brand-preset",
    ApplyBrandPresetResponseSchema,
    post(
      ApplyBrandPresetRequestSchema.parse({
        expectedVersion,
        presetId: preset.preset.theme.id,
        presetVersion: preset.preset.revision,
      }),
    ),
  );

export type BrandProduction = ReturnType<
  typeof BrandProductionResponseSchema.parse
>;
export type BrandRenderRequest = ReturnType<
  typeof SubmitBrandRenderRequestSchema.parse
>;

export const getBrandProduction = (id: string, signal?: AbortSignal) =>
  apiRequest(
    "revisions/" + path(id) + "/brand-production",
    BrandProductionResponseSchema,
    { signal },
  );
export const prepareBrandMedia = (
  id: string,
  expectedPresetSha256: string,
  narrationSettings: NarrationSettings,
) =>
  apiRequest(
    "revisions/" + path(id) + "/brand-media",
    SubmitJobResponseSchema,
    post(
      PrepareBrandMediaRequestSchema.parse({
        expectedPresetSha256,
        narrationSettings,
      }),
    ),
  );
export const submitBrandRender = (id: string, request: BrandRenderRequest) =>
  apiRequest(
    "revisions/" + path(id) + "/brand-render",
    SubmitJobResponseSchema,
    post(SubmitBrandRenderRequestSchema.parse(request)),
  );
export const getBrandExport = (id: string, signal?: AbortSignal) =>
  apiRequest("brand-exports/" + path(id), BrandExportDetailResponseSchema, {
    signal,
  });
export const brandExportFileUrl = (id: string, name: ExportFileName) =>
  "/api/v1/brand-exports/" +
  path(id) +
  "/files/" +
  ExportFileNameSchema.parse(name);
