import { describe, expect, it } from "vitest";
import { stagedPosture } from "./editorial-staged-posture.ts";
describe("staged editorial posture", () => {
  it("preserves legacy postures", () => {
    expect(stagedPosture("standing", "front", 0, 30)).toBeUndefined();
    expect(stagedPosture("leaning", "left", 0, 30)).toBeUndefined();
  });
  it("closes sleeping eyes and bends seated legs", () => {
    expect(stagedPosture("sleeping", "left", 0, 30)?.rig.blink).toBe(true);
    expect(stagedPosture("sitting", "right", 0, 30)?.feet[1]?.[1]).toBeCloseTo(
      -25,
    );
  });
  it("reaches in either direction", () => {
    for (const facing of ["left", "right"] as const) {
      const a = stagedPosture("reaching", facing, 0, 30)!;
      const b = stagedPosture("reaching", facing, 30, 30)!;
      const hand = facing === "left" ? "left" : "right";
      expect(Math.abs(b.rig[hand][0])).toBeGreaterThan(
        Math.abs(a.rig[hand][0]),
      );
    }
  });
});
