import { describe, expect, it } from "vitest";
import {
  narrationBudget,
  narrationRate,
  productionNarrationBudget,
  plannedSceneDurations,
  estimateNarrationSeconds,
} from "./pacing.ts";
describe("narration pacing", () => {
  it("uses a tighter English planning range", () => {
    expect(narrationBudget(30, "en-US")).toEqual({
      targetWords: 60,
      minWords: 48,
      maxWords: 69,
    });
    expect(estimateNarrationSeconds(60, "en")).toBe(30);
  });
  it("uses locale-independent language rates and an explicit fallback", () => {
    expect(narrationBudget(30, "de-AT").targetWords).toBe(55);
    expect(narrationBudget(30, "es").targetWords).toBe(65);
    expect(narrationRate("ja")).toBe(narrationRate("en"));
  });
});

describe("scene pause planning", () => {
  it("reserves non-final scene pauses in the generation budget", () => {
    expect(productionNarrationBudget(30, "en", 3)).toEqual({
      targetWords: 59,
      minWords: 48,
      maxWords: 67,
    });
    expect(productionNarrationBudget(30, "en", 1)).toEqual(
      narrationBudget(30, "en"),
    );
  });
  it("gives non-final scenes pause weight and preserves the total", () => {
    const durations = plannedSceneDurations(30, "en", [20, 20, 20]);
    expect(durations[0]).toBeGreaterThan(durations[2]!);
    expect(durations.reduce((a, b) => a + b, 0)).toBeCloseTo(30);
  });
  it("preserves minimum scene duration with uneven speech", () => {
    const durations = plannedSceneDurations(5, "en", [1, 100]);
    expect(durations.every((d) => d >= 1)).toBe(true);
    expect(durations.reduce((a, b) => a + b, 0)).toBeCloseTo(5);
  });
});
