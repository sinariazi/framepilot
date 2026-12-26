import { jointPath } from "./composed-character-motion.ts";
export function editorialSupport(sign: number, engagement: number) {
  const u = Math.max(0, Math.min(1, engagement));
  const legs = [-1, 1].map((side) =>
    jointPath(
      [side * 27 + sign * 8 * u, -119 + 4 * u],
      [side * 27 + side * 8, 0],
      61.5,
      61.5,
      -sign,
    ),
  );
  return {
    leftLeg: legs[0]!.path,
    rightLeg: legs[1]!.path,
    feet: legs.map((l) => l.end),
  };
}
