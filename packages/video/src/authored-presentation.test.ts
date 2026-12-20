import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChartVisual } from "./ChartScene.tsx";
import themeInput from "../../../examples/theme.json";
import { FormatSchema, SceneSchema, ThemeSchema } from "@framepilot/schemas";
import fixture from "../../../examples/composed-artwork-qualification.json";
import {
  authoredContentViewport,
  authoredViewBox,
  stateTableGeometry,
  evidencePanelGeometry,
} from "./authored-presentation.ts";
import { chartViewport, subtitleLayout } from "./layout.ts";

describe("authored presentation uses the actual caption-safe region", () => {
  for (const portrait of [true, false]) {
    const format = FormatSchema.parse({
      width: portrait ? 1080 : 1920,
      height: portrait ? 1920 : 1080,
      fps: 30,
    });
    it(
      "allocates full width and does not change the semantic format: " +
        format.width,
      () => {
        // Recreate the actual illustrative bar chart from the cache Short.
        const chartScene = SceneSchema.parse({
          id: "cache-chart",
          type: "bar-chart",
          estimatedDurationSec: 9,
          narration: "Four database reads versus one.",
          props: {
            title: "Four requests, fewer reads",
            xLabel: "Read strategy",
            yLabel: "Database reads",
            values: [4, 1],
            labels: ["No cache", "Cache"],
            provenance: "illustrative",
            animation: "grow-bars",
          },
        });
        if (chartScene.type !== "bar-chart") throw Error("Expected bar chart");
        const chartContent = authoredContentViewport(chartScene, format);
        expect(chartContent).toEqual({
          width: format.width,
          height: subtitleLayout(format).top,
        });
        expect(
          authoredContentViewport(
            {
              ...chartScene,
              props: { ...chartScene.props, provenance: undefined },
            },
            format,
          ),
        ).toBeUndefined();
        const chartMarkup = renderToStaticMarkup(
          createElement(ChartVisual, {
            scene: chartScene,
            theme: ThemeSchema.parse(themeInput),
            format,
            contentViewport: chartContent,
            durationInFrames: 270,
            frame: 269,
            seed: 42,
          }),
        );
        expect(chartMarkup).toContain("No cache");
        expect(chartMarkup).toContain("Database reads");
        expect(chartMarkup).toContain("Illustrative data");
        expect(chartMarkup).toContain('font-size="34"');
        for (const raw of fixture.scenes) {
          const scene = SceneSchema.parse(raw);
          const viewport = authoredContentViewport(scene, format)!;
          expect(viewport).toEqual({
            width: format.width,
            height: subtitleLayout(format).top,
          });
          const box = authoredViewBox(format, viewport);
          expect(
            Math.abs(box.h / box.w - viewport.height / viewport.width),
          ).toBeLessThan(0.002);
          if (scene.type === "diagram") {
            const legacy = { ...scene, actorArtwork: undefined };
            expect(authoredContentViewport(legacy, format)).toBeUndefined();
          }
          for (const count of [2, 3]) {
            const g = stateTableGeometry(box.w, box.h, count);
            expect(g.rowH).toBeGreaterThan(100);
            expect(g.y + 85 + count * g.rowH).toBeLessThanOrEqual(box.h - 110);
          }
          for (const count of [1, 2]) {
            const g = evidencePanelGeometry(box.w, box.h, count);
            expect(g.height).toBeGreaterThan(250);
            expect(
              g.y +
                (portrait ? count * g.height + (count - 1) * g.gap : g.height),
            ).toBeLessThanOrEqual(box.h - 100);
            expect(g.width).toBeGreaterThan(500);
          }
          const chart = chartViewport(
            format,
            "A".repeat(80),
            "B".repeat(80),
            true,
            viewport,
          );
          expect(chart.tickFont).toBeGreaterThan(15);
          expect(chart.plot.height).toBeGreaterThan(100);
          expect(chart.plot.y + chart.plot.height).toBeLessThan(chart.height);
        }
      },
    );
  }
});
