export type Facing =
  "front" | "left" | "right" | "three-quarter-left" | "three-quarter-right";
export type Posture =
  "standing" | "leaning" | "sitting" | "sleeping" | "reaching";
export type Camera = "wide" | "medium" | "tracking";
export function editorialPose(facing: Facing, posture: Posture) {
  const profile = facing === "left" || facing === "right";
  const sign = facing.endsWith("left") ? -1 : 1;
  return {
    profile,
    sign,
    turned: facing !== "front",
    lean: posture === "leaning" ? 12 * sign : 0,
    bodyWidth: profile ? 0.62 : facing === "front" ? 1 : 0.82,
  };
}
export function editorialCamera(
  camera: Camera,
  actorX: number,
  height: number,
  portrait: boolean,
  focus?: { sign: number; engagement: number },
) {
  // World coordinates are independent of the output aspect ratio.
  // The actor occupies approximately y=40..450, including shoes.
  const aspect = 1000 / height;
  const worldHeight = portrait
    ? camera === "wide"
      ? 640
      : 540
    : camera === "wide"
      ? height
      : Math.max(480, height / (camera === "medium" ? 1.25 : 1.15));
  const amount = focus ? Math.max(0, Math.min(1, focus.engagement)) : 0;
  const framedHeight = worldHeight * (1 - 0.06 * amount);
  const width = framedHeight * aspect;
  return {
    width,
    height: framedHeight,
    x: Math.max(
      width / 2,
      Math.min(
        1000 - width / 2,
        focus
          ? actorX + focus.sign * 30 * amount
          : portrait || camera === "tracking"
            ? actorX
            : 500,
      ),
    ),
    y: portrait ? 260 : worldHeight / 2,
  };
}
