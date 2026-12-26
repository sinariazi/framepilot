import { describe, it, expect } from "vitest";
import { editorialPose, editorialCamera } from "./editorial-pose.ts";
describe("authored editorial pose", () => {
  it("mirrors complete turned head", () => {
    expect(editorialPose("left", "standing").sign).toBe(-1);
    expect(editorialPose("right", "standing").sign).toBe(1);
  });
  it("keeps camera inside world", () => {
    for (const x of [-100, 500, 1100]) {
      const c = editorialCamera("tracking", x, 562.5, false);
      expect(c.x - c.width / 2).toBeGreaterThanOrEqual(-1e-8);
      expect(c.x + c.width / 2).toBeLessThanOrEqual(1000 + 1e-8);
    }
  });
  it("frames the full actor in portrait with output aspect preserved", () => {
    for (const camera of ["wide", "medium", "tracking"] as const) {
      const c = editorialCamera(camera, 500, 16000 / 9, true);
      expect(c.width / c.height).toBeCloseTo(9 / 16);
      expect(c.y - c.height / 2).toBeLessThan(40);
      expect(c.y + c.height / 2).toBeGreaterThan(450);
      expect(c.height).toBeLessThan(700);
    }
  });
  it("projects the body by orientation and mirrors leaning", () => {
    expect(editorialPose("front", "standing").bodyWidth).toBe(1);
    expect(editorialPose("left", "standing").bodyWidth).toBeLessThan(
      editorialPose("three-quarter-left", "standing").bodyWidth,
    );
    expect(editorialPose("left", "leaning").lean).toBe(
      -editorialPose("right", "leaning").lean,
    );
  });
});
