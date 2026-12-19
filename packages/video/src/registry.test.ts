import { describe, expect, it } from "vitest";
import { VideoManifestSchema } from "@framepilot/schemas";
import type { Scene } from "@framepilot/schemas";
import typography from "../../../examples/registry/typography.json";
import stick from "../../../examples/registry/stick-figure.json";
import diagram from "../../../examples/registry/diagram.json";
import line from "../../../examples/registry/line-chart.json";
import bar from "../../../examples/registry/bar-chart.json";
import comparison from "../../../examples/registry/comparison.json";
import whiteboard from "../../../examples/registry/whiteboard.json";
import quote from "../../../examples/registry/quote.json";
import { animationRegistry, SceneView } from "./registry.tsx";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { validateRenderManifest } from "./contracts.ts";
import {
  chartDomain,
  chartY,
  edgeEndpoints,
  graphLayout,
  stagedProgress,
  visibleLine,
  walkPhase,
} from "./geometry.ts";
import { actionArms } from "./FigureActionProps.tsx";
import { figureGeometry } from "./StickFigureScene.tsx";

const fixtures = [
  typography,
  stick,
  diagram,
  line,
  bar,
  comparison,
  whiteboard,
  quote,
];
describe("animation registry", () => {
  it("registers every supported scene type", () => {
    expect(Object.keys(animationRegistry).sort()).toEqual([
      "artwork-sequence",
      "bar-chart",
      "comparison",
      "diagram",
      "illustrated-composition",
      "line-chart",
      "quote",
      "stick-figure",
      "typography",
      "whiteboard",
    ]);
  });
  it.each(fixtures)("accepts a standalone fixture", (fixture) => {
    const result = validateRenderManifest(fixture.manifest);
    expect(VideoManifestSchema.safeParse(result).success).toBe(true);
    expect(result.scenes).toHaveLength(1);
    expect(result.scenes[0]?.startFrame).toBe(0);
    expect(result.scenes[0]?.durationInFrames).toBe(60);
  });
  it("renders a reusable illustrated composition through the production registry", () => {
    const manifest = validateRenderManifest(typography.manifest);
    const entry = manifest.scenes[0]!;
    const scene = {
      id: entry.scene.id,
      type: "illustrated-composition" as const,
      narration: entry.scene.narration,
      estimatedDurationSec: entry.scene.estimatedDurationSec,
      props: {
        version: 1 as const,
        packVersion: 1 as const,
        title: "Attention and time",
        layout: "character-story" as const,
        objects: [
          {
            id: "person",
            kind: "person" as const,
            label: "Person",
            appearance: {
              kind: "person" as const,
              expression: "confused" as const,
              pose: "thinking" as const,
            },
          },
          { id: "clock", kind: "clock" as const, label: "Time" },
        ],
        relationships: [{ from: "person", to: "clock" }],
      },
    };
    const accepted = validateRenderManifest({
      ...manifest,
      scenes: [{ ...entry, scene }],
    });
    const markup = renderToStaticMarkup(
      createElement(SceneView, {
        scene: accepted.scenes[0]!.scene,
        theme: accepted.theme,
        format: accepted.format,
        durationInFrames: entry.durationInFrames,
        seed: accepted.seed,
      }),
    );
    expect(markup).toContain('data-illustrated-composition="1"');
    expect(markup).toContain('data-illustrated-object="person"');
    expect(markup).toContain('data-illustrated-object="clock"');
    expect(markup).toContain("Attention and time");
  });
  it("keeps illustration bindings behind the existing renderer capability gate", () => {
    const value = VideoManifestSchema.parse(typography.manifest);
    value.assets.push({
      schemaVersion: 1,
      id: "image-1",
      sha256: "a".repeat(64),
      sizeBytes: 1024,
      createdAt: "2026-12-03T12:19:47Z",
      kind: "image",
      mimeType: "image/png",
      width: 512,
      height: 512,
      provenance: {
        source: "generated",
        provider: "comfyui",
        license: "Fixture only",
      },
    });
    value.scenes[0]!.assetIds = ["image-1"];
    value.scenes[0]!.illustration = { assetId: "image-1", fit: "contain" };
    expect(VideoManifestSchema.safeParse(value).success).toBe(true);
    expect(() => validateRenderManifest(value)).toThrow("asset-free");
  });
  it("rejects unsupported scene types and arbitrary props at the render boundary", () => {
    const manifest = structuredClone(typography.manifest);
    expect(() =>
      validateRenderManifest({
        ...manifest,
        scenes: [
          {
            ...manifest.scenes[0],
            scene: { ...manifest.scenes[0]!.scene, type: "jsx" },
          },
        ],
      }),
    ).toThrow("Invalid render manifest");
    expect(() =>
      validateRenderManifest({
        ...manifest,
        scenes: [
          {
            ...manifest.scenes[0],
            scene: {
              ...manifest.scenes[0]!.scene,
              props: { ...manifest.scenes[0]!.scene.props, code: "alert(1)" },
            },
          },
        ],
      }),
    ).toThrow("Invalid render manifest");
  });
  it("rejects mismatched chart animation", () => {
    const entry = bar.manifest.scenes[0]!;
    expect(() =>
      validateRenderManifest({
        ...bar.manifest,
        scenes: [
          {
            ...entry,
            scene: {
              ...entry.scene,
              props: { ...entry.scene.props, animation: "draw-line" },
            },
          },
        ],
      }),
    ).toThrow("Invalid render manifest");
  });
  it.each(["horizontal", "vertical", "radial"] as const)(
    "keeps %s graph boxes within bounds",
    (layout) => {
      for (const count of [1, 2, 5, 12]) {
        const result = graphLayout(
          Array.from({ length: count }, (_, i) => String(i)),
          layout,
          600,
          420,
        );
        expect(result).toHaveLength(count);
        for (const node of result) {
          expect(node.x - node.width / 2).toBeGreaterThanOrEqual(0);
          expect(node.y - node.height / 2).toBeGreaterThanOrEqual(0);
          expect(node.x + node.width / 2).toBeLessThanOrEqual(600);
          expect(node.y + node.height / 2).toBeLessThanOrEqual(420);
        }
      }
    },
  );
  it("connects box boundaries rather than centers", () => {
    expect(
      edgeEndpoints(
        { id: "a", x: 50, y: 50, width: 20, height: 20 },
        { id: "b", x: 150, y: 50, width: 20, height: 20 },
      ),
    ).toEqual({ from: { x: 60, y: 50 }, to: { x: 140, y: 50 } });
  });
  it("includes zero and handles negative and constant chart values", () => {
    expect(chartDomain([-4, 6])).toEqual({ min: -4, max: 6 });
    expect(chartDomain([0, 0])).toEqual({ min: 0, max: 1 });
    expect(chartDomain([-7, -7])).toEqual({ min: -7, max: 0 });
    expect(chartY(0, { min: -4, max: 6 }, 0, 100)).toBe(60);
  });
  it("draws line prefixes deterministically", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 20, y: 10 },
    ];
    expect(visibleLine(points, 0)).toEqual([points[0]]);
    expect(visibleLine(points, 0.25)).toEqual([points[0], { x: 5, y: 10 }]);
    expect(visibleLine(points, 1)).toEqual(points);
  });
  it("staggered entrance completes within even very short scenes", () => {
    for (const duration of [1, 2, 60])
      for (let i = 0; i < 12; i++)
        expect(stagedProgress(duration - 1, duration, i, 12, 30)).toBe(1);
  });
  it("provides deterministic distinct trusted action poses and typing motion", () => {
    const reading = actionArms("reading", 150, 0, 30);
    const watering = actionArms("watering", 160, 0, 30);
    const computer = actionArms("computer-work", 150, 0, 30);
    expect(reading).not.toEqual(watering);
    expect(computer).not.toEqual(reading);
    expect(actionArms("computer-work", 150, 0, 30)).toEqual(computer);
    expect(actionArms("computer-work", 150, 3, 30)).not.toEqual(computer);
  });
  it("supports all five poses and stable movement", () => {
    const poses: Extract<Scene, { type: "stick-figure" }>["props"]["pose"][] = [
      "standing",
      "sitting",
      "thinking",
      "pointing",
      "walking",
    ];
    const geometries = poses.map((pose) =>
      figureGeometry(pose, "idle", 10, 30),
    );
    expect(geometries[1]?.seated).toBe(true);
    expect(
      new Set(geometries.map((geometry) => JSON.stringify(geometry))).size,
    ).toBe(5);
    expect(figureGeometry("walking", "walk", 4, 30)).toEqual(
      figureGeometry("walking", "walk", 4, 30),
    );
    expect(figureGeometry("walking", "walk", 4, 30)).not.toEqual(
      figureGeometry("walking", "walk", 8, 30),
    );
    expect(Math.abs(walkPhase(200, 30))).toBeLessThanOrEqual(1);
  });
});
