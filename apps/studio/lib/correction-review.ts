import {
  correctionWordCount,
  narrationCorrectionBounds,
  type Scene,
  type SceneProposalJob,
  type RevisionDetailResponse,
  type VideoManifest,
} from "@framepilot/schemas";
import { matchesMediaManifest } from "./media-state";
import { durationCorrectionPlan } from "./duration-correction";

export function recoverCorrectionPlan(
  projectId: string,
  sourceRevisionId: string,
  parent: RevisionDetailResponse,
  manifest: VideoManifest,
) {
  if (
    parent.revision.id !== sourceRevisionId ||
    parent.revision.projectId !== projectId ||
    !matchesMediaManifest(parent, manifest)
  )
    return null;
  return durationCorrectionPlan(
    parent.revision.brief.targetDurationSec,
    manifest,
    parent.revision.brief.language,
  );
}

function sameScene(a: Scene | undefined, b: Scene | undefined) {
  return !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}

export function correctionSceneStatus(
  manifest: VideoManifest,
  sceneId: string,
  targetWords: number,
  scene: Scene | undefined,
  version: number,
  jobs: readonly SceneProposalJob[],
) {
  const original = manifest.scenes.find(
    (entry) => entry.scene.id === sceneId,
  )?.scene;
  if (!original || !scene) return "Unavailable" as const;
  const matching = jobs.filter(
    (item) =>
      item.request.sceneId === sceneId &&
      item.request.correction?.sourceManifestId === manifest.id &&
      item.request.correction.targetWords === targetWords,
  );
  if (!sameScene(scene, original)) {
    return matching.some(
      (item) =>
        item.proposal?.decision === "accepted" &&
        sameScene(item.proposal.proposed, scene),
    )
      ? ("Accepted" as const)
      : ("Changed — remeasure" as const);
  }
  if (
    matching.some(
      (item) => item.job.status === "queued" || item.job.status === "running",
    )
  )
    return "In progress" as const;
  if (
    matching.some(
      (item) =>
        item.request.expectedVersion === version &&
        item.proposal?.decision === "pending",
    )
  )
    return "Review pending" as const;
  return "Ready" as const;
}

export function correctionWordReview(
  original: string,
  proposed: string,
  targetWords: number,
) {
  const currentWords = correctionWordCount(original);
  const proposedWords = correctionWordCount(proposed);
  const bounds = narrationCorrectionBounds(currentWords);
  const expanding = targetWords > currentWords;
  const tolerance = Math.max(1, Math.floor(targetWords * 0.1));
  const min = Math.max(
    expanding ? currentWords + 1 : bounds.minWords,
    targetWords - tolerance,
  );
  const max = Math.min(
    expanding ? bounds.maxWords : currentWords - 1,
    targetWords + tolerance,
  );
  return {
    currentWords,
    proposedWords,
    targetWords,
    withinWordTarget: proposedWords >= min && proposedWords <= max,
  };
}

export function correctionFailureGuidance(item: SceneProposalJob) {
  if (!item.request.correction || item.job.status !== "failed") return null;
  const code = item.job.errorCode ?? "unknown";
  const interrupted = code === "INTERRUPTED" || code === "LEASE_EXPIRED";
  return {
    summary:
      "Narration correction failed (" +
      code +
      "). No replacement was published by this failed request.",
    nextStep: interrupted
      ? "Check worker readiness, lease recovery and host resource pressure before submitting another request."
      : code === "PERMANENT_FAILURE"
        ? "Refresh proposals and verify the saved draft and measured parent are still current. Do not reuse stale measurements."
        : "The saved failure code does not identify whether the model response, provider or workflow failed.",
    jobId: item.job.id,
  };
}
