import { jointPath } from "./composed-character-motion.ts";
export type Interaction =
  "reading" | "typing" | "drinking" | "writing" | "phone" | "pickup";
type Point = [number, number];
const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
const mix = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
export function interactionAt(
  kind: Interaction,
  sign: number,
  seconds: number,
  recoverFixed = false,
) {
  const rest: Point = [sign * 48, -110];
  const target: Point = [sign * 105, -145];
  const use: Point = [
    sign * (kind === "drinking" ? 20 : 65),
    kind === "drinking" ? -265 : -185,
  ];
  const fixed = kind === "typing" || kind === "writing";
  const t = Math.max(0, seconds);
  const held = !fixed && t >= 1 && t < 5;
  const desired =
    t < 1
      ? mix(rest, target, smooth(t))
      : t < 2
        ? mix(target, use, smooth(t - 1))
        : t < 4
          ? use
          : t < 5
            ? mix(use, target, smooth(t - 4))
            : mix(target, rest, smooth(t - 5));
  const touch: Point = [
    target[0] + Math.sin(t * 12) * 8,
    target[1] + Math.cos(t * 10) * 3,
  ];
  const engagement = smooth(t) * (1 - smooth(t - 5));
  const lean = sign * engagement * (fixed ? 0.18 : 0.1);
  const shift = (y: number) => lean * (-123 - y);
  const arm = jointPath(
    [sign * 48 + shift(-224), -224],
    fixed ? mix(rest, touch, recoverFixed ? engagement : smooth(t)) : desired,
    65,
    68,
    -sign,
  );
  const other = jointPath(
    [-sign * 48 + shift(-224), -224],
    fixed
      ? recoverFixed
        ? mix(
            [-sign * 45, -110],
            [-sign * 20, -145 + Math.sin(t * 11) * 4],
            engagement,
          )
        : [-sign * 20, -145 + Math.sin(t * 11) * 4]
      : [-sign * 45, -110],
    65,
    68,
    sign,
  );
  return {
    arm,
    other,
    object: held ? arm.end : target,
    held,
    target,
    fixed,
    lean,
    headShift: shift(-265),
  };
}
