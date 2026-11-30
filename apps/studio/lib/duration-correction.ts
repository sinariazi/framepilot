import {
  narrationCorrectionBounds,
  type VideoManifest,
} from "@framepilot/schemas";
import { durationReview } from "./duration-review";

export type SceneCorrection = {
  sceneId: string;
  sceneNumber: number;
  currentWords: number;
  targetWords: number;
  measuredAudioSec: number;
  estimatedDeltaSec: number;
};

export function durationCorrectionPlan(
  targetSec: number,
  manifest: VideoManifest,
  language: string,
) {
  const review = durationReview(targetSec, manifest);
  if (review.status === "within") return null;
  if (
    manifest.scenes.some(
      (entry) => !entry.audioDurationMs || !entry.scene.narration.trim(),
    )
  )
    return null;

  let segmenter: Intl.Segmenter;
  try {
    segmenter = new Intl.Segmenter(language, { granularity: "word" });
  } catch {
    // A legacy language tag must not crash the Media workspace.
    return null;
  }
  const direction = review.status === "under" ? 1 : -1;
  const candidates = manifest.scenes
    .map((entry, index) => {
      const currentWords = [...segmenter.segment(entry.scene.narration)].filter(
        (word) => word.isWordLike,
      ).length;
      const measuredAudioSec = (entry.audioDurationMs ?? 0) / 1000;
      const secondsPerWord = currentWords ? measuredAudioSec / currentWords : 0;
      // Bound the requested change; never propose an empty narration.
      const bounds = narrationCorrectionBounds(currentWords);
      const capacity =
        direction === 1
          ? bounds.maxWords - currentWords
          : currentWords - bounds.minWords;
      return {
        sceneId: entry.scene.id,
        sceneNumber: index + 1,
        currentWords,
        measuredAudioSec,
        secondsPerWord,
        capacity,
      };
    })
    .filter((entry) => entry.capacity > 0 && entry.secondsPerWord > 0)
    .sort(
      (a, b) =>
        b.capacity * b.secondsPerWord - a.capacity * a.secondsPerWord ||
        a.sceneNumber - b.sceneNumber,
    );

  let remaining = Math.abs(review.deltaSec);
  const corrections: SceneCorrection[] = [];
  // Greedy by feasible measured change: prefer fewer rewrites, not a guarantee
  // of optimality. Word granularity and actual synthesis can change the result.
  for (const candidate of candidates) {
    const words = Math.min(
      candidate.capacity,
      Math.round(remaining / candidate.secondsPerWord),
    );
    if (words < 1) continue;
    const change = words * candidate.secondsPerWord;
    corrections.push({
      sceneId: candidate.sceneId,
      sceneNumber: candidate.sceneNumber,
      currentWords: candidate.currentWords,
      targetWords: candidate.currentWords + direction * words,
      measuredAudioSec: candidate.measuredAudioSec,
      estimatedDeltaSec: direction * change,
    });
    remaining -= change;
    if (remaining <= 0) break;
  }
  const estimatedTimelineSec =
    review.timelineSec +
    corrections.reduce((sum, entry) => sum + entry.estimatedDeltaSec, 0);
  return {
    manifestId: manifest.id,
    direction:
      review.status === "under" ? ("expand" as const) : ("shorten" as const),
    targetSec,
    measuredTimelineSec: review.timelineSec,
    overheadSec: Math.max(0, review.timelineSec - review.narrationSec),
    estimatedTimelineSec,
    estimatedWithinTolerance:
      Math.abs(estimatedTimelineSec - targetSec) <= review.toleranceSec,
    corrections: corrections.sort((a, b) => a.sceneNumber - b.sceneNumber),
  };
}
