import { describe, expect, it } from "vitest";
import type { VideoManifest } from "@framepilot/schemas";
import { durationCorrectionPlan } from "./duration-correction";

function fixture(audioMs: number[], frames: number, words = 20) {
  return {
    id: "snapshot",
    format: { fps: 30 },
    durationInFrames: frames,
    scenes: audioMs.map((audioDurationMs, i) => ({
      audioDurationMs,
      scene: {
        id: "scene-" + i,
        narration: Array(words).fill("word").join(" "),
      },
    })),
  } as VideoManifest;
}
describe("measured correction planning", () => {
  it("does nothing within tolerance", () => {
    expect(durationCorrectionPlan(30, fixture([29000], 900), "en")).toBeNull();
  });
  it("expands a short 15-second video with measured overhead retained", () => {
    const plan = durationCorrectionPlan(15, fixture([6000, 6500], 387), "en")!;
    expect(plan.direction).toBe("expand");
    expect(plan.overheadSec).toBeCloseTo(0.4);
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.targetWords).toBeGreaterThan(20);
    expect(plan.estimatedWithinTolerance).toBe(true);
  });
  it("shortens a long 30-second video without changing every scene", () => {
    const plan = durationCorrectionPlan(
      30,
      fixture([20000, 17000], 1129),
      "en",
    )!;
    expect(plan.direction).toBe("shorten");
    expect(plan.corrections).toHaveLength(1);
    expect(plan.corrections[0]?.targetWords).toBeGreaterThanOrEqual(12);
    expect(plan.estimatedWithinTolerance).toBe(true);
  });
  it("plans across several scenes for a large 60-second deficit", () => {
    const plan = durationCorrectionPlan(
      60,
      fixture([10000, 11000, 11000, 11000], 1320),
      "en",
    )!;
    expect(plan.corrections.length).toBeGreaterThan(1);
    expect(plan.corrections.every((entry) => entry.targetWords <= 30)).toBe(
      true,
    );
    expect(plan.estimatedWithinTolerance).toBe(true);
  });
  it("exposes an unachievable target instead of exceeding the correction bound", () => {
    const plan = durationCorrectionPlan(60, fixture([5000], 150), "en")!;
    expect(plan.estimatedWithinTolerance).toBe(false);
    expect(plan.corrections[0]?.targetWords).toBe(30);
  });
  it("does not invent measured speech for incomplete audio", () => {
    expect(
      durationCorrectionPlan(30, fixture([0, 5000], 150), "en"),
    ).toBeNull();
  });
  it("never proposes deleting the only word in a scene", () => {
    const plan = durationCorrectionPlan(5, fixture([20000], 600, 1), "en")!;
    expect(plan.corrections).toEqual([]);
    expect(plan.estimatedWithinTolerance).toBe(false);
  });
});
