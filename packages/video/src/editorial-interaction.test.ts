import { describe, expect, it } from "vitest";
import { interactionAt } from "./editorial-interaction.ts";
describe("editorial interaction", () => {
  it("keeps held objects at the solved hand and returns them to the surface", () => {
    for (const sign of [-1, 1])
      for (const kind of ["reading", "drinking", "phone", "pickup"] as const) {
        for (let t = 1; t < 5; t += 0.1) {
          const p = interactionAt(kind, sign, t);
          expect(p.held).toBe(true);
          expect(p.object).toEqual(p.arm.end);
        }
        const p = interactionAt(kind, sign, 6);
        expect(p.held).toBe(false);
        expect(p.object).toEqual(p.target);
      }
  });
  it("leans toward the target and returns to neutral without moving the surface", () => {
    for (const sign of [-1, 1]) {
      for (const kind of [
        "reading",
        "typing",
        "drinking",
        "writing",
        "phone",
        "pickup",
      ] as const) {
        const start = interactionAt(kind, sign, 0);
        const active = interactionAt(kind, sign, 3);
        const end = interactionAt(kind, sign, 6);
        expect(Math.abs(start.lean)).toBe(0);
        expect(active.lean * sign).toBeGreaterThan(0);
        expect(active.headShift).toBeCloseTo(active.lean * 142);
        expect(Math.abs(end.lean)).toBe(0);
        expect(active.target).toEqual(start.target);
        expect(end.object).toEqual(start.target);
      }
    }
  });
  it("keeps typing and writing objects on the surface", () => {
    for (const kind of ["typing", "writing"] as const) {
      const p = interactionAt(kind, 1, 3);
      expect(p.fixed).toBe(true);
      expect(p.object).toEqual(p.target);
    }
  });
});
