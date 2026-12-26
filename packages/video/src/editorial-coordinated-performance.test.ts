import { describe, expect, it } from "vitest";
import { interactionPerformance } from "./editorial-coordinated-performance.ts";
describe("coordinated interaction gaze", () => {
  it("mirrors head tilt while retaining local gaze", () => {
    const a = interactionPerformance([105, -145], 1, 2);
    const b = interactionPerformance([-105, -145], -1, 2);
    expect(a.gaze).toEqual(b.gaze);
    expect(a.tilt).toBe(-b.tilt);
    expect(a.gaze.y).toBeGreaterThan(0);
  });
  it("eases from neutral and bounds gaze", () => {
    expect(interactionPerformance([105, -145], 1, 0).gaze).toEqual({
      x: 2,
      y: 0,
    });
    const a = interactionPerformance([1000, 1000], 1, 2);
    expect(a.gaze.x).toBeLessThanOrEqual(4);
    expect(a.gaze.y).toBeLessThanOrEqual(3);
    expect(Math.abs(a.tilt)).toBeLessThanOrEqual(9);
  });
});
