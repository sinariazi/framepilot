import {
  FormatSchema,
  IllustratedCompositionV1Schema,
  type IllustratedCompositionV1,
  type VideoFormat,
} from "@framepilot/schemas";
import { safeBounds, subtitleLayout } from "./layout.ts";

// Reuse the original expressive person and desk vignette. Reserve 132 local
// units on every side (including motion); never crop into the subtitle band.
export function cartoonStageLayoutV1(
  input: IllustratedCompositionV1,
  output: VideoFormat,
) {
  const composition = IllustratedCompositionV1Schema.parse(input);
  const format = FormatSchema.parse(output);
  if (!composition.cartoonStage) throw Error("Cartoon stage required.");
  const bounds = safeBounds(format);
  const subtitleTop = subtitleLayout(format).top;
  const content = {
    x: bounds.padding,
    y: bounds.padding + 128,
    width: bounds.width,
    height: subtitleTop - bounds.padding - 152,
  };
  const gap = 32;
  const portrait = bounds.portrait;
  const hero = portrait
    ? { ...content, height: Math.round((content.height - gap) * 0.58) }
    : { ...content, width: Math.round((content.width - gap) * 0.64) };
  const rest = portrait
    ? {
        ...content,
        y: hero.y + hero.height + gap,
        height: content.height - hero.height - gap,
      }
    : {
        ...content,
        x: hero.x + hero.width + gap,
        width: content.width - hero.width - gap,
      };
  const count = composition.objects.length - 1;
  const secondary = Array.from({ length: count }, (_, i) => {
    if (portrait) {
      const width = (rest.width - (count - 1) * gap) / count;
      return { ...rest, x: rest.x + i * (width + gap), width };
    }
    const height = (rest.height - (count - 1) * gap) / count;
    return { ...rest, y: rest.y + i * (height + gap), height };
  });
  const slots = [hero, ...secondary].map((rect, i) => ({
    ...rect,
    id: composition.objects[i]!.id,
    scale: Math.min((rect.width - 24) / 264, (rect.height - 80) / 264),
    art: { x: rect.x + rect.width / 2, y: rect.y + (rect.height - 64) / 2 },
  }));
  if (slots.some((slot) => !Number.isFinite(slot.scale) || slot.scale <= 0))
    throw Error("Unsupported cartoon stage dimensions.");
  return { slots, subtitleTop };
}
