import { describe, expect, it } from "vitest";
import {
  createRoughIllustration,
  illustrationSeed,
  ROUGH_ILLUSTRATION_VERSION,
} from "./rough-illustration";
import type { RoughIllustrationShape } from "./rough-illustration";

describe("versioned rough illustration adapter", () => {
  const shapes: RoughIllustrationShape[] = [
    {
      kind: "rectangle",
      x: 10,
      y: 20,
      width: 120,
      height: 80,
    },
    {
      kind: "ellipse",
      x: 80,
      y: 60,
      width: 100,
      height: 70,
    },
    {
      kind: "line",
      x1: 10,
      y1: 20,
      x2: 100,
      y2: 120,
    },
    {
      kind: "path",
      d: "M10 10 Q50 80 100 20 Z",
    },
  ];

  it("uses an explicit version", () => {
    expect(ROUGH_ILLUSTRATION_VERSION).toBe("rough-illustration-v1");
  });

  it("generates stable nonzero seeds", () => {
    const seed = illustrationSeed("scene-01:phone");

    expect(seed).toBeGreaterThan(0);
    expect(seed).toBeLessThan(2147483647);
    expect(illustrationSeed("scene-01:phone")).toBe(seed);
  });

  it("separates object identities", () => {
    expect(illustrationSeed("scene-01:phone")).not.toBe(
      illustrationSeed("scene-01:clock"),
    );
  });

  it.each(shapes)("produces deterministic $kind paths", (shape) => {
    const first = createRoughIllustration("stable-object", shape, {
      fill: "#BB6750",
    });

    const second = createRoughIllustration("stable-object", shape, {
      fill: "#BB6750",
    });

    expect(first.length).toBeGreaterThan(0);
    expect(second).toEqual(first);

    for (const path of first) {
      expect(path.d.length).toBeGreaterThan(0);
      expect(path.d).not.toMatch(/NaN|Infinity/);
    }
  });

  it("produces stable textured fills", () => {
    const options = {
      fill: "#BB6750",
      fillStyle: "hachure",
      hachureGap: 5,
    };

    const first = createRoughIllustration(
      "textured-object",
      shapes[0]!,
      options,
    );

    expect(first).toEqual(
      createRoughIllustration("textured-object", shapes[0]!, options),
    );
  });

  it("does not depend on drawing order", () => {
    const before = createRoughIllustration("stable-object", shapes[0]!);

    createRoughIllustration("another-object", shapes[1]!);

    expect(createRoughIllustration("stable-object", shapes[0]!)).toEqual(
      before,
    );
  });
});
