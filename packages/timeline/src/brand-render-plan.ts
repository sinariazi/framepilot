import {
  BrandPresetSchema,
  BrandRenderPlanSchema,
  VideoManifestSchema,
  resolveBrandTiming,
  type BrandRenderPlan,
} from "@framepilot/schemas";

// This produces a detached candidate snapshot, not a persisted publication.
// The caller must resolve the exact immutable preset version, not latest.
export function compileBrandRenderPlan(
  contentInput: unknown,
  presetInput: unknown,
): BrandRenderPlan {
  const content = VideoManifestSchema.parse(contentInput);
  const preset = BrandPresetSchema.parse(presetInput);
  return BrandRenderPlanSchema.parse({
    schemaVersion: 1,
    kind: "brand-render-plan",
    content,
    preset,
    ...resolveBrandTiming(content, preset),
  });
}
