import { describe, expect, it } from "vitest";
import { SceneSchema, type VideoFormat } from "@framepilot/schemas";
import { walkingCycle, limbPath } from "./walk-cycle.ts";
import { gestureRig } from "./character-rig.ts";
import { actionArms } from "./FigureActionProps.tsx";
import { figureViewport } from "./layout.ts";

describe("extended character actions", () => {
  it("loops on scene-local time and is frame rate independent", () => {
    expect(walkingCycle(0, 30)).toEqual(walkingCycle(30, 30));
    expect(walkingCycle(15, 30)).toEqual(walkingCycle(30, 60));
    expect(walkingCycle(0, 30)).not.toEqual(walkingCycle(8, 30));
    const a = walkingCycle(0, 30),
      b = walkingCycle(15, 30);
    expect(a.leftLeg).toEqual(b.rightLeg);
    expect(a.rightLeg).toEqual(b.leftLeg);
    expect(actionArms("walking-cycle", 160, 8, 30)).toEqual({
      leftArm: limbPath(walkingCycle(8, 30).leftArm),
      rightArm: limbPath(walkingCycle(8, 30).rightArm),
    });
  });
  const formats: VideoFormat[] = [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ];
  it.each(formats)(
    "holds limb lengths, ground contact and viewport bounds",
    (format) => {
      const bounds = figureViewport(format);
      for (let frame = 0; frame < 120; frame++) {
        const rig = walkingCycle(frame, format.fps);
        expect(Math.max(rig.leftLeg.end.y, rig.rightLeg.end.y)).toBeCloseTo(
          345,
        );
        for (const [name, limb] of Object.entries(rig)) {
          const leg = name.endsWith("Leg");
          expect(
            Math.hypot(
              limb.joint.x - limb.start.x,
              limb.joint.y - limb.start.y,
            ),
          ).toBeCloseTo(leg ? 50 : 43);
          expect(
            Math.hypot(limb.end.x - limb.joint.x, limb.end.y - limb.joint.y),
          ).toBeCloseTo(leg ? 46 : 40);
          for (const pt of [limb.start, limb.joint, limb.end]) {
            expect(pt.x - 8).toBeGreaterThan(bounds.x);
            expect(pt.x + 8).toBeLessThan(bounds.x + bounds.width);
            expect(pt.y - 8).toBeGreaterThan(bounds.y);
            expect(pt.y + 8).toBeLessThan(bounds.y + bounds.height);
          }
        }
        const celebration = gestureRig("celebrating", 160, frame, format.fps);
        for (const limb of [celebration.left, celebration.right]) {
          expect(limb.hand.y).toBeLessThan(160);
          expect(
            Math.hypot(limb.hand.x - limb.elbow.x, limb.hand.y - limb.elbow.y),
          ).toBeCloseTo(47);
          expect(limb.hand.x - 9).toBeGreaterThan(bounds.x);
          expect(limb.hand.x + 9).toBeLessThan(bounds.x + bounds.width);
          expect(limb.hand.y - 9).toBeGreaterThan(bounds.y);
        }
      }
    },
  );
  it("moves raised celebration hands without changing their length", () => {
    expect(gestureRig("celebrating", 160, 0, 30)).not.toEqual(
      gestureRig("celebrating", 160, 5, 30),
    );
  });
  it.each(["walking-cycle", "celebrating"] as const)(
    "validates %s and rejects incompatible poses and animations",
    (action) => {
      const scene = {
        id: "movement",
        type: "stick-figure",
        narration: "A simple movement.",
        estimatedDurationSec: 2,
        props: {
          character: "guide",
          pose: action === "walking-cycle" ? "walking" : "standing",
          emotion: "happy",
          animation: "idle",
          action,
        },
      };
      expect(SceneSchema.parse(scene)).toEqual(scene);
      for (const patch of [
        { pose: "sitting" },
        { animation: "walk" },
        { presentation: { title: "Invalid", points: ["No"] } },
      ]) {
        expect(
          SceneSchema.safeParse({
            ...scene,
            props: { ...scene.props, ...patch },
          }).success,
        ).toBe(false);
      }
    },
  );
});
