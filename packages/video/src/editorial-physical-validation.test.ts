import { describe, expect, it } from "vitest";
import {
  inspectLimb,
  inspectPhysicalFrame,
} from "./editorial-physical-validation.ts";
import { jointPath } from "./composed-character-motion.ts";
describe("physical diagnostics", () => {
  it("detects invalid and distorted geometry", () => {
    expect(inspectLimb("MNaN 0 L1 0 L2 0", 1, 1, "arm")[0]?.code).toBe(
      "INVALID_GEOMETRY",
    );
    expect(inspectLimb("M0 0 L2 0 L3 0", 1, 1, "arm")[0]?.code).toBe(
      "LIMB_LENGTH_MISMATCH",
    );
    expect(
      inspectLimb(
        jointPath([0, 0], [1, 0], 61.5, 61.5, 1).path,
        61.5,
        61.5,
        "leftLeg",
      ).map((w) => w.code),
    ).toContain("POSSIBLE_EXCESSIVE_KNEE_BEND");
  });
  it("samples existing interaction and posture geometry without changing it", () => {
    for (const facing of ["left", "right"] as const)
      for (const interaction of [
        "reading",
        "typing",
        "drinking",
        "writing",
        "phone",
        "pickup",
      ] as const)
        for (let frame = 0; frame < 240; frame++) {
          const warnings = inspectPhysicalFrame({
            activity: "resting",
            facing,
            posture: "reaching",
            interaction,
            frame,
            fps: 30,
            cutFrame: 80,
          });
          expect(
            warnings.filter(
              (w) =>
                w.code === "INVALID_GEOMETRY" ||
                w.code === "LIMB_LENGTH_MISMATCH",
            ),
          ).toEqual([]);
        }
  });
});
