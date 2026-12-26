export type EditorialActivity =
  "phone" | "writing" | "cooking" | "walking" | "thinking" | "resting";
export function editorialRig(
  activity: EditorialActivity,
  frame: number,
  fps: number,
) {
  const t = frame / fps;
  const cycle = Math.sin(t * Math.PI * 2 * 1.15);
  const walk = activity === "walking";
  const bob = walk ? -Math.abs(cycle) * 7 : Math.sin(t * 2) * 2;
  const left =
    activity === "phone"
      ? [-25, -151]
      : activity === "writing"
        ? [-38, -105]
        : activity === "cooking"
          ? [-40, -105]
          : walk
            ? [-68 + cycle * 28, -116]
            : [-60, -125];
  const right =
    activity === "phone"
      ? [24 + Math.sin(t * 7) * 3, -154]
      : activity === "writing"
        ? [36 + Math.sin(t * 8) * 13, -105 + Math.cos(t * 8) * 3]
        : activity === "cooking"
          ? [35 + Math.sin(t * 5) * 18, -110 + Math.cos(t * 5) * 8]
          : walk
            ? [68 - cycle * 28, -116]
            : [32, -253];
  const leg = (side: number) => {
    const swing = walk ? cycle * side : 0;
    return `M${side * 27} -122 L${side * 30 + swing * 27} -65 L${side * 33 + swing * 48} ${walk ? -Math.max(0, swing) * 15 : 0}`;
  };
  const arm = (side: number, hand: number[]) =>
    `M${side * 48} -224 Q${side * 83} -180 ${hand[0]} ${hand[1]}`;
  return {
    bob,
    left,
    right,
    leftArm: arm(-1, left),
    rightArm: arm(1, right),
    leftLeg: leg(-1),
    rightLeg: leg(1),
    blink: t % 3.7 > 3.56,
    tilt: activity === "thinking" ? Math.sin(t * 1.5) * 4 : 0,
  };
}
