import { z } from "zod";
import { IdSchema, TimestampSchema, VersionSchema } from "./primitives.ts";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  isDocumentaryDuration,
} from "./storyboard.ts";
import { SceneProposalRequestSchema } from "./scene-proposals.ts";
import { NarrationSettingsSchema } from "./media.ts";

export const ProjectSchema = z.strictObject({
  schemaVersion: VersionSchema,
  id: IdSchema,
  title: z.string().min(1).max(160),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  currentDraftRevisionId: IdSchema.optional(),
});
export const ProjectRevisionSchema = z
  .strictObject({
    schemaVersion: VersionSchema,
    id: IdSchema,
    projectId: IdSchema,
    revisionNumber: z.number().int().positive(),
    status: z.enum(["draft", "approved"]),
    brief: CreativeBriefSchema,
    storyboard: StoryboardSchema.optional(),
    createdAt: TimestampSchema,
    approvedAt: TimestampSchema.optional(),
  })
  .superRefine((revision, ctx) => {
    if (
      revision.status === "approved" &&
      (!revision.storyboard || !revision.approvedAt)
    )
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message:
          "Approved revisions require a storyboard and approval timestamp.",
      });
    if (revision.status === "draft" && revision.approvedAt)
      ctx.addIssue({
        code: "custom",
        path: ["approvedAt"],
        message: "Draft revisions cannot have an approval timestamp.",
      });
    if (
      revision.storyboard &&
      (revision.storyboard.themeId !== revision.brief.themeId ||
        revision.storyboard.format.width !== revision.brief.format.width ||
        revision.storyboard.format.height !== revision.brief.format.height ||
        revision.storyboard.format.fps !== revision.brief.format.fps)
    )
      ctx.addIssue({
        code: "custom",
        path: ["storyboard"],
        message: "Storyboard format and theme must match the brief.",
      });
  });

// Durable non-secret opt-in, independent of the inference provider.
export const DOCUMENTARY_PACING_PROFILE_ID =
  "kokoro-af-sarah-en-us-1.0-fp059-v1";
export const PacingProfileIdSchema = z.literal(DOCUMENTARY_PACING_PROFILE_ID);
export type PacingProfileId = z.infer<typeof PacingProfileIdSchema>;

export function supportsCalibratedPacing(brief: {
  targetDurationSec: number;
  language: string;
}): boolean {
  return (
    isDocumentaryDuration(brief.targetDurationSec) &&
    ["en", "en-us"].includes(brief.language.toLowerCase())
  );
}

export const MICRO_DOCUMENTARY_ENGINE = "micro-documentary-v1";
export const MODULAR_DOCUMENTARY_ENGINE = "modular-documentary-v1";
const DocumentaryEngineSchema = z.enum([
  MICRO_DOCUMENTARY_ENGINE,
  MODULAR_DOCUMENTARY_ENGINE,
]);

// Non-secret authorization attached to the immutable generation job.
export const GenerationSelectionSchema = z
  .discriminatedUnion("provider", [
    z.strictObject({
      provider: z.literal("ollama"),
      documentaryEngine: DocumentaryEngineSchema.optional(),
    }),
    z.strictObject({
      provider: z.literal("vercel-ai-gateway"),
      model: z.literal("alibaba/qwen4-35b-a3b"),
      upstream: z.literal("alibaba"),
      documentaryEngine: DocumentaryEngineSchema.optional(),
      authorized: z.literal(true),
      recoverSettledAttempts: z.literal(true).optional(),
      budgetNanoUsd: z.number().int().min(1).max(1_000_000_000),
      rates: z.strictObject({
        inputNanoUsd: z.number().int().min(1).max(1_000_000),
        outputNanoUsd: z.number().int().min(1).max(1_000_000),
        verifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
    }),
  ])
  .superRefine((selection, ctx) => {
    if (
      selection.provider === "vercel-ai-gateway" &&
      selection.recoverSettledAttempts &&
      selection.documentaryEngine !== MICRO_DOCUMENTARY_ENGINE
    )
      ctx.addIssue({
        code: "custom",
        path: ["recoverSettledAttempts"],
        message: "Hosted recovery requires the micro documentary engine.",
      });
  });
export type GenerationSelection = z.infer<typeof GenerationSelectionSchema>;
export const RETIRED_HOSTED_QUEUE_MESSAGE =
  "Historical hosted queue settings are read-only. Use an explicitly authorized active model in the private editorial director.";

export function canQueueGeneration(selection: GenerationSelection) {
  return (
    selection.provider === "ollama" &&
    selection.documentaryEngine !== MODULAR_DOCUMENTARY_ENGINE
  );
}

export const NewQueuedGenerationSelectionSchema =
  GenerationSelectionSchema.refine(
    canQueueGeneration,
    RETIRED_HOSTED_QUEUE_MESSAGE,
  );

const job = {
  schemaVersion: VersionSchema,
  projectId: IdSchema,
  revisionId: IdSchema,
};
export const RegenerateMediaRequestSchema = z.strictObject({
  expectedManifestId: IdSchema,
  sceneId: IdSchema,
  mode: z.enum(["captions", "narration"]),
});
export type RegenerateMediaRequest = z.infer<
  typeof RegenerateMediaRequestSchema
>;
export const JobInputSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      ...job,
      kind: z.literal("generate-storyboard"),
      brief: CreativeBriefSchema,
      generationSelection: GenerationSelectionSchema.optional(),
      pacingProfileId: PacingProfileIdSchema.optional(),
    }),
    z.strictObject({
      ...job,
      kind: z.literal("regenerate-scene"),
      ...SceneProposalRequestSchema.shape,
    }),
    z.strictObject({
      ...job,
      kind: z.literal("prepare-media"),
      narrationSettings: NarrationSettingsSchema.optional(),
    }),
    z.strictObject({
      ...job,
      kind: z.literal("voice-preview"),
      narrationSettings: NarrationSettingsSchema,
    }),
    z.strictObject({
      ...job,
      kind: z.literal("regenerate-media"),
      ...RegenerateMediaRequestSchema.shape,
      narrationSettings: NarrationSettingsSchema,
    }),
    z.strictObject({
      ...job,
      kind: z.literal("prepare-brand-media"),
      presetId: IdSchema,
      presetVersion: z.number().int().min(1).max(2147483647),
      presetSha256: z.string().regex(/^[a-f0-9]{64}$/),
      narrationSettings: NarrationSettingsSchema,
    }),
    z.strictObject({ ...job, kind: z.literal("render"), manifestId: IdSchema }),
    z.strictObject({
      ...job,
      kind: z.literal("render-brand"),
      brandPlanId: IdSchema,
      brandPlanSha256: z.string().regex(/^[a-f0-9]{64}$/),
      captionMode: z.enum(["burned-in", "sidecar"]),
    }),
  ])
  .superRefine((input, ctx) => {
    if (
      input.kind === "generate-storyboard" &&
      input.generationSelection?.documentaryEngine ===
        MODULAR_DOCUMENTARY_ENGINE &&
      (!input.pacingProfileId || !supportsCalibratedPacing(input.brief))
    )
      ctx.addIssue({
        code: "custom",
        path: ["pacingProfileId"],
        message:
          "Modular generation requires calibrated English documentary pacing.",
      });
  });
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectRevision = z.infer<typeof ProjectRevisionSchema>;
export type JobInput = z.infer<typeof JobInputSchema>;
