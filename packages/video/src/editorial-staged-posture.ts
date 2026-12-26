import { jointPath } from "./composed-character-motion.ts";
import type { Facing, Posture } from "./editorial-pose.ts";
type Point = [number, number];
export function stagedPosture(
  posture: Posture,
  facing: Facing,
  frame: number,
  fps: number,
) {
  if (posture === "standing" || posture === "leaning") return undefined;
  const sitting = posture === "sitting",
    sleeping = posture === "sleeping";
  const sign = facing.endsWith("left") ? -1 : 1;
  const reach = Math.min(1, Math.max(0, frame / fps / 0.8));
  const u = reach * reach * (3 - 2 * reach);
  const legs = [-1, 1].map((side) =>
    jointPath(
      [side * 27, -123],
      sitting ? [side * 27 + 65 * sign, -25] : [side * 27, 0],
      61.5,
      61.5,
      -sign,
    ),
  );
  const hands: Point[] = [
    [-48, -92],
    [48, -92],
  ];
  if (sitting) {
    hands[0] = [-10, -110];
    hands[1] = [65, -110];
  }
  if (sleeping) {
    hands[0] = [-35, -145];
    hands[1] = [35, -145];
  }
  if (posture === "reaching")
    hands[sign === -1 ? 0 : 1] = [sign * (48 + 110 * u), -92 - 140 * u];
  const l = jointPath([-48, -224], hands[0]!, 65, 68, 1);
  const r = jointPath([48, -224], hands[1]!, 65, 68, -1);
  return {
    sitting,
    sleeping,
    feet: legs.map((l) => l.end),
    rig: {
      bob: sitting ? 25 : 0,
      left: l.end,
      right: r.end,
      leftArm: l.path,
      rightArm: r.path,
      leftLeg: legs[0]!.path,
      rightLeg: legs[1]!.path,
      ...(sleeping ? { blink: true } : {}),
    },
  };
}
