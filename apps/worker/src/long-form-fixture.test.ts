import { describe, expect, it } from "vitest";
import { longFormFixture, acceptsLongDuration } from "./long-form-fixture.ts";

describe("long-form benchmark fixture", () => {
  it("uses a ten-minute plan and matching theme/format", () => {
    const { brief, theme, storyboard } = longFormFixture();
    expect(brief.targetDurationSec).toBe(600);
    expect(storyboard.format).toEqual(brief.format);
    expect(storyboard.themeId).toBe(theme.id);
    expect(brief.themeId).toBe(theme.id);
    expect(
      storyboard.scenes.reduce(
        (sum, scene) => sum + scene.estimatedDurationSec,
        0,
      ),
    ).toBe(600);
  });
  it("provides unique narrated scenes with varied supported components", () => {
    const { storyboard } = longFormFixture();
    expect(storyboard.scenes).toHaveLength(26);
    expect(new Set(storyboard.scenes.map((s) => s.id)).size).toBe(26);
    expect(new Set(storyboard.scenes.map((s) => s.type)).size).toBe(3);
    const words = storyboard.scenes.reduce(
      (sum, s) => sum + s.narration.trim().split(/\s+/).length,
      0,
    );
    expect(words).toBe(1343);
    expect(storyboard.scenes.every((s) => s.narration.trim().length > 0)).toBe(
      true,
    );
  });
  it("requires measured frame duration within eight to twelve minutes", () => {
    expect(acceptsLongDuration(14400, 30)).toBe(true);
    expect(acceptsLongDuration(21600, 30)).toBe(true);
    expect(acceptsLongDuration(14399, 30)).toBe(false);
    expect(acceptsLongDuration(21601, 30)).toBe(false);
    expect(acceptsLongDuration(18000.5, 30)).toBe(false);
    expect(acceptsLongDuration(18000, 0)).toBe(false);
  });
});
