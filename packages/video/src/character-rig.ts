import type { FigureAction } from "@framepilot/schemas";
import type { Point } from "./geometry.ts";

export type GestureAction = Extract<
  FigureAction,
  "waving" | "presenting" | "celebrating"
>;

type Arm = {
  shoulder: Point;
  elbow: Point;
  hand: Point;
};

export function isGestureAction(action: FigureAction): action is GestureAction {
  return (
    action === "waving" || action === "presenting" || action === "celebrating"
  );
}

function arm(
  shoulder: Point,
  elbow: Point,
  angle: number,
  length: number,
): Arm {
  return {
    shoulder,
    elbow,
    hand: {
      x: elbow.x + Math.cos(angle) * length,
      y: elbow.y + Math.sin(angle) * length,
    },
  };
}

// A fixed two-joint rig. Forearm lengths remain constant; only the joint
// angles vary with scene-local time. No random state or generated paths.
export function gestureRig(
  action: GestureAction,
  shoulderY: number,
  frame: number,
  fps: number,
): { left: Arm; right: Arm } {
  const shoulder = { x: 250, y: shoulderY };
  const time = Math.max(0, frame) / fps;
  if (action === "waving") {
    const angle = -Math.PI / 2 + 0.46 + 0.4 * Math.sin(time * Math.PI * 3);
    return {
      left: arm(shoulder, { x: 210, y: shoulderY + 41 }, Math.PI * 0.63, 39),
      right: arm(shoulder, { x: 305, y: shoulderY + 21 }, angle, 52),
    };
  }
  if (action === "celebrating") {
    const lift = 0.25 * Math.sin(time * Math.PI * 3);
    return {
      left: arm(shoulder, { x: 208, y: shoulderY - 30 }, -2.02 + lift, 47),
      right: arm(shoulder, { x: 292, y: shoulderY - 30 }, -1.12 - lift, 47),
    };
  }
  const opening = 0.35 + 0.18 * Math.sin(time * Math.PI * 1.5);
  return {
    left: arm(shoulder, { x: 211, y: shoulderY + 44 }, Math.PI + opening, 47),
    right: arm(shoulder, { x: 289, y: shoulderY + 44 }, -opening, 47),
  };
}

export function armPath({ shoulder, elbow, hand }: Arm): string {
  return `M${shoulder.x} ${shoulder.y} L${elbow.x} ${elbow.y} L${hand.x} ${hand.y}`;
}
