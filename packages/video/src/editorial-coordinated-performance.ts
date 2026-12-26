// Local actor-space gaze. No movement of the solved hand or object.
export function interactionPerformance(
  target: readonly [number, number],
  sign: number,
  seconds: number,
) {
  const t = Math.max(0, Math.min(1, seconds / 0.6));
  const ease = t * t * (3 - 2 * t);
  const clamp = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, v));
  return {
    gaze: {
      x: 2 + ease * (clamp((sign * target[0]) / 55, -2, 4) - 2),
      y: ease * clamp((target[1] + 316) / 65, 0, 3),
    },
    tilt: -sign * ease * clamp((target[1] + 316) / 18, 0, 9),
  };
}
