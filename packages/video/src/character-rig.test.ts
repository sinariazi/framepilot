import { describe, expect, it } from "vitest";
import { SceneSchema, type VideoFormat } from "@framepilot/schemas";
import { armPath, gestureRig, type GestureAction } from "./character-rig.ts";
import { actionArms } from "./FigureActionProps.tsx";
import { figureViewport } from "./layout.ts";

const actions: GestureAction[] = ["waving", "presenting"];
const formats: VideoFormat[] = [
  { width: 1920, height: 1080, fps: 30 },
  { width: 1080, height: 1920, fps: 30 },
];

describe("bounded character gesture rig", () => {
  it.each(actions)(
    "preserves deterministic frame-local %s geometry",
    (action) => {
      const first = gestureRig(action, 160, 0, 30);
      expect(gestureRig(action, 160, 0, 30)).toEqual(first);
      expect(gestureRig(action, 160, 5, 30)).not.toEqual(first);
      expect(gestureRig(action, 160, 30, 30)).toEqual(
        gestureRig(action, 160, 60, 60),
      );
      expect(actionArms(action, 160, 0, 30)).toEqual({
        leftArm: armPath(first.left),
        rightArm: armPath(first.right),
      });
    },
  );
  it.each(actions)(
    "keeps %s limb lengths and both orientation bounds",
    (action) => {
      for (const format of formats) {
        const bounds = figureViewport(format);
        for (let frame = 0; frame < 120; frame++) {
          const rig = gestureRig(action, 160, frame, format.fps);
          for (const [side, limb] of Object.entries(rig)) {
            const length = Math.hypot(
              limb.hand.x - limb.elbow.x,
              limb.hand.y - limb.elbow.y,
            );
            expect(length).toBeCloseTo(
              action === "presenting" ? 47 : side === "left" ? 39 : 52,
            );
            for (const point of [limb.shoulder, limb.elbow, limb.hand]) {
              expect(point.x - 9).toBeGreaterThan(bounds.x);
              expect(point.x + 9).toBeLessThan(bounds.x + bounds.width);
              expect(point.y - 9).toBeGreaterThan(bounds.y);
              expect(point.y + 9).toBeLessThan(bounds.y + bounds.height);
            }
          }
        }
      }
    },
  );
  it.each(actions)("accepts %s with existing scene contracts", (action) => {
    const scene = {
      id: "gesture",
      type: "stick-figure",
      estimatedDurationSec: 2,
      narration: "A simple gesture.",
      props: {
        character: "guide",
        pose: "standing",
        emotion: "happy",
        animation: "appear",
        action,
      },
    };
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(
      SceneSchema.safeParse({
        ...scene,
        props: { ...scene.props, pose: "sitting" },
      }).success,
    ).toBe(false);
  });
  it("distinguishes a raised greeting hand from an open presenting gesture", () => {
    const wave = gestureRig("waving", 160, 0, 30);
    const presentation = gestureRig("presenting", 160, 0, 30);
    expect(wave.right.hand.y).toBeLessThan(160);
    expect(wave.left.hand.y).toBeGreaterThan(200);
    expect(presentation.left.hand.x).toBeLessThan(presentation.left.elbow.x);
    expect(presentation.right.hand.x).toBeGreaterThan(
      presentation.right.elbow.x,
    );
    expect(presentation.left.hand.y).toBeCloseTo(presentation.right.hand.y);
  });
});
