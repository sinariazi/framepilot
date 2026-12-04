import { z } from "zod";
import { ColorSchema, VersionSchema } from "./primitives.ts";
import { ProjectRevisionSchema } from "./projects.ts";
import { ThemeSchema } from "./storyboard.ts";

const title = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]+$/)
    .regex(/\S/);

export const BrandTitleCardSchema = z.strictObject({
  headline: title(140),
  subheadline: title(200).optional(),
});

export const BrandTransitionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("cut") }),
  z.strictObject({
    type: z.literal("fade"),
    durationMs: z.number().int().min(100).max(1000),
  }),
]);

export const BrandCaptionStyleSchema = z.strictObject({
  background: ColorSchema,
  foreground: ColorSchema,
  font: z.enum(["sans", "serif", "mono"]),
  size: z.enum(["compact", "standard", "large"]),
});

// Only built-in styles and literal data. No arbitrary CSS, remote fonts,
// executable templates or external media paths. Legacy contracts stay intact.
export const BrandPresetSchema = z.strictObject({
  schemaVersion: VersionSchema,
  revision: z.number().int().min(1).max(2147483647),
  theme: ThemeSchema,
  character: z.enum(["preserve", "person", "guide"]),
  transition: BrandTransitionSchema,
  captions: BrandCaptionStyleSchema,
  intro: BrandTitleCardSchema.optional(),
  outro: BrandTitleCardSchema.optional(),
});

export type BrandPreset = z.infer<typeof BrandPresetSchema>;
export type BrandCaptionStyle = z.infer<typeof BrandCaptionStyleSchema>;
export type BrandTransition = z.infer<typeof BrandTransitionSchema>;

// The stable preset identity is theme.id; revision identifies its version.
// Return a detached draft projection and the exact selected preset snapshot.
// Only color/font selection and explicit compatible character replacement are
// materialized here. Other settings await pipeline integration.
export function applyBrandPresetToDraft(
  revisionInput: unknown,
  presetInput: unknown,
) {
  const revision = ProjectRevisionSchema.parse(revisionInput);
  const preset = BrandPresetSchema.parse(presetInput);
  if (revision.status !== "draft")
    throw new Error("Brand presets may only be applied to a draft revision.");

  const themeId = preset.theme.id;
  const character = preset.character;
  const storyboard = revision.storyboard;
  const projected = ProjectRevisionSchema.parse({
    ...revision,
    brief: { ...revision.brief, themeId },
    ...(storyboard
      ? {
          storyboard: {
            ...storyboard,
            themeId,
            scenes: storyboard.scenes.map((scene) =>
              scene.type === "stick-figure" && character !== "preserve"
                ? { ...scene, props: { ...scene.props, character } }
                : scene,
            ),
          },
        }
      : {}),
  });

  return {
    revision: projected,
    theme: ThemeSchema.parse(preset.theme),
    presetSnapshot: preset,
  };
}
