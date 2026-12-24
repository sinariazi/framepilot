import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IllustratedCompositionV1Schema,
  ThemeSchema,
} from "@framepilot/schemas";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import { essayBeats, essayTheme } from "./psychology-storybook-fixtures.ts";

describe("versioned storybook artwork", () => {
  const legacy = essayBeats[1]!.composition;

  it("preserves historical composition data", () => {
    expect(IllustratedCompositionV1Schema.parse(legacy)).toEqual(legacy);
  });

  it("rejects unknown artwork versions", () => {
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...legacy,
        storybook: {
          ...legacy.storybook,
          artworkStyle: "unsupported-v2",
        },
      }).success,
    ).toBe(false);
  });

  const themes = [
    essayTheme,
    ThemeSchema.parse({
      ...essayTheme,
      id: "alternate-illustrated-theme",
      background: "#EEE5D8",
      accent: "#BB6750",
    }),
  ];

  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    for (const theme of themes) {
      for (const beat of essayBeats) {
        it(`${format.width} ${theme.id} ${beat.composition.title}`, () => {
          const original = beat.composition;
          const updated = IllustratedCompositionV1Schema.parse({
            ...original,
            storybook: {
              ...original.storybook,
              artworkStyle: "rough-illustration-v1",
            },
          });

          const render = (input: typeof original) =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input,
                theme,
                format,
              }),
            );

          const before = render(original);
          const after = render(updated);

          expect(before).not.toContain("data-storybook-artwork");

          expect(after).toContain(
            'data-storybook-artwork="rough-illustration-v1"',
          );

          expect(after).toContain(
            'data-illustration-version="rough-illustration-v1"',
          );

          expect(after).not.toContain("NaN");
          expect(after).not.toContain("Infinity");
          expect(after).toBe(render(updated));
          expect(before).toBe(render(original));

          expect(after.match(/data-storybook-actor=/g)).toHaveLength(
            original.objects.filter((object) => object.kind === "person")
              .length,
          );
        });
      }
    }
  }
});
