// Caption rendering and narration choreography use half-open frame windows.
export function captionBoundaryFrame(milliseconds: number, fps: number) {
  return Math.ceil((milliseconds * fps) / 1000);
}
