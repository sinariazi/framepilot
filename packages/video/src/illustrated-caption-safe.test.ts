import { describe, expect, it } from "vitest";
import { SceneSchema, FormatSchema } from "@framepilot/schemas";
import fixture from "../../../content/the-human-paradox/overthinking-longform-v1/storyboard.json";
import { authoredContentViewport } from "./authored-presentation.ts";
import { subtitleLayout } from "./layout.ts";

describe("coordinated editorial caption-safe viewport", () => {
  for (const [width, height] of [
    [1080, 1920],
    [1920, 1080],
  ]) {
    it(`uses full width at ${width}x${height} without changing the source`, () => {
      const format = FormatSchema.parse({ width, height, fps: 30 });
      const scene = SceneSchema.parse(fixture.authoredStoryboard.scenes[0]);
      if (scene.type !== "illustrated-composition")
        throw new Error("Expected illustration");
      const before = JSON.stringify(scene);
      expect(authoredContentViewport(scene, format)).toEqual({
        width,
        height: subtitleLayout(format).top,
      });
      expect(JSON.stringify(scene)).toBe(before);
      const legacy = {
        ...scene,
        props: { ...scene.props, storybook: undefined },
      };
      expect(authoredContentViewport(legacy, format)).toBeUndefined();
    });
  }
});
