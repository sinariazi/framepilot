import {
  resolveCaptionAnchors,
  type Scene,
  type CaptionRecoveryReceipt,
} from "@framepilot/schemas";
import { groupAuthoredCaptionTails } from "./caption-phrasing.ts";
import { CaptionError } from "./captions.ts";
import {
  validateCaptionRecord,
  type CaptionSource,
  type CaptionRecord,
} from "./caption-record.ts";
import {
  reconcileCaptionRecord,
  shouldReconcileSceneCaptions,
} from "./caption-reconciliation.ts";

import { verifyCaptionRecovery } from "./caption-recovery.ts";

export interface MeasuredCaptionInput {
  scene: Scene;
  sceneIndex: number;
  source: CaptionSource;
  record: CaptionRecord;
  recovery?: { revisionId: string; receipt: CaptionRecoveryReceipt };
}

export function reviewMeasuredCaption(
  input: MeasuredCaptionInput,
  authoredReview = false,
) {
  const { scene, source, sceneIndex, record } = input;
  const raw = validateCaptionRecord(record, source);
  const issue = (
    phase: "caption-reconciliation" | "caption-anchors",
    reason: string,
  ) => ({
    sceneId: scene.id,
    sceneIndex,
    phase,
    reason,
    script: scene.narration,
    rawTranscript: raw.cues.map((c) => c.text).join(" "),
  });
  const recovered = input.recovery
    ? verifyCaptionRecovery(
        input.recovery.revisionId,
        raw,
        source,
        input.recovery.receipt,
      )
    : undefined;
  let reconciliation: ReturnType<typeof reconcileCaptionRecord> | undefined;
  if (!recovered && shouldReconcileSceneCaptions(scene, authoredReview)) {
    try {
      reconciliation = reconcileCaptionRecord(raw, source);
    } catch (error) {
      // Only a measured alignment hold is collectable. Stale input or a
      // programming/storage failure remains a job failure.
      if (!(error instanceof CaptionError) || error.code !== "INVALID_CUES")
        throw error;
      return {
        status: "held",
        issue: issue("caption-reconciliation", error.message),
      } as const;
    }
  }
  const corrected = recovered ?? reconciliation?.corrected.cues ?? raw.cues;
  const cues =
    authoredReview && reconciliation
      ? groupAuthoredCaptionTails(scene, corrected, source.asset.durationMs)
      : corrected;
  if (scene.type === "diagram" && scene.authoredMotion) {
    try {
      resolveCaptionAnchors(cues, scene.authoredMotion.anchors);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return {
        status: "held",
        issue: issue("caption-anchors", error.message),
      } as const;
    }
  }
  return {
    status: "ready",
    cues,
    reconciliation,
    manualReview: input.recovery?.receipt,
    groupedCaptionTails: corrected.length - cues.length,
  } as const;
}

export function reviewMeasuredCaptionBatch(
  inputs: readonly MeasuredCaptionInput[],
  authoredReview = false,
) {
  return inputs.map((input) => ({
    input,
    result: reviewMeasuredCaption(input, authoredReview),
  }));
}
