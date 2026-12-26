import { describe, expect, it } from "vitest";
import {
  composedCharacterMotion,
  jointPath,
} from "./composed-character-motion.ts";
describe("composed character motion", () => {
  it("clamps unreachable joints", () => {
    const p = jointPath([0, 0], [1000, 0], 65, 65, 1);
    expect(Math.hypot(...p.end)).toBeLessThan(130);
  });
  it("stops travelling after two strides", () => {
    expect(composedCharacterMotion("walking", 90, 30)).toEqual(
      composedCharacterMotion("walking", 90, 30),
    );
    expect(composedCharacterMotion("walking", 90, 30).travel).toBe(
      composedCharacterMotion("walking", 180, 30).travel,
    );
  });
  it("keeps stationary feet on the ground", () => {
    for (const p of composedCharacterMotion("thinking", 30, 30).feet)
      expect(p[1]).toBeCloseTo(0);
  });
  for (const activity of [
    "walking",
    "cooking",
    "writing",
    "phone",
    "thinking",
  ] as const)
    it(`produces finite deterministic ${activity} motion`, () => {
      for (let f = 0; f < 120; f++) {
        const p = composedCharacterMotion(activity, f, 30);
        expect(JSON.stringify(p)).not.toMatch(/NaN|Infinity|null/);
        expect(p).toEqual(composedCharacterMotion(activity, f, 30));
      }
    });
});

describe("composed locomotion stability", () => {
  it("holds the final body position after walking", () => {
    const stopped = composedCharacterMotion("walking", 72, 30);
    for (let frame = 73; frame < 300; frame++) {
      const current = composedCharacterMotion("walking", frame, 30);
      expect(current.travel).toBeCloseTo(stopped.travel);
      expect(current.feet).toEqual(stopped.feet);
      expect(current.bob).toBeCloseTo(0);
    }
  });

  it("maintains fixed leg segment lengths", () => {
    for (let frame = 0; frame < 150; frame++) {
      const pose = composedCharacterMotion("walking", frame, 30);
      for (const path of [pose.leftLeg, pose.rightLeg]) {
        const points = path
          .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!
          .map(Number);

        expect(points).toHaveLength(6);

        expect(
          Math.hypot(points[2]! - points[0]!, points[3]! - points[1]!),
        ).toBeCloseTo(61.5, 5);

        expect(
          Math.hypot(points[4]! - points[2]!, points[5]! - points[3]!),
        ).toBeCloseTo(61.5, 5);
      }
    }
  });

  it("settles into a neutral standing position", () => {
    const pose = composedCharacterMotion("walking", 120, 30);
    for (const foot of pose.feet) {
      // Allow the IK solver's 0.001-unit reach margin.
      expect(Math.abs(foot[1])).toBeLessThanOrEqual(0.00101);
    }
  });
});

describe("coordinated editorial interactions", () => {
  it("keeps the thinking elbow outside the shoulder", () => {
    const pose = composedCharacterMotion("thinking", 30, 30, true);
    const points = pose.rightArm
      .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!
      .map(Number);
    expect(points[2]!).toBeGreaterThan(48);
    expect(points[3]!).toBeGreaterThan(-263);
  });
  it("derives phone and utensil anchors from the solved hands", () => {
    const pose = composedCharacterMotion("phone", 30, 30, true);
    expect(pose.phoneCenter[0]).toBeCloseTo((pose.left[0] + pose.right[0]) / 2);
    expect(pose.utensilTip[0]).toBeCloseTo(pose.right[0] - 12);
  });
});

describe("coordinated editorial direction", () => {
  it("continues walking beyond the legacy stop and settles at six seconds", () => {
    const early = composedCharacterMotion("walking", 72, 30, true);
    const later = composedCharacterMotion("walking", 150, 30, true);
    expect(later.travel).toBeGreaterThan(early.travel);
    expect(
      composedCharacterMotion("walking", 240, 30, true).travel,
    ).toBeCloseTo(composedCharacterMotion("walking", 180, 30, true).travel);
  });
});

describe("editorial pose integrity", () => {
  it("keeps the thinking elbow below the shoulder and outside the torso", () => {
    const pose = composedCharacterMotion("thinking", 0, 30, true);
    const points = pose.rightArm
      .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!
      .map(Number);
    expect(points[2]!).toBeGreaterThan(48);
    expect(points[3]!).toBeGreaterThan(-224);
  });
});

describe("coordinated walking ground contact", () => {
  it("keeps a supporting foot on the floor without penetration", () => {
    for (const fps of [24, 30, 60]) {
      for (let frame = 0; frame < 8 * fps; frame++) {
        const pose = composedCharacterMotion("walking", frame, fps, true);
        const heights = pose.feet.map((foot) => foot[1] + pose.bob);
        expect(Math.max(...heights)).toBeGreaterThanOrEqual(-0.002);
        expect(Math.max(...heights)).toBeLessThanOrEqual(0.002);
        for (const path of [pose.leftLeg, pose.rightLeg]) {
          const points = path
            .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!
            .map(Number);
          expect(
            Math.hypot(points[2]! - points[0]!, points[3]! - points[1]!),
          ).toBeCloseTo(61.5, 5);
          expect(
            Math.hypot(points[4]! - points[2]!, points[5]! - points[3]!),
          ).toBeCloseTo(61.5, 5);
        }
      }
    }
  });
});
