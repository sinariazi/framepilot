import {
  FormatSchema,
  IllustratedCompositionV1Schema,
  type IllustratedCompositionV1,
  type VideoFormat,
} from "@framepilot/schemas";
import { safeBounds, subtitleLayout } from "./layout.ts";

type Rect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
type Slot = Rect & { id: string; scale: number; art: Point };

function split(rect: Rect, count: number, vertical: boolean): Rect[] {
  const gap = 48;
  const length = vertical ? rect.height : rect.width;
  const size = (length - (count - 1) * gap) / count;
  return Array.from({ length: count }, (_, i) =>
    vertical
      ? { ...rect, y: rect.y + i * (size + gap), height: size }
      : { ...rect, x: rect.x + i * (size + gap), width: size },
  );
}

function center(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

// Intersect a ray with a slot boundary. Connectors remain outside slots.
function port(rect: Rect, toward: Point): Point {
  const origin = center(rect);
  const dx = toward.x - origin.x;
  const dy = toward.y - origin.y;
  const factor = Math.min(
    rect.width / (2 * Math.abs(dx)),
    rect.height / (2 * Math.abs(dy)),
  );
  return { x: origin.x + dx * factor, y: origin.y + dy * factor };
}

// Geometry is computed only from the validated pack, layout and output format.
// Always reserve the existing subtitle band, including for silent previews.
export function layoutIllustratedCompositionV1(
  input: IllustratedCompositionV1,
  output: VideoFormat,
) {
  const composition = IllustratedCompositionV1Schema.parse(input);
  const format = FormatSchema.parse(output);
  const bounds = safeBounds(format);
  const bottom = subtitleLayout(format).top - 24;
  const top = bounds.padding + 160;
  const content = {
    x: bounds.padding,
    y: top,
    width: bounds.width,
    height: bottom - top,
  };
  const count = composition.objects.length;
  const portrait = bounds.portrait;

  let rects: Rect[];
  if (composition.layout === "character-story") {
    const [hero, others] = split(content, 2, portrait);
    rects = [hero!, ...split(others!, count - 1, !portrait)];
  } else {
    rects = split(content, count, portrait);
  }

  const slots: Slot[] = rects.map((rect, i) => ({
    ...rect,
    id: composition.objects[i]!.id,
    scale: Math.min((rect.width - 24) / 224, (rect.height - 76) / 200),
    art: {
      x: rect.x + rect.width / 2,
      y: rect.y + (rect.height - 64) / 2,
    },
  }));
  const byId = new Map(slots.map((slot) => [slot.id, slot]));
  const connectors = composition.relationships.map((edge) => {
    const from = byId.get(edge.from)!;
    const to = byId.get(edge.to)!;
    return {
      ...edge,
      start: port(from, center(to)),
      end: port(to, center(from)),
    };
  });

  return { content, slots, connectors, subtitleTop: bottom + 24 };
}
