import { describe, expect, it } from "vitest";
import { composedCharacterMotion } from "./composed-character-motion.ts";
import { editorialCamera } from "./editorial-pose.ts";
describe("independent resting performance", () => {
  it("keeps feet planted and arms relaxed for the entire probe", () => {
    for (let frame = 0; frame < 240; frame++) {
      const rig = composedCharacterMotion("resting", frame, 30, true);
      expect(rig.travel).toBe(0);
      expect(Math.abs(rig.bob)).toBe(0);
      for (const foot of rig.feet)
        expect(Math.abs(foot[1])).toBeLessThan(0.00101);
      expect(rig.left[1]).toBeGreaterThan(-100);
      expect(rig.right[1]).toBeGreaterThan(-100);
    }
  });
  it("distinguishes medium framing from wide framing", () => {
    const c = editorialCamera("medium", 500, 562.5, false);
    expect(c.width).toBeLessThan(1000);
    expect(c.height).toBeGreaterThanOrEqual(480);
    expect(c.y - c.height / 2).toBeLessThan(40);
    expect(c.y + c.height / 2).toBeGreaterThan(450);
  });
});
