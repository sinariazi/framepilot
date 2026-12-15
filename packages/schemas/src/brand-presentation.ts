import { z } from "zod";
import { ColorSchema, IdSchema } from "./primitives.ts";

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

export type BrandCaptionStyle = z.infer<typeof BrandCaptionStyleSchema>;
export type BrandTransition = z.infer<typeof BrandTransitionSchema>;

// Embedded in the existing immutable native Theme snapshot. The source
// is independently verified by the repository. No defaults on old themes.
export const NativeBrandPresentationV1Schema = z.strictObject({
  version: z.literal(1),
  source: z.strictObject({
    presetId: IdSchema,
    presetVersion: z.number().int().min(1).max(2147483647),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  captions: BrandCaptionStyleSchema,
  transition: BrandTransitionSchema,
});
export type NativeBrandPresentationV1 = z.infer<
  typeof NativeBrandPresentationV1Schema
>;

export function resolveNativeBrandTransition(
  presentation: NativeBrandPresentationV1,
  durationInFrames: number,
  fps: number,
) {
  const transition = presentation.transition;
  const frames =
    transition.type === "fade"
      ? Math.min(
          durationInFrames,
          Math.ceil((transition.durationMs * fps) / 1000),
        )
      : 0;
  return frames >= 2
    ? { type: "fade" as const, durationFrames: frames }
    : { type: "cut" as const };
}
