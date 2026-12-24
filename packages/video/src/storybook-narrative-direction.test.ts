import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  IllustratedCompositionV1Schema,
  IllustratedChoreographyV1Schema,
  authoredIllustratedCues,
} from "@framepilot/schemas";
import { IllustratedCompositionVisualV1 } from "./IllustratedCompositionVisualV1.tsx";
import {
  essayBeats,
  essayFixture,
  essayTheme,
} from "./psychology-storybook-fixtures.ts";
const base = essayBeats[2]!.composition;
const fixture = essayFixture(2);
const action = {
  id: "change",
  objectId: base.objects[0]!.id,
  phrase: "Synthetic expression test",
  expression: "determined",
  pose: "neutral",
} as const;
const input = IllustratedCompositionV1Schema.parse({
  ...base,
  storybook: {
    ...base.storybook,
    artworkStyle: "rough-illustration-v1",
    direction: {
      version: 1,
      heading: "none",
      framing: "medium",
      prop: { kind: "phone", revealActionId: "change" },
    },
  },
  authoredCharacterActions: { version: 1, actions: [action] },
});
const choreography = IllustratedChoreographyV1Schema.parse({
  ...fixture,
  composition: input,
  cues: authoredIllustratedCues(input, fixture.captions),
});
describe("authored narrative direction", () => {
  it("rejects missing action", () => {
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...input,
        authoredCharacterActions: undefined,
      }).success,
    ).toBe(false);
  });
  it("preserves old data", () => {
    expect(IllustratedCompositionV1Schema.parse(base)).toEqual(base);
  });
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it(`reveals at measured boundary ${format.width}`, () => {
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, {
            input,
            theme: essayTheme,
            format,
            choreography,
            frame,
          }),
        );
      expect(render(44)).toContain('data-revealed="false"');
      expect(render(45)).toContain('data-revealed="true"');
      expect(render(45)).toContain("No reply");
      expect(render(45)).not.toContain("NaN");
      expect(render(45)).toBe(render(45));
    });
  }
});

describe("editorial shot route", () => {
  it("requires opt-in and binds the shot cut to measured narration", () => {
    const raw = {
      ...input,
      storybook: {
        ...input.storybook,
        direction: {
          version: 1,
          heading: "none",
          framing: "medium",
          editorial: true,
          shot: "phone",
          cutActionId: "change",
        },
      },
    };
    const scene = IllustratedCompositionV1Schema.parse(raw);
    expect(
      IllustratedCompositionV1Schema.safeParse({
        ...raw,
        storybook: {
          ...raw.storybook,
          direction: { ...raw.storybook.direction, cutActionId: "missing" },
        },
      }).success,
    ).toBe(false);
    const motion = IllustratedChoreographyV1Schema.parse({
      ...fixture,
      composition: scene,
      cues: authoredIllustratedCues(scene, fixture.captions),
    });
    for (const format of [
      { width: 1920, height: 1080, fps: 30 },
      { width: 1080, height: 1920, fps: 30 },
    ] as const) {
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(IllustratedCompositionVisualV1, {
            input: scene,
            theme: essayTheme,
            format,
            choreography: motion,
            frame,
          }),
        );
      expect(render(44)).toContain('data-cut="false"');
      expect(render(45)).toContain('data-cut="true"');
      expect(render(45)).toContain('data-interaction="holding-phone"');
      expect(render(45)).not.toContain("NaN");
      expect(render(45)).toBe(render(45));
    }
  });
});
