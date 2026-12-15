import { z } from "zod";
import { VersionSchema } from "./primitives.ts";
import {
  BrandCaptionStyleSchema,
  BrandTransitionSchema,
  NativeBrandPresentationV1Schema,
} from "./brand-presentation.ts";
export {
  BrandCaptionStyleSchema,
  BrandTransitionSchema,
} from "./brand-presentation.ts";
export type {
  BrandCaptionStyle,
  BrandTransition,
} from "./brand-presentation.ts";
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

// Only built-in styles and literal data. No arbitrary CSS, remote fonts,
// executable templates or external media paths. Legacy contracts stay intact.
export const BrandPresetSchema = z.strictObject({
  schemaVersion: VersionSchema,
  revision: z.number().int().min(1).max(2147483647),
  theme: ThemeSchema.omit({ brandPresentation: true }),
  character: z.enum(["preserve", "person", "guide"]),
  transition: BrandTransitionSchema,
  captions: BrandCaptionStyleSchema,
  intro: BrandTitleCardSchema.optional(),
  outro: BrandTitleCardSchema.optional(),
});

export type BrandPreset = z.infer<typeof BrandPresetSchema>;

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

/** Import only presentation capabilities consumed by the native short route.
 * Intro/outro and character replacement stay on the legacy route. */
export function nativeBrandPresentationFromPreset(
  input: unknown,
  sha256: string,
) {
  const preset = BrandPresetSchema.parse(input);
  return NativeBrandPresentationV1Schema.parse({
    version: 1,
    source: {
      presetId: preset.theme.id,
      presetVersion: preset.revision,
      sha256,
    },
    captions: preset.captions,
    transition: preset.transition,
  });
}
