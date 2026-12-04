import type { Point } from "./geometry.ts";

type Limb = { start: Point; joint: Point; end: Point };
const HIP: Point = { x: 250, y: 254 };
const SHOULDER: Point = { x: 250, y: 160 };
const THIGH = 50;
const SHIN = 46;
const UPPER_ARM = 43;
const FOREARM = 40;

// Half-cycle ground stance and raised swing with fixed segment lengths.
function leg(t: number): Limb {
  const stance = t < 0.5;
  const progress = stance ? t * 2 : (t - 0.5) * 2;
  const x = stance ? 24 - 48 * progress : -24 + 48 * progress;
  const y = 345 - (stance ? 0 : 20 * Math.sin(Math.PI * progress));
  const end = { x: HIP.x + x, y };
  const dx = end.x - HIP.x,
    dy = end.y - HIP.y;
  const d = Math.hypot(dx, dy);
  const a = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, THIGH * THIGH - a * a));
  const joint = {
    x: HIP.x + (a * dx) / d + (h * dy) / d,
    y: HIP.y + (a * dy) / d - (h * dx) / d,
  };
  return { start: HIP, joint, end };
}

function arm(phase: number): Limb {
  const swing = Math.cos(phase * 2 * Math.PI);
  const angle = Math.PI / 2 + 0.65 * swing;
  const joint = {
    x: SHOULDER.x + UPPER_ARM * Math.cos(angle),
    y: SHOULDER.y + UPPER_ARM * Math.sin(angle),
  };
  const forearm = angle - 0.48;
  return {
    start: SHOULDER,
    joint,
    end: {
      x: joint.x + FOREARM * Math.cos(forearm),
      y: joint.y + FOREARM * Math.sin(forearm),
    },
  };
}
export function limbPath({ start, joint, end }: Limb) {
  return `M${start.x} ${start.y} L${joint.x} ${joint.y} L${end.x} ${end.y}`;
}

// In-place gait, not world-space foot locking or locomotion.
export function walkingCycle(frame: number, fps: number) {
  const phase = (Math.max(0, frame) % fps) / fps;
  const opposite = (phase + 0.5) % 1;
  return {
    leftLeg: leg(phase),
    rightLeg: leg(opposite),
    leftArm: arm(phase),
    rightArm: arm(opposite),
  };
}
