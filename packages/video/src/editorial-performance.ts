export function editorialPerformance(input: {
  frame: number;
  fps: number;
  walking: boolean;
  phone: boolean;
  cutFrame?: number | undefined;
  coordinated: boolean;
  returned: boolean;
}) {
  const { frame, fps, walking, phone, cutFrame, coordinated, returned } = input;
  const elapsed = Math.max(0, frame / fps);
  const moving = coordinated && walking && elapsed < 6;
  const ease = Math.max(0, Math.min(1, elapsed / 0.4, (6 - elapsed) / 0.4));
  return {
    headTilt: moving ? 3 * ease : 0,
    headWidth: moving ? 1 - 0.08 * ease : 1,
    phoneDetail:
      coordinated &&
      phone &&
      cutFrame !== undefined &&
      frame >= cutFrame &&
      !returned,
  };
}
