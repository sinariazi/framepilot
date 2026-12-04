import { BrandRenderPlanSchema } from "@framepilot/schemas";
import type { BrandRenderPlan } from "@framepilot/schemas";
import type { CaptionMode } from "./contracts.ts";
import { validateIllustratedManifest } from "./illustration-contracts.ts";
import { splitIllustratedNarration } from "./narrated-illustration-contracts.ts";

export const BRAND_COMPOSITION_ID = "FramePilotBrand";

export type BrandCompositionProps = {
  plan: BrandRenderPlan;
  captionMode?: CaptionMode;
};

// Validate the full plan, then project its visual transitions onto the
// existing scene-local clock. The original content manifest stays intact.
export function brandCompositionInputs(
  input: unknown,
  captionMode?: CaptionMode,
) {
  const plan = BrandRenderPlanSchema.parse(input);
  const projected = {
    ...plan.content,
    scenes: plan.content.scenes.map((entry, index) => ({
      ...entry,
      transition: plan.scenes[index]!.transition,
    })),
  };
  if (captionMode === undefined)
    return {
      plan,
      visuals: validateIllustratedManifest(projected),
      narration: undefined,
    };
  const { visuals, narration } = splitIllustratedNarration(
    projected,
    captionMode,
  );
  return { plan, visuals, narration };
}

// A global frame can be a zero-opacity endpoint only for a content fade.
export function isBrandFadeStart(plan: BrandRenderPlan, frame: number) {
  return plan.scenes.some(
    (entry) =>
      entry.startFrame === frame && entry.transition.type === "fade",
  );
}

export function brandCompositionMetadata(
  input: unknown,
  captionMode?: CaptionMode,
) {
  const { plan } = brandCompositionInputs(input, captionMode);
  return {
    ...plan.content.format,
    durationInFrames: plan.durationInFrames,
    props: captionMode === undefined ? { plan } : { plan, captionMode },
  };
}
