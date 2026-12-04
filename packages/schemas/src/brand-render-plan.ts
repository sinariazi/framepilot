import { z } from "zod";
import { BrandPresetSchema, type BrandPreset } from "./brand-preset.ts";
import {
  TransitionSchema,
  VideoManifestSchema,
  type VideoManifest,
} from "./manifest.ts";
import {
  FrameDurationSchema,
  FrameIndexSchema,
  IdSchema,
  LIMITS,
  VersionSchema,
} from "./primitives.ts";

export const BRAND_TITLE_CARD_SECONDS = 2;

const BrandSceneRangeSchema = z.strictObject({
  sceneId: IdSchema,
  startFrame: FrameIndexSchema,
  durationInFrames: FrameDurationSchema,
  transition: TransitionSchema,
});

// Content retains scene-local audio and caption timing. The outer plan is
// the only clock that includes optional title cards. Never insert synthetic
// scenes into the approved storyboard or silently stretch measured audio.
export function resolveBrandTiming(
  content: VideoManifest,
  preset: BrandPreset,
) {
  const fps = content.format.fps;
  const introFrames = preset.intro ? BRAND_TITLE_CARD_SECONDS * fps : 0;
  const outroFrames = preset.outro ? BRAND_TITLE_CARD_SECONDS * fps : 0;
  const transition = preset.transition;
  const scenes = content.scenes.map((entry) => {
    const fadeFrames =
      transition.type === "fade"
        ? Math.min(
            entry.durationInFrames,
            Math.ceil((transition.durationMs * fps) / 1000),
          )
        : 0;
    return {
      sceneId: entry.scene.id,
      startFrame: introFrames + entry.startFrame,
      durationInFrames: entry.durationInFrames,
      transition:
        fadeFrames >= 2
          ? { type: "fade" as const, durationFrames: fadeFrames }
          : { type: "cut" as const },
    };
  });
  return {
    introFrames,
    outroFrames,
    durationInFrames: introFrames + content.durationInFrames + outroFrames,
    scenes,
  };
}

// A distinct artifact contract, deliberately not accepted as a legacy video
// manifest or MasterProps. Only a brand-aware renderer may consume this plan.
export const BrandRenderPlanSchema = z
  .strictObject({
    schemaVersion: VersionSchema,
    kind: z.literal("brand-render-plan"),
    content: VideoManifestSchema,
    preset: BrandPresetSchema,
    introFrames: FrameIndexSchema,
    outroFrames: FrameIndexSchema,
    durationInFrames: FrameDurationSchema,
    scenes: z.array(BrandSceneRangeSchema).min(1).max(LIMITS.maxScenes),
  })
  .superRefine((plan, ctx) => {
    if (
      JSON.stringify(plan.content.theme) !== JSON.stringify(plan.preset.theme)
    )
      ctx.addIssue({
        code: "custom",
        path: ["preset", "theme"],
        message: "Preset theme must equal the complete content theme.",
      });
    const expected = resolveBrandTiming(plan.content, plan.preset);
    if (
      plan.durationInFrames !== expected.durationInFrames ||
      plan.durationInFrames > LIMITS.maxVideoSeconds * plan.content.format.fps
    )
      ctx.addIssue({
        code: "custom",
        path: ["durationInFrames"],
        message:
          "Branded duration must include cards and respect video limits.",
      });
    if (
      plan.introFrames !== expected.introFrames ||
      plan.outroFrames !== expected.outroFrames
    )
      ctx.addIssue({
        code: "custom",
        path: ["introFrames"],
        message: "Title card frame counts must match the frozen preset.",
      });
    if (JSON.stringify(plan.scenes) !== JSON.stringify(expected.scenes))
      ctx.addIssue({
        code: "custom",
        path: ["scenes"],
        message: "Scene ranges and transitions must match the content clock.",
      });
  });

export type BrandRenderPlan = z.infer<typeof BrandRenderPlanSchema>;
