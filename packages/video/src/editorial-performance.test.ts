import { describe, expect, it } from "vitest";
import { editorialPerformance } from "./editorial-performance.ts";
const base = {
  frame: 30,
  fps: 30,
  walking: true,
  phone: false,
  coordinated: true,
  returned: false,
};
describe("shared editorial performance", () => {
  it("preserves legacy performance", () =>
    expect(editorialPerformance({ ...base, coordinated: false })).toEqual({
      headTilt: 0,
      headWidth: 1,
      phoneDetail: false,
    }));
  it("transforms the complete head and settles after walking", () => {
    expect(editorialPerformance(base).headWidth).toBeCloseTo(0.92);
    expect(editorialPerformance({ ...base, frame: 180 }).headWidth).toBe(1);
  });
  it("reveals phone detail at the measured action and removes it on return", () => {
    const input = { ...base, walking: false, phone: true, cutFrame: 60 };
    expect(editorialPerformance(input).phoneDetail).toBe(false);
    expect(editorialPerformance({ ...input, frame: 60 }).phoneDetail).toBe(
      true,
    );
    expect(
      editorialPerformance({ ...input, frame: 90, returned: true }).phoneDetail,
    ).toBe(false);
  });
});
