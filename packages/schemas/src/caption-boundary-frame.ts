// Caption rendering and narration choreography use half-open frame windows.
export function captionBoundaryFrame(milliseconds: number, fps: number) {
  return Math.ceil((milliseconds * fps) / 1000);
}


// Allocate disjoint or identical caption windows with the canonical
// half-open convention. Shared by object choreography and illustrative
// detail beats; no author-supplied frame numbers.
export function allocateCaptionWindows(
  captions: readonly {id: string; startMs: number; endMs: number}[],
  cues: readonly {startCaptionId: string; endCaptionId: string}[],
  fps: number,
  durationInFrames: number,
) {
  const indices = new Map(captions.map((caption, index) => [caption.id, index]));
  const windows: {startFrame: number; endFrame: number}[] = [];
  let previousEnd = -1;
  let cursor = 0;
  while (cursor < cues.length) {
    const first = cues[cursor]!;
    const start = indices.get(first.startCaptionId);
    const end = indices.get(first.endCaptionId);
    if (start === undefined || end === undefined || start > end || start <= previousEnd)
      throw Error("Cue windows must be chronological and disjoint or identical.");
    let next = cursor + 1;
    while (next < cues.length &&
      cues[next]!.startCaptionId === first.startCaptionId &&
      cues[next]!.endCaptionId === first.endCaptionId) next++;
    const startFrame = captionBoundaryFrame(captions[start]!.startMs, fps);
    const endFrame = captionBoundaryFrame(captions[end]!.endMs, fps);
    const frames = endFrame - startFrame;
    const count = next - cursor;
    if (frames < count || startFrame < 0 || endFrame > durationInFrames)
      throw Error("Caption window has insufficient frames for its actions.");
    for (let i = cursor; i < next; i++)
      windows.push({
        startFrame: startFrame + Math.floor(((i - cursor) * frames) / count),
        endFrame: startFrame + Math.floor(((i - cursor + 1) * frames) / count),
      });
    previousEnd = end;
    cursor = next;
  }
  return windows;
}
