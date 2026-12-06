import { describe, expect, it } from "vitest";
import {
  DOCUMENTARY_PACING_PROFILE,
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

describe("measured documentary pacing", () => {
  const planning = { profileId: DOCUMENTARY_PACING_PROFILE.id };
  it("uses the measured English rate only with explicit opt-in", () => {
    expect(narrationRate("en", planning) * 60).toBeCloseTo(162.22523884841604);
    expect(narrationRate("en") * 60).toBe(120);
    expect(() => narrationRate("de", planning)).toThrow();
    expect(() =>
      narrationRate("en", {
        profileId: "unknown",
      } as unknown as typeof planning),
    ).toThrow();
  });

  it("reserves all 63 pauses across a 900-second documentary", () => {
    const targets = Array.from({ length: 8 }, (_, index) =>
      productionNarrationBudget(index % 2 ? 113 : 112, "en", 8, {
        ...planning,
        trailingPause: index < 7,
      }),
    );
    // Per-section rounding gives 2389 rather than rounding the whole budget once.
    expect(targets.reduce((sum, item) => sum + item.targetWords, 0)).toBe(2389);
    expect(productionNarrationBudget(112, "en", 8, planning).targetWords).toBe(
      298,
    );
    expect(
      productionNarrationBudget(112, "en", 8, {
        ...planning,
        trailingPause: true,
      }),
    ).toEqual({ targetWords: 297, minWords: 268, maxWords: 326 });
  });

  it("preserves exact planned scene totals and the measured speech estimate", () => {
    expect(estimateNarrationSeconds(63, "en", planning) + 0.5).toBeCloseTo(
      23.80093656716418,
    );
    const durations = plannedSceneDurations(
      112,
      "en",
      [38, 40, 35, 36, 39, 38, 35, 37],
      {
        ...planning,
        trailingPause: true,
      },
    );
    expect(durations.reduce((sum, value) => sum + value, 0)).toBeCloseTo(112);
    expect(durations.every((value) => value >= 1)).toBe(true);
  });
});
