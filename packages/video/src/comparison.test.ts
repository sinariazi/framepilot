import { describe, expect, it } from "vitest";
import {
  COMPARISON_SYMBOLS,
  SceneSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import { comparisonGraph, comparisonLayout } from "./ComparisonScene.tsx";
import { fitText } from "./layout.ts";
import { validateRenderManifest } from "./contracts.ts";
import fixture from "../../../examples/registry/comparison.json";

const scene = fixture.manifest.scenes[0]!.scene;
describe("qualitative comparisons", () => {
  it("accepts strict comparison fixtures", () => {
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(validateRenderManifest(fixture.manifest).scenes[0]?.scene).toEqual(
      scene,
    );
  });
  it.each([
    { title: " " },
    { title: "W".repeat(81) },
    { animation: "walk" },
    { left: { ...scene.props.left, symbol: "external-svg" } },
    { right: { ...scene.props.right, detail: "W".repeat(81) } },
    { left: { ...scene.props.left, label: "A\nB" } },
    { values: [1, 2] },
  ])("rejects malformed or arbitrary comparison properties", (patch) => {
    expect(
      SceneSchema.safeParse({ ...scene, props: { ...scene.props, ...patch } })
        .success,
    ).toBe(false);
  });
  it.each(COMPARISON_SYMBOLS)(
    "provides bounded deterministic %s geometry",
    (symbol) => {
      const graph = comparisonGraph(symbol);
      expect(comparisonGraph(symbol)).toEqual(graph);
      for (const node of graph.nodes) {
        expect(node.x - 15).toBeGreaterThanOrEqual(0);
        expect(node.x + 15).toBeLessThanOrEqual(300);
        expect(node.y - 15).toBeGreaterThanOrEqual(0);
        expect(node.y + 15).toBeLessThanOrEqual(180);
      }
      for (const [a, b] of graph.edges) {
        expect(a).not.toBe(b);
        expect(graph.nodes[a]).toBeDefined();
        expect(graph.nodes[b]).toBeDefined();
      }
    },
  );
  it("distinguishes hub, peer, linear and cyclic structures", () => {
    expect(
      new Set(
        COMPARISON_SYMBOLS.map((symbol) =>
          JSON.stringify(comparisonGraph(symbol)),
        ),
      ).size,
    ).toBe(4);
  });
  const formats: VideoFormat[] = [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ];
  it.each(formats)("fits maximum text and non-overlapping panels", (format) => {
    const l = comparisonLayout(format);
    if (l.portrait) {
      expect(l.titleHeight + 2 * l.gap + 2 * l.panelHeight).toBeLessThanOrEqual(
        l.height,
      );
      expect(l.panelWidth).toBe(l.width);
    } else {
      expect(2 * l.panelWidth + l.gap).toBeLessThanOrEqual(l.width);
      expect(l.titleHeight + l.gap + l.panelHeight).toBe(l.height);
    }
    expect(
      l.labelHeight + l.detailHeight + l.symbolHeight + 2 * l.padding,
    ).toBe(l.panelHeight);
    expect(
      fitText("W".repeat(80), l.width, l.titleHeight, 72, 1.12),
    ).toBeGreaterThanOrEqual(24);
    expect(
      fitText("W".repeat(40), l.innerWidth, l.labelHeight, 54, 1.12),
    ).toBeGreaterThanOrEqual(24);
    expect(
      fitText("W".repeat(80), l.innerWidth, l.detailHeight, 42, 1.18),
    ).toBeGreaterThanOrEqual(24);
  });
});
