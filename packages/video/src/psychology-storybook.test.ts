import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IllustratedCompositionV1Schema,
  ThemeSchema,
} from "@framepilot/schemas";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import { storybookActorLook } from "./PsychologyStorybookV1.tsx";
import {
  essayTheme,
  essayBeats,
  essayFixture,
} from "./psychology-storybook-fixtures.ts";

describe("original storybook essay renderer", () => {
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    for (const [index, beat] of essayBeats.entries()) {
      it(
        format.width +
          " " +
          beat.composition.title +
          " is deterministic and contains authored cast",
        () => {
          const choreography = essayFixture(index);
          const render = (frame: number) =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input: beat.composition,
                theme: essayTheme,
                format,
                choreography,
                frame,
              }),
            );
          const first = render(0),
            last = render(45);
          expect(first).toContain('data-psychology-storybook="1"');
          expect(first).toContain(
            'data-storybook-composition="' +
              beat.composition.storybook!.composition +
              '"',
          );
          expect(first.match(/data-storybook-actor=/g)).toHaveLength(
            beat.composition.objects.filter((o) => o.kind === "person").length,
          );
          expect(first).not.toContain("data-study-task=");
          expect(last).toContain('data-expression="determined"');
          expect(last).toBe(render(45));
          const legacy = ThemeSchema.parse({
            ...essayTheme,
            visualStyle: undefined,
          });
          expect(() =>
            renderToStaticMarkup(
              createElement(IllustratedCompositionVisualV1, {
                input: beat.composition,
                theme: legacy,
                format,
              }),
            ),
          ).toThrow(/requires the saved cartoon theme/);
        },
      );
    }
  }
  it("keeps actor identity stable and distinguishes the fixture speakers", () => {
    expect(storybookActorLook("Alex")).toEqual(storybookActorLook("Alex"));
    expect(storybookActorLook("Alex")).not.toEqual(storybookActorLook("Sam"));
    const markup = renderToStaticMarkup(
      createElement(IllustratedCompositionVisualV1, {
        input: essayBeats[1]!.composition,
        theme: essayTheme,
        format: { width: 1920, height: 1080, fps: 30 },
      }),
    );
    expect(markup).toContain(
      'data-cartoon-object="Alex" data-facing-world="1"',
    );
    expect(markup).toContain(
      'data-cartoon-object="Sam" data-facing-world="-1"',
    );
  });
  it("requires compatible roster and forbids old staging markers", () => {
    const group = essayBeats[0]!.composition,
      solo = essayBeats[2]!.composition;
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...group,
        storybook: { version: 1, setting: "paper", composition: "solo" },
      }).success,
    ).toBe(false);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...solo,
        storybook: undefined,
      }).success,
    ).toBe(false);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...solo,
        cartoonStage: "portrait",
      }).success,
    ).toBe(false);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...group,
        storybook: { version: 1, setting: "night", composition: "journey" },
      }).success,
    ).toBe(false);
  });
});
