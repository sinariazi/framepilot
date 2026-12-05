import { z } from "zod";
import { IdSchema, TimestampSchema, LIMITS } from "./primitives.ts";
import { narrationCorrectionBounds } from "./narration-correction.ts";
import { SceneSchema } from "./scenes.ts";

export const NarrationCorrectionRequestSchema = z.strictObject({
  sourceManifestId: IdSchema,
  targetWords: z.number().int().positive().max(LIMITS.maxNarrationChars),
});
export type NarrationCorrectionRequest = z.infer<
  typeof NarrationCorrectionRequestSchema
>;

export function correctionWordCount(narration: string) {
  return [
    ...new Intl.Segmenter("en", { granularity: "word" }).segment(narration),
  ].filter((part) => part.isWordLike).length;
}
export function validCorrectionTarget(
  currentWords: number,
  targetWords: number,
) {
  const bounds = narrationCorrectionBounds(currentWords);
  return (
    currentWords > 0 &&
    Number.isSafeInteger(targetWords) &&
    targetWords !== currentWords &&
    targetWords >= bounds.minWords &&
    targetWords <= bounds.maxWords
  );
}
export function compatibleCorrectionRequest(
  a: NarrationCorrectionRequest | undefined,
  b: NarrationCorrectionRequest | undefined,
) {
  return (
    a?.sourceManifestId === b?.sourceManifestId &&
    a?.targetWords === b?.targetWords
  );
}
export const SceneProposalRequestSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2147483647),
  sceneId: IdSchema,
  instructions: z.string().trim().min(1).max(1000),
  correction: NarrationCorrectionRequestSchema.optional(),
});
const resultFields = {
  original: SceneSchema,
  proposed: SceneSchema,
  model: z.string().trim().min(1).max(200),
  promptVersion: z.string().trim().min(1).max(80),
  attempts: z.number().int().min(1).max(2),
  correction: NarrationCorrectionRequestSchema.optional(),
};
const resultWire = z.strictObject(resultFields);
function compatible(value: z.infer<typeof resultWire>) {
  if (
    (value.original.type === "diagram" && value.original.objectAnimation) ||
    (value.proposed.type === "diagram" && value.proposed.objectAnimation)
  )
    return false;
  if (value.correction) {
    const current = correctionWordCount(value.original.narration);
    const proposed = correctionWordCount(value.proposed.narration);
    const target = value.correction.targetWords;
    if (
      !validCorrectionTarget(current, target) ||
      !validCorrectionTarget(current, proposed) ||
      Math.sign(proposed - current) !== Math.sign(target - current) ||
      JSON.stringify({ ...value.original, narration: "" }) !==
        JSON.stringify({ ...value.proposed, narration: "" })
    )
      return false;
  }
  return (
    value.original.id === value.proposed.id &&
    value.original.estimatedDurationSec ===
      value.proposed.estimatedDurationSec &&
    !!value.proposed.narration.trim()
  );
}
export const SceneProposalResultSchema = resultWire.refine(compatible, {
  message:
    "Proposal must preserve scene identity and duration, with nonblank narration.",
});
export const SceneProposalDecisionSchema = z.enum(["accept", "reject"]);
export const SceneProposalRecordSchema = z
  .strictObject({
    ...resultFields,
    jobId: IdSchema,
    projectId: IdSchema,
    revisionId: IdSchema,
    ...SceneProposalRequestSchema.shape,
    decision: z.enum(["pending", "accepted", "rejected"]),
    acceptedVersion: z.number().int().min(1).max(2147483647).nullable(),
    createdAt: TimestampSchema,
    decidedAt: TimestampSchema.nullable(),
  })
  .refine(
    (value) =>
      compatible(value) &&
      value.original.id === value.sceneId &&
      (value.decision === "pending"
        ? value.decidedAt === null && value.acceptedVersion === null
        : value.decision === "accepted"
          ? value.decidedAt !== null &&
            value.acceptedVersion === value.expectedVersion + 1
          : value.decidedAt !== null && value.acceptedVersion === null),
    { message: "Invalid scene proposal record." },
  );
export type SceneProposalRequest = z.infer<typeof SceneProposalRequestSchema>;
export type SceneProposalResult = z.infer<typeof SceneProposalResultSchema>;
export type SceneProposalRecord = z.infer<typeof SceneProposalRecordSchema>;
export type SceneProposalDecision = z.infer<typeof SceneProposalDecisionSchema>;
