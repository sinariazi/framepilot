import { describe, expect, it } from "vitest";
import type { VideoFormat } from "@framepilot/schemas";
import {
  chartViewport,
  diagramViewport,
  fitText,
  safeBounds,
  sceneScale,
  subtitleLayout,
} from "./layout.ts";
import { graphLayout } from "./geometry.ts";

const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];
describe("responsive scene layout", () => {
  it.each(formats)(
    "reserves a separate caption band and preserves uniform scene scaling",
    (format) => {
      const band = subtitleLayout(format);
      expect(band.top + band.height + band.bottom).toBe(format.height);
      expect(band.side).toBeGreaterThan(0);
      expect(sceneScale(format, false)).toBe(1);
      expect(sceneScale(format, true) * format.height).toBeCloseTo(band.top);
      expect(
        fitText(
          "W".repeat(120),
          format.width - band.side * 2 - 48,
          band.height - 20,
          48,
          1.18,
        ),
      ).toBeGreaterThanOrEqual(20);
    },
  );
  it.each(formats)(
    "fits long typography and scene titles into their budgets",
    (format) => {
      const bounds = safeBounds(format);
      for (const [length, fraction] of [
        [140, 0.22],
        [200, 0.32],
      ] as const) {
        const size = fitText(
          "W".repeat(length),
          bounds.width,
          bounds.height * fraction,
          58,
        );
        expect(size).toBeGreaterThanOrEqual(20);
        expect(
          Math.ceil(
            length / Math.max(1, Math.floor(bounds.width / (size * 1.05))),
          ) *
            size *
            1.2,
        ).toBeLessThanOrEqual(bounds.height * fraction);
      }
    },
  );
  it("reduces type for long text and respects explicit line breaks", () => {
    expect(fitText("W".repeat(140), 300, 100, 50)).toBeLessThan(
      fitText("Short", 300, 100, 50),
    );
    expect(fitText("A\nB\nC", 300, 100, 50)).toBeLessThanOrEqual(27);
  });
  it("reflows horizontal diagrams into portrait vertical reading order", () => {
    const landscape = diagramViewport(formats[0]!, "horizontal");
    const portrait = diagramViewport(formats[1]!, "horizontal");
    expect(landscape.layout).toBe("horizontal");
    expect(portrait.layout).toBe("vertical");
    const nodes = graphLayout(
      ["a", "b", "c"],
      portrait.layout,
      portrait.width - 40,
      portrait.height - 40,
    );
    expect(nodes[0]!.x).toBe(nodes[1]!.x);
    expect(nodes[0]!.y).toBeLessThan(nodes[1]!.y);
  });
  it.each(formats)(
    "keeps chart plot and label margins within the viewport",
    (format) => {
      const { width, height, plot } = chartViewport(format);
      expect(plot.x).toBeGreaterThan(0);
      expect(plot.x + plot.width).toBeLessThan(width);
      expect(plot.y + plot.height + 27).toBeLessThan(height - 19);
    },
  );
});
