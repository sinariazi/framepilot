export const mix = (from: number, to: number, t: number) =>
  from + (to - from) * t;

export function ease(t: number) {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
}
