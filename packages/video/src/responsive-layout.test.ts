import { describe, expect, it } from "vitest";
import type { VideoFormat } from "@framepilot/schemas";
import {
  chartViewport,
  chartAxisLines,
  CHART_AXIS_FONT_SIZE,
  CHART_AXIS_LINE_HEIGHT,
  figureViewport,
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

describe("visual review regression", () => {
  it.each(formats)(
    "reserves disclosure space below long axis labels",
    (format) => {
      const label = "W".repeat(80);
      const original = chartViewport(format, label, label);
      const { width, height, plot } = chartViewport(format, label, label, true);
      expect(plot.height).toBe(original.plot.height - 34);
      expect(
        plot.y +
          plot.height +
          58 +
          (chartAxisLines(label, width - 40).length - 1) *
            CHART_AXIS_LINE_HEIGHT,
      ).toBeLessThan(height - 29);
      expect(plot.height).toBeGreaterThan(100);
    },
  );
  it.each(formats)(
    "wraps long chart axis descriptions without reducing font size or clipping",
    (format) => {
      const label = "Measured value ".repeat(6).slice(0, 80).trim();
      const { width, height, plot } = chartViewport(format, label, label);
      const lines = chartAxisLines(label, width - 40);
      expect(lines.join(" ")).toBe(label);
      expect(CHART_AXIS_FONT_SIZE).toBe(20);
      expect(lines.length).toBeGreaterThan(1);
      expect(20 + (lines.length - 1) * CHART_AXIS_LINE_HEIGHT).toBeLessThan(
        plot.y,
      );
      expect(
        plot.y + plot.height + 58 + (lines.length - 1) * CHART_AXIS_LINE_HEIGHT,
      ).toBeLessThan(height);
      expect(plot.height).toBeGreaterThan(100);
    },
  );
  it("wraps unbroken labels without losing characters", () => {
    const label = "W".repeat(80);
    expect(chartAxisLines(label, 580).join("")).toBe(label);
  });
  it("uses a tighter portrait character viewport while preserving walking bounds", () => {
    const portrait = figureViewport(formats[1]!);
    const landscape = figureViewport(formats[0]!);
    expect(portrait.width).toBeLessThan(landscape.width);
    expect(portrait.x).toBeLessThan(88);
    expect(portrait.x + portrait.width).toBeGreaterThan(412);
    expect(portrait.y + portrait.height).toBeGreaterThan(425);
  });
});
