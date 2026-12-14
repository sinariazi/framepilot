import {
  applyNarrationRewrite,
  conceptualNarrationRewriteIssue,
  wordCount,
  AiError,
  type NarrationRewrite,
} from "@framepilot/ai";
import {
  documentaryRewriteAnchorIssues,
  narrationCorrectionBounds,
  type CreativeBrief,
  type Scene,
  type Storyboard,
} from "@framepilot/schemas";
import { allocateAudioFrameRanges } from "@framepilot/timeline";
import { isDeepStrictEqual } from "node:util";

export interface MeasuredSpeech {
  durationMs: number;
}
export interface MeasuredRecoveryDependencies<T extends MeasuredSpeech> {
  measure: (scene: Scene) => Promise<T>;
  rewrite: (
    board: Storyboard,
    scene: Scene,
    measuredMs: number,
    targetWords: number,
  ) => Promise<NarrationRewrite>;
  signal: AbortSignal;
}

// One initial measurement per scene, at most one rewrite per scene, and
// at most one measurement of each accepted lexical candidate. The existing
// rewrite provider has two bounded requests per scene. No silence padding.
export async function recoverAutomaticNarration<T extends MeasuredSpeech>(
  brief: CreativeBrief,
  original: Storyboard,
  deps: MeasuredRecoveryDependencies<T>,
) {
  if (
    !["en", "en-us"].includes(brief.language.toLowerCase()) ||
    brief.targetDurationSec < 30 ||
    brief.targetDurationSec > 90 ||
    original.scenes.length > 8 ||
    original.scenes.length < 1
  )
    throw new AiError(
      "INVALID_REQUEST",
      "Unsupported automatic narration recovery.",
    );
  const check = () => deps.signal.throwIfAborted();
  const measured: T[] = [];
  let board = original;
  for (const scene of original.scenes) {
    check();
    measured.push(await deps.measure(scene));
  }
  check();
  const fps = board.format.fps;
  const targetFrames = brief.targetDurationSec * fps;
  const withinTarget = (value: number) =>
    Math.abs(value / fps - brief.targetDurationSec) <=
    Math.max(2, brief.targetDurationSec * 0.1);
  const frames = (items: readonly T[]) => {
    const ranges = allocateAudioFrameRanges(
      items.map((item, index) => ({
        audioDurationMs: item.durationMs,
        pauseAfterMs: index === items.length - 1 ? 0 : 250,
      })),
      fps,
    );
    const last = ranges.at(-1)!;
    return last.startFrame + last.durationInFrames;
  };
  const initialFrames = frames(measured);
  let currentFrames = initialFrames;
  const attempted = new Set<number>();
  const attempts: {
    sceneId: string;
    targetWords: number;
    outcome: "accepted" | "not-improved" | "rejected";
    beforeFrames: number;
    candidateFrames?: number;
    model?: string;
    promptVersion?: string;
    rewriteAttempts?: number;
  }[] = [];
  while (!withinTarget(currentFrames)) {
    check();
    const missingMs = ((targetFrames - currentFrames) * 1000) / fps;
    const candidates = board.scenes
      .flatMap((scene, index) => {
        // Freeze authored execution and explicit illustrative anchors.
        // Unanchored conceptual narration can be revised before the board
        // is approved, with the original graph and protected terms intact.
        if (
          attempted.has(index) ||
          (scene.type === "diagram" &&
            (scene.cacheExample ||
              scene.conceptualDetail ||
              (scene.visualIntent === "conceptual-v1" &&
                scene.objectAnimation)))
        )
          return [];
        const words = wordCount(scene.narration, brief.language);
        if (!words) return [];
        const ms = measured[index]!.durationMs;
        const bounds = narrationCorrectionBounds(words);
        const target = Math.min(
          bounds.maxWords,
          Math.max(
            bounds.minWords,
            Math.round((words * (ms + missingMs)) / ms),
          ),
        );
        if (
          target === words ||
          Math.sign(target - words) !== Math.sign(missingMs)
        )
          return [];
        const predicted = (ms * (target - words)) / words;
        const improvement =
          Math.abs(missingMs) - Math.abs(missingMs - predicted);
        return improvement > 0 ? [{ index, target, improvement }] : [];
      })
      .sort((a, b) => b.improvement - a.improvement || a.index - b.index);
    const next = candidates[0];
    if (!next) break;
    attempted.add(next.index);
    const scene = board.scenes[next.index]!;
    const event = {
      sceneId: scene.id,
      targetWords: next.target,
      beforeFrames: currentFrames,
    };
    let proposal: NarrationRewrite;
    try {
      proposal = await deps.rewrite(
        board,
        scene,
        measured[next.index]!.durationMs,
        next.target,
      );
    } catch (error) {
      check();
      if (
        !(error instanceof AiError) ||
        !["INVALID_JSON", "SCHEMA_INVALID"].includes(error.code)
      )
        throw error;
      attempts.push({ ...event, outcome: "rejected" });
      continue;
    }
    check();
    const provenance = {
      model: proposal.model,
      promptVersion: proposal.promptVersion,
      rewriteAttempts: proposal.attempts,
    };
    const words = wordCount(scene.narration, brief.language);
    const proposedWords = wordCount(
      proposal.proposed.narration,
      brief.language,
    );
    const bounds = narrationCorrectionBounds(words);
    if (
      !isDeepStrictEqual(scene, proposal.original) ||
      !isDeepStrictEqual(
        { ...scene, narration: "" },
        { ...proposal.proposed, narration: "" },
      ) ||
      !!conceptualNarrationRewriteIssue(scene, proposal.proposed.narration) ||
      proposedWords < bounds.minWords ||
      proposedWords > bounds.maxWords ||
      Math.sign(proposedWords - words) !== Math.sign(next.target - words) ||
      documentaryRewriteAnchorIssues(
        scene.narration,
        proposal.proposed.narration,
      ).length
    ) {
      attempts.push({ ...event, ...provenance, outcome: "rejected" });
      continue;
    }
    const candidateBoard = applyNarrationRewrite(
      board,
      scene,
      proposal.proposed,
    );
    const candidateAudio = await deps.measure(
      candidateBoard.scenes[next.index]!,
    );
    check();
    const replacement = measured.slice();
    replacement[next.index] = candidateAudio;
    const candidateFrames = frames(replacement);
    if (
      Math.abs(candidateFrames - targetFrames) >=
      Math.abs(currentFrames - targetFrames)
    ) {
      attempts.push({
        ...event,
        ...provenance,
        outcome: "not-improved",
        candidateFrames,
      });
      continue;
    }
    attempts.push({
      ...event,
      ...provenance,
      outcome: "accepted",
      candidateFrames,
    });
    board = candidateBoard;
    measured[next.index] = candidateAudio;
    currentFrames = candidateFrames;
  }
  check();
  return {
    board,
    measured,
    evidence: {
      policy: "automatic-measured-narration-v1",
      initialFrames,
      finalFrames: currentFrames,
      targetFrames,
      fps,
      withinTarget: withinTarget(currentFrames),
      attempts,
    },
  };
}
