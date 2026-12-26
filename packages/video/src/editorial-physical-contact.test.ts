import { describe, expect, it } from "vitest";
import { stagedPosture } from "./editorial-staged-posture.ts";
describe("physical staging anchors", () => {
  it("aligns seated hips and feet with furniture and floor", () => {
    for (const facing of ["left", "right"] as const) {
      const pose = stagedPosture("sitting", facing, 0, 30)!;
      expect(435 + pose.rig.bob - 123).toBe(337);
      for (const foot of pose.feet)
        expect(435 + pose.rig.bob + foot[1]).toBeCloseTo(435);
    }
  });
  it("reaches the shelf target at the end of the approach", () => {
    for (const facing of ["left", "right"] as const) {
      const pose = stagedPosture("reaching", facing, 30, 30)!;
      const hand = facing === "left" ? pose.rig.left : pose.rig.right;
      expect(Math.abs(hand[0])).toBeCloseTo(158);
      expect(435 + hand[1]).toBeCloseTo(203);
    }
  });
});
