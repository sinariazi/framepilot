import { describe, expect, it } from "vitest";
import {
  editorialObjectBounds,
  fitEditorialPlacement,
  layoutEditorialObjects,
} from "./editorial-composition-layout.ts";

describe("shared editorial layout geometry", () => {
  for (const portrait of [false, true]) {
    const region = portrait
      ? { x: 24, y: 145, width: 627, height: 590 }
      : { x: 32, y: 100, width: 1136, height: 350 };
    for (const count of [2, 3, 4]) {
      it(`contains nonoverlapping overview and focus envelopes (${portrait}, ${count})`, () => {
        for (const focus of [
          null,
          ...Array.from({ length: count }, (_, i) => i),
        ]) {
          const input = { region, portrait, count, focus };
          const placements = layoutEditorialObjects(input);
          expect(placements).toHaveLength(count);
          expect(layoutEditorialObjects(input)).toEqual(placements);
          const bounds = placements.map(editorialObjectBounds);
          for (const box of bounds) {
            expect(box.x).toBeGreaterThanOrEqual(region.x);
            expect(box.y).toBeGreaterThanOrEqual(region.y);
            expect(box.x + box.width).toBeLessThanOrEqual(
              region.x + region.width,
            );
            expect(box.y + box.height).toBeLessThanOrEqual(
              region.y + region.height,
            );
          }
          for (const [i, a] of bounds.entries()) {
            for (const b of bounds.slice(i + 1)) {
              expect(
                a.x + a.width <= b.x ||
                  b.x + b.width <= a.x ||
                  a.y + a.height <= b.y ||
                  b.y + b.height <= a.y,
              ).toBe(true);
            }
          }
        }
      });
    }
  }

  it("preserves valid anchors and moves oversized placements into their region", () => {
    const region = { x: 0, y: 130, width: 675, height: 500 };
    const p = { x: 337.5, y: 320, scale: 0.94, labelWidth: 200 };
    expect(fitEditorialPlacement(p, region)).toEqual(p);
    const adjusted = fitEditorialPlacement({ ...p, y: 190 }, region);
    expect(adjusted.scale).toBe(p.scale);
    expect(adjusted.x).toBe(p.x);
    expect(editorialObjectBounds(adjusted).y).toBeGreaterThan(region.y);
  });

  it("rejects invalid regions, placements and rosters", () => {
    const region = { x: 0, y: 100, width: 675, height: 500 };
    expect(() =>
      fitEditorialPlacement(
        { x: 0, y: 0, scale: NaN, labelWidth: 200 },
        region,
      ),
    ).toThrow(/placement/);
    expect(() =>
      layoutEditorialObjects({ region, portrait: true, count: 5, focus: null }),
    ).toThrow(/roster/);
    expect(() =>
      layoutEditorialObjects({ region, portrait: false, count: 3, focus: 3 }),
    ).toThrow(/roster/);
    expect(() =>
      layoutEditorialObjects({
        region: { ...region, height: 10 },
        portrait: true,
        count: 2,
        focus: null,
      }),
    ).toThrow(/region/);
  });
});
