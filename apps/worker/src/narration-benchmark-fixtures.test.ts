import { describe, expect, it } from "vitest";
import { wordCount } from "@framepilot/ai";
import { narrationCorrectionBounds } from "@framepilot/schemas";
import {
  benchmarkCases,
  benchmarkInput,
} from "./narration-benchmark-fixtures.ts";

describe("narration benchmark fixtures", () => {
  it("uses unique cases with both requested directions", () => {
    expect(new Set(benchmarkCases.map((fixture) => fixture.id)).size).toBe(
      benchmarkCases.length,
    );
    expect(
      benchmarkCases.filter((fixture) => fixture.direction === "shorten"),
    ).toHaveLength(2);
    expect(
      benchmarkCases.filter((fixture) => fixture.direction === "expand"),
    ).toHaveLength(2);
  });

  for (const fixture of benchmarkCases) {
    it("keeps the production schema and hard bounds: " + fixture.id, () => {
      const input = benchmarkInput(fixture, 12000);
      const current = wordCount(fixture.narration, input.brief.language);
      const bounds = narrationCorrectionBounds(current);
      expect(input.storyboard.scenes[0]?.narration).toBe(fixture.narration);
      expect(input.measuredAudioMs).toBe(12000);
      expect(input.targetWords).toBe(
        fixture.direction === "shorten" ? bounds.minWords : bounds.maxWords,
      );
      expect(input.targetWords).not.toBe(current);
      expect(fixture.review.length).toBeGreaterThan(0);
    });
  }
});
