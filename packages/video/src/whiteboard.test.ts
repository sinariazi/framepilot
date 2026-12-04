import { describe, expect, it } from "vitest";
import {
  SceneSchema,
  WHITEBOARD_SYMBOLS,
  type VideoFormat,
} from "@framepilot/schemas";
import {
  whiteboardLayout,
  whiteboardPaths,
  whiteboardProgress,
} from "./WhiteboardScene.tsx";
import { fitText } from "./layout.ts";
import { validateRenderManifest } from "./contracts.ts";
import fixture from "../../../examples/registry/whiteboard.json";
const scene = fixture.manifest.scenes[0]!.scene;
describe("whiteboard scenes", () => {
  it("accepts the strict fixture and manifest", () => {
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(validateRenderManifest(fixture.manifest).scenes[0]?.scene).toEqual(
      scene,
    );
  });
  it.each([
    { title: " " },
    { title: "W".repeat(81) },
    { steps: [] },
    { steps: [scene.props.steps[0]] },
    { steps: Array.from({ length: 5 }, () => scene.props.steps[0]) },
    {
      steps: [{ label: "W".repeat(49), symbol: "idea" }, scene.props.steps[0]],
    },
    { steps: [{ label: "A", symbol: "custom-path" }, scene.props.steps[0]] },
    {
      steps: [
        { label: "A", symbol: "idea", path: "M0 0" },
        scene.props.steps[0],
      ],
    },
    { animation: "walk" },
  ])("rejects malformed or arbitrary drawing data", (patch) => {
    expect(
      SceneSchema.safeParse({ ...scene, props: { ...scene.props, ...patch } })
        .success,
    ).toBe(false);
  });
  it.each(WHITEBOARD_SYMBOLS)(
    "uses distinct fixed %s pen strokes",
    (symbol) => {
      expect(whiteboardPaths[symbol].length).toBeGreaterThan(1);
      expect(
        whiteboardPaths[symbol].every((path) => path.startsWith("M")),
      ).toBe(true);
      expect(
        new Set(
          WHITEBOARD_SYMBOLS.map((s) => JSON.stringify(whiteboardPaths[s])),
        ).size,
      ).toBe(4);
    },
  );
  it("allocates drawing time in order, holds the end and handles short scenes", () => {
    expect(whiteboardProgress(0, 60, 30, 0, 4)).toBe(0);
    expect(whiteboardProgress(6, 60, 30, 0, 4)).toBe(0.5);
    expect(whiteboardProgress(6, 60, 30, 1, 4)).toBe(0);
    expect(whiteboardProgress(12, 60, 30, 0, 4)).toBe(1);
    for (const duration of [1, 2, 60, 600])
      for (let index = 0; index < 4; index++) {
        expect(whiteboardProgress(duration - 1, duration, 30, index, 4)).toBe(
          1,
        );
        expect(
          whiteboardProgress(
            Math.min(duration - 1, 180),
            duration,
            30,
            index,
            4,
          ),
        ).toBe(1);
      }
    expect(whiteboardProgress(24, 60, 30, 1, 4)).toBe(1);
    expect(whiteboardProgress(48, 120, 60, 1, 4)).toBe(1);
  });
  const formats: VideoFormat[] = [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ];
  it.each(formats)("fits two to four steps and maximum text", (format) => {
    for (const count of [2, 3, 4]) {
      const l = whiteboardLayout(format, count);
      if (l.portrait) {
        expect(count * l.cellHeight + (count - 1) * l.gap).toBeLessThanOrEqual(
          l.bodyHeight,
        );
        expect(l.iconWidth + l.padding + l.labelWidth).toBe(l.innerWidth);
      } else {
        expect(count * l.cellWidth + (count - 1) * l.gap).toBeLessThanOrEqual(
          l.width,
        );
        expect(l.iconHeight + l.padding + l.labelHeight).toBe(l.innerHeight);
      }
      expect(
        fitText("W".repeat(80), l.width, l.titleHeight, 68, 1.12),
      ).toBeGreaterThanOrEqual(24);
      expect(
        fitText("W".repeat(48), l.labelWidth, l.labelHeight - 36, 48, 1.18),
      ).toBeGreaterThanOrEqual(24);
    }
  });
});
