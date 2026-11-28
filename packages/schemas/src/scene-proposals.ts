import { z } from "zod";
import { IdSchema, TimestampSchema } from "./primitives.ts";
import { SceneSchema } from "./scenes.ts";

export const SceneProposalRequestSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).max(2147483647),
  sceneId: IdSchema,
  instructions: z.string().trim().min(1).max(1000),
});
const resultFields = {
  original: SceneSchema,
  proposed: SceneSchema,
  model: z.string().trim().min(1).max(200),
  promptVersion: z.string().trim().min(1).max(80),
  attempts: z.number().int().min(1).max(2),
};
const resultWire = z.strictObject(resultFields);
function compatible(value: z.infer<typeof resultWire>) {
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
