import { describe, expect, it } from "vitest";
import { interactionAt } from "./editorial-interaction.ts";
import { interactionClock } from "./editorial-interaction-clock.ts";
import { composedCharacterMotion } from "./composed-character-motion.ts";
import { editorialPerformance } from "./editorial-performance.ts";
describe("measured performance recovery", () => {
  it.each(["typing", "writing"] as const)(
    "returns both hands to rest after %s",
    (kind) => {
      for (const sign of [-1, 1]) {
        const start = interactionAt(kind, sign, 0, true);
        const end = interactionAt(kind, sign, 6, true);
        expect(end.arm.end).toEqual(start.arm.end);
        expect(end.other.end).toEqual(start.other.end);
        expect(end.lean).toBeCloseTo(0);
        expect(interactionAt(kind, sign, 3, true).arm.end).not.toEqual(
          start.arm.end,
        );
      }
    },
  );
  it.each([24, 30, 60])("shares walking and head timing at %i fps", (fps) => {
    const frames = fps * 10;
    const clock = (f: number) =>
      interactionClock(f, fps, frames, 8 * fps, 9 * fps) * fps;
    expect(clock(0)).toBe(0);
    expect(clock(frames - 1)).toBe(6 * fps);
    const last = composedCharacterMotion(
      "walking",
      clock(frames - 1),
      fps,
      true,
    );
    expect(last.travel).toBe(
      composedCharacterMotion("walking", 6 * fps, fps, true).travel,
    );
    expect(
      editorialPerformance({
        frame: clock(frames - 1),
        fps,
        walking: true,
        phone: false,
        coordinated: true,
        returned: false,
      }).headTilt,
    ).toBe(0);
  });
});
