import { describe, expect, it } from "vitest";
import { SceneSchema, FormatSchema } from "@framepilot/schemas";
import fixture from "../../../content/the-human-paradox/sunk-cost-short-v1/storyboard.json";
import { authoredContentViewport } from "./authored-presentation.ts";
import { subtitleLayout } from "./layout.ts";

describe("directed narrative caption-safe viewport", () => {
  for (const [width, height] of [
    [1080, 1920],
    [1920, 1080],
  ]) {
    it(`covers all five actual Short scenes at ${width}x${height}`, () => {
      const format = FormatSchema.parse({ width, height, fps: 30 });
      for (const raw of fixture.authoredStoryboard.scenes) {
        const scene = SceneSchema.parse(raw);
        if (scene.type !== "illustrated-composition")
          throw new Error("Expected illustration");
        const before = JSON.stringify(scene);
        expect(authoredContentViewport(scene, format)).toEqual({
          width,
          height: subtitleLayout(format).top,
        });
        expect(JSON.stringify(scene)).toBe(before);
        expect(
          authoredContentViewport(
            { ...scene, props: { ...scene.props, storybook: undefined } },
            format,
          ),
        ).toBeUndefined();
      }
    });
  }
});
