// Shared planner and proposal bounds. These are editorial limits, not measured
// guarantees about speech timing. Never remove all words from a scene.
export function narrationCorrectionBounds(currentWords: number) {
  return {
    minWords: Math.max(1, currentWords - Math.floor(currentWords * 0.4)),
    maxWords: currentWords + Math.floor(currentWords * 0.5),
  };
}
