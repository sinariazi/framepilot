import { describe, expect, it } from "vitest";
import { SceneSchema, type VideoFormat } from "@framepilot/schemas";
import { presentationLayout } from "./PresentationStage.tsx";
import { fitText } from "./layout.ts";
import { stagedProgress } from "./geometry.ts";
import { validateRenderManifest } from "./contracts.ts";
import fixture from "../../../examples/registry/stick-figure.json";

const presentation = {
  title: "A useful explanation",
  points: ["Start small", "Repeat"],
};
const scene = {
  ...fixture.manifest.scenes[0]!.scene,
  props: {
    ...fixture.manifest.scenes[0]!.scene.props,
    action: "presenting",
    pose: "standing",
    animation: "idle",
    presentation,
  },
};

describe("presentation board", () => {
  it("validates the new optional board and preserves old manifests", () => {
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(validateRenderManifest(fixture.manifest)).toEqual(fixture.manifest);
    const value = structuredClone(fixture.manifest);
    expect(
      validateRenderManifest({
        ...value,
        scenes: [{ ...value.scenes[0], scene }],
      }).scenes[0]?.scene,
    ).toEqual(scene);
  });
  it.each([
    { title: " ", points: ["A"] },
    { title: "Title", points: [] },
    { title: "Title", points: ["A", "B", "C", "D"] },
    { title: "Title", points: ["W".repeat(65)] },
    { title: "Title", points: ["A\nB"] },
    { title: "Title", points: ["A"], code: "arbitrary" },
  ])("rejects malformed boards", (board) => {
    expect(
      SceneSchema.safeParse({
        ...scene,
        props: { ...scene.props, presentation: board },
      }).success,
    ).toBe(false);
  });
  it("requires the presenting action", () => {
    for (const action of [undefined, "waving", "watering"]) {
      expect(
        SceneSchema.safeParse({
          ...scene,
          props: { ...scene.props, action },
        }).success,
      ).toBe(false);
    }
  });
  const formats: VideoFormat[] = [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ];
  it.each(formats)(
    "fits the stage and worst-case text in both formats",
    (format) => {
      for (const count of [1, 2, 3]) {
        const l = presentationLayout(format, count);
        if (l.portrait) {
          expect(l.figureHeight + l.gap + l.boardHeight).toBe(l.height);
          expect(l.figureWidth).toBe(l.width);
        } else {
          expect(l.figureWidth + l.gap + l.boardWidth).toBe(l.width);
          expect(l.figureHeight).toBe(l.height);
        }
        expect(
          2 * l.padding + l.titleHeight + count * (l.rowGap + l.rowHeight),
        ).toBeLessThanOrEqual(l.boardHeight);
        expect(
          fitText("W".repeat(80), l.innerWidth, l.titleHeight, 72, 1.12),
        ).toBeGreaterThanOrEqual(24);
        expect(
          fitText("W".repeat(64), l.textWidth, l.rowHeight - 8, 52, 1.18),
        ).toBeGreaterThanOrEqual(24);
      }
    },
  );
  it("reveals points in order and completes even in short scenes", () => {
    expect(stagedProgress(10, 60, 0, 3, 30)).toBeGreaterThan(
      stagedProgress(10, 60, 2, 3, 30),
    );
    for (const duration of [1, 2, 60])
      for (let i = 0; i < 3; i++)
        expect(stagedProgress(duration - 1, duration, i, 3, 30)).toBe(1);
  });
});
