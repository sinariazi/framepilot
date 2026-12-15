import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  IllustratedCompositionV1Schema,
  ThemeSchema,
  type IllustratedCompositionV1,
  type VideoFormat,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import { layoutIllustratedCompositionV1 } from "./illustrated-layout-v1.ts";
import { cartoonStageLayoutV1 } from "./psychology-cartoon-layout-v1.ts";

const theme = ThemeSchema.parse(themeInput);
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];

function fixture(
  layout: IllustratedCompositionV1["layout"],
  count: number,
): IllustratedCompositionV1 {
  const objects = Array.from({ length: count }, (_, i) => ({
    id: "object-" + i,
    kind: i === 0 && layout === "character-story" ? "person" : "clock",
    label: "123456789012345678901234",
  }));
  const relationships = objects.slice(1).map((object, i) => ({
    from: objects[layout === "character-story" ? 0 : i]!.id,
    to: object.id,
  }));
  return IllustratedCompositionV1Schema.parse({
    version: 1,
    packVersion: 1,
    title: "x".repeat(80),
    layout,
    objects,
    relationships: layout === "comparison" ? [] : relationships,
  });
}

describe("responsive illustrated compositions", () => {
  for (const format of formats) {
    for (const layout of [
      "comparison",
      "cause-effect",
      "character-story",
    ] as const) {
      for (const count of layout === "comparison" ? [2] : [2, 3, 4]) {
        it(`${format.width}: ${layout} with ${count} objects`, () => {
          const input = fixture(layout, count);
          const plan = layoutIllustratedCompositionV1(input, format);
          expect(plan.slots).toHaveLength(count);
          expect(plan.connectors).toHaveLength(input.relationships.length);
          for (const slot of plan.slots) {
            expect(slot.scale).toBeGreaterThan(0);
            expect(slot.art.x - 112 * slot.scale).toBeGreaterThanOrEqual(
              slot.x,
            );
            expect(slot.art.x + 112 * slot.scale).toBeLessThanOrEqual(
              slot.x + slot.width,
            );
            expect(slot.art.y - 100 * slot.scale).toBeGreaterThanOrEqual(
              slot.y,
            );
            expect(slot.art.y + 100 * slot.scale).toBeLessThanOrEqual(
              slot.y + slot.height - 64,
            );
            expect(slot.y + slot.height).toBeLessThan(plan.subtitleTop);
            for (const other of plan.slots) {
              if (other.id === slot.id) continue;
              const overlap =
                slot.x < other.x + other.width &&
                other.x < slot.x + slot.width &&
                slot.y < other.y + other.height &&
                other.y < slot.y + slot.height;
              expect(overlap).toBe(false);
            }
          }
          for (const edge of plan.connectors) {
            for (const point of [edge.start, edge.end]) {
              expect(Number.isFinite(point.x)).toBe(true);
              expect(Number.isFinite(point.y)).toBe(true);
              expect(point.y).toBeLessThan(plan.subtitleTop);
            }
          }

          const render = () =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input,
                format,
                theme,
              }),
            );
          const markup = render();
          expect(markup).toBe(render());
          expect(markup).toContain(`data-layout="${layout}"`);
          expect(markup.match(/data-illustrated-object=/g)).toHaveLength(count);
          expect(markup.match(/data-edge-to=/g) ?? []).toHaveLength(
            input.relationships.length,
          );
          expect(markup).not.toMatch(/<script|<image|<foreignObject|href=/i);
        });
      }
    }
  }

  it("rejects malformed inputs before calculating geometry", () => {
    const input = fixture("comparison", 2);
    expect(() =>
      layoutIllustratedCompositionV1({ ...input, objects: [] }, formats[0]!),
    ).toThrow();
  });
});

describe("psychology cartoon v1 theme", () => {
  const cartoonTheme = ThemeSchema.parse({
    ...theme,
    visualStyle: "psychology-cartoon-v1",
  });
  for (const format of formats) {
    for (const stage of [
      "portrait",
      "desk-pause",
      "desk-phone",
      "desk-work",
    ] as const) {
      for (const count of [2, 3]) {
        it(`${format.width}: ${stage} with ${count} objects is bounded and deterministic`, () => {
          const base = fixture("character-story", count);
          const input = IllustratedCompositionV1Schema.parse({
            ...base,
            cartoonStage: stage,
            objects: base.objects.map((object, i) =>
              i === 0
                ? {
                    ...object,
                    id: "protagonist",
                    appearance: {
                      kind: "person",
                      expression: "confused",
                      pose: "thinking",
                    },
                  }
                : object,
            ),
            relationships: base.objects
              .slice(1)
              .map((object) => ({ from: "protagonist", to: object.id })),
          });
          const plan = cartoonStageLayoutV1(input, format);
          for (const slot of plan.slots) {
            expect(slot.scale).toBeGreaterThan(0);
            expect(slot.y + slot.height).toBeLessThan(plan.subtitleTop);
            expect(slot.art.x - 132 * slot.scale).toBeGreaterThanOrEqual(
              slot.x,
            );
            expect(slot.art.x + 132 * slot.scale).toBeLessThanOrEqual(
              slot.x + slot.width,
            );
            expect(slot.art.y - 132 * slot.scale).toBeGreaterThanOrEqual(
              slot.y,
            );
            expect(slot.art.y + 132 * slot.scale).toBeLessThanOrEqual(
              slot.y + slot.height - 64,
            );
          }
          const render = () =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input,
                format,
                theme: cartoonTheme,
              }),
            );
          const markup = render();
          expect(markup).toBe(render());
          expect(markup).toContain('data-psychology-cartoon="1"');
          expect(markup).toContain('data-cartoon-stage="' + stage + '"');
          expect(markup).toContain('data-expression="confused"');
          expect(markup).not.toContain("data-edge-to=");
          expect(markup.match(/data-cartoon-object=/g)).toHaveLength(count);
          if (stage !== "portrait")
            expect(markup).toContain(
              'data-editorial-desk-action="' + stage.slice(5) + '"',
            );
          expect(() =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input,
                format,
                theme,
              }),
            ),
          ).toThrow(/requires the saved cartoon theme/);
        });
      }
    }
  }
  it("does not reinterpret old illustrated compositions as staged cartoons", () => {
    expect(() =>
      renderToStaticMarkup(
        createElement(IllustratedCompositionVisualV1, {
          input: fixture("character-story", 2),
          format: formats[0]!,
          theme: cartoonTheme,
        }),
      ),
    ).toThrow(/Missing cartoon scene staging/);
  });
});
