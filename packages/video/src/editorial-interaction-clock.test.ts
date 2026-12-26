import { describe, expect, it } from "vitest";
import { interactionClock } from "./editorial-interaction-clock.ts";
describe("duration-aware interaction clock", () => {
  it.each([24, 30, 60])("completes late interactions at %i fps", (fps) => {
    const frames = 10 * fps;
    const values = Array.from({ length: frames }, (_, frame) =>
      interactionClock(frame, fps, frames, 8 * fps, 9 * fps),
    );
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBe(6);
    expect(
      values.every(
        (v, i) =>
          Number.isFinite(v) &&
          v >= 0 &&
          v <= 6 &&
          (i === 0 || v >= values[i - 1]!),
      ),
    ).toBe(true);
    expect(
      interactionClock(8 * fps, fps, frames, 8 * fps, 9 * fps),
    ).toBeCloseTo(2);
  });
  it("completes a short scene", () =>
    expect(interactionClock(59, 30, 60, 30, 50)).toBe(6));
  it("handles a single frame without division by zero", () =>
    expect(interactionClock(0, 30, 1, 0, 1)).toBe(0));
});
