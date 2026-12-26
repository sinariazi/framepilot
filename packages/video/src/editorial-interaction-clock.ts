// Map the existing six-second performance to the available scene clock.
// Keep preparation, use and recovery continuous; never alter narration.
export function interactionClock(
  frame: number,
  fps: number,
  frames: number,
  anchorStart: number,
  anchorEnd: number,
): number {
  const last = Math.max(0, frames - 1);
  const start = Math.max(0, Math.min(last, anchorStart - 2 * fps));
  const end = Math.min(last, Math.max(start + 6 * fps, anchorEnd + fps));
  if (end <= start) return 0;
  const span = end - start;
  const use = Math.max(start + span / 6, Math.min(end - span / 6, anchorStart));
  const release = Math.max(
    use + (end - use) / 3,
    Math.min(end - (end - use) / 3, anchorEnd),
  );
  if (frame <= start) return 0;
  if (frame >= end) return 6;
  if (frame <= use) return (2 * (frame - start)) / (use - start);
  if (frame <= release) return 2 + (2 * (frame - use)) / (release - use);
  return 4 + (2 * (frame - release)) / (end - release);
}
