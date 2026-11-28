// Pure deterministic helpers; never depend on wall time, effects or random state.
export const clamp01 = (value: number): number =>
  Math.max(0, Math.min(1, value));

export function frameProgress(
  frame: number,
  start: number,
  end: number,
): number {
  if (end <= start) return frame < start ? 0 : 1;
  return clamp01((frame - start) / (end - start));
}

export function easeOutCubic(value: number): number {
  return 1 - Math.pow(1 - clamp01(value), 3);
}

export function entranceProgress(
  frame: number,
  fps: number,
  durationInFrames: number,
): number {
  return easeOutCubic(
    frameProgress(
      frame,
      0,
      Math.min(durationInFrames - 1, Math.max(1, Math.round(fps * 0.6))),
    ),
  );
}

export function revealText(text: string, progress: number): string {
  const characters = Array.from(text);
  return characters
    .slice(0, Math.floor(characters.length * clamp01(progress)))
    .join("");
}

export function fadeOpacity(frame: number, fadeFrames: number): number {
  return frameProgress(frame, 0, fadeFrames - 1);
}
