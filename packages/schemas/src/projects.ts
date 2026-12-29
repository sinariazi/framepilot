import { z } from "zod";
import { IdSchema, TimestampSchema, VersionSchema } from "./primitives.ts";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  isDocumentaryDuration,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  isMixedAuthoredVisualPolicy,
} from "./storyboard.ts";
import { SceneProposalRequestSchema } from "./scene-proposals.ts";
import {
  NarrationSettingsSchema,
  LegacyNarrationSettingsSchema,
  QWEN_AUTHORED_VOICE_ID,
} from "./media.ts";
import {
  ActiveHostedGenerationIdentitySchema,
  HistoricalHostedGenerationIdentitySchema,
  HOSTED_MODEL_CATALOG,
  GPT5_DIRECTOR_MODEL,
  isTechnicalDocumentaryHostedModel,
  LEGACY_HOSTED_RUN_BUDGET_NANO_USD,
  MAX_HOSTED_RUN_BUDGET_NANO_USD,
} from "./ai-models.ts";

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

// Server-owned import receipt, never an inference job or provider grant.
export const AUTHORED_TECHNICAL_STORYBOARD_VERSION =
  "authored-technical-storyboard-v1/fp059-pacing-v1";
export const MICHAEL_AUTHORED_PACING_PROFILE_ID =
  "kokoro-am-michael-en-us-1.0-authored-v1";
export const MICHAEL_AUTHORED_STORYBOARD_VERSION =
  "authored-technical-storyboard-v1/michael-pacing-v1";
export const QWEN_AUTHORED_PACING_PROFILE_ID =
  "qwen-sina-clone-en-us-1.0-authored-v1";
export const QWEN_AUTHORED_STORYBOARD_VERSION =
  "authored-technical-storyboard-v1/qwen-pacing-v1";
export const AuthoredPacingProfileIdSchema = z.enum([
  DOCUMENTARY_PACING_PROFILE_ID,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
]);
export type AuthoredPacingProfileId = z.infer<
  typeof AuthoredPacingProfileIdSchema
>;
export const authoredPacingVersion = (id: AuthoredPacingProfileId) =>
  id === MICHAEL_AUTHORED_PACING_PROFILE_ID
    ? MICHAEL_AUTHORED_STORYBOARD_VERSION
    : id === QWEN_AUTHORED_PACING_PROFILE_ID
      ? QWEN_AUTHORED_STORYBOARD_VERSION
      : AUTHORED_TECHNICAL_STORYBOARD_VERSION;
export function authoredNarrationSettings(id: AuthoredPacingProfileId) {
  return NarrationSettingsSchema.parse({
    voiceId:
      id === MICHAEL_AUTHORED_PACING_PROFILE_ID
        ? "am_michael"
        : id === QWEN_AUTHORED_PACING_PROFILE_ID
          ? QWEN_AUTHORED_VOICE_ID
          : "af_sarah",
    speed: 1,
  });
}
export const AuthoredStoryboardRecordSchema = z.strictObject({
  kind: z.literal("externally-authored-storyboard"),
  version: z.literal(1),
  storyboardSha256: z.string().regex(/^[a-f0-9]{64}$/),
  pacingProfileId: AuthoredPacingProfileIdSchema,
});
export const isAuthoredStoryboardRecord = (value: unknown) =>
  AuthoredStoryboardRecordSchema.safeParse(value).success;

// The immutable prompt version survives a fork even when generation_result is null.
export function resolveAuthoredPacingProfile(source: {
  promptVersion?: string;
  generationResult: unknown;
  sourceRevisionId?: string | null;
}): AuthoredPacingProfileId | undefined {
  const marker = source.promptVersion;
  const receipt = AuthoredStoryboardRecordSchema.safeParse(
    source.generationResult,
  );
  const expected =
    marker === AUTHORED_TECHNICAL_STORYBOARD_VERSION
      ? DOCUMENTARY_PACING_PROFILE_ID
      : marker === MICHAEL_AUTHORED_STORYBOARD_VERSION
        ? MICHAEL_AUTHORED_PACING_PROFILE_ID
        : marker === QWEN_AUTHORED_STORYBOARD_VERSION
          ? QWEN_AUTHORED_PACING_PROFILE_ID
          : undefined;
  if (!expected) {
    if (
      receipt.success ||
      marker?.startsWith("authored-technical-storyboard-v1/")
    )
      throw Error("Authored storyboard pacing provenance changed.");
    return undefined;
  }
  if (receipt.success && receipt.data.pacingProfileId === expected)
    return expected;
  if (source.sourceRevisionId && source.generationResult == null)
    return expected;
  throw Error("Missing or invalid authored storyboard pacing receipt.");
}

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

const LocalGenerationSelectionSchema = z.strictObject({
  provider: z.literal("ollama"),
  documentaryEngine: DocumentaryEngineSchema.optional(),
});
const hostedGrantFields = {
  provider: z.literal("vercel-ai-gateway"),
  documentaryEngine: DocumentaryEngineSchema.optional(),
  authorized: z.literal(true),
  recoverSettledAttempts: z.literal(true).optional(),
  rates: z.strictObject({
    inputNanoUsd: z.number().int().min(1).max(1_000_000),
    outputNanoUsd: z.number().int().min(1).max(1_000_000),
    verifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
};

function validateHostedRecovery(
  selection: {
    recoverSettledAttempts?: true;
    documentaryEngine?: z.infer<typeof DocumentaryEngineSchema>;
  },
  ctx: z.RefinementCtx,
) {
  if (
    selection.recoverSettledAttempts &&
    selection.documentaryEngine !== MICRO_DOCUMENTARY_ENGINE
  )
    ctx.addIssue({
      code: "custom",
      path: ["recoverSettledAttempts"],
      message: "Hosted recovery requires the micro documentary engine.",
    });
}

const ActiveHostedGenerationSelectionSchema = z
  .strictObject({
    ...hostedGrantFields,
    ...ActiveHostedGenerationIdentitySchema.shape,
    budgetNanoUsd: z.number().int().min(1).max(MAX_HOSTED_RUN_BUDGET_NANO_USD),
  })
  .superRefine(validateHostedRecovery)
  .superRefine(({ model, rates }, ctx) => {
    const floor = HOSTED_MODEL_CATALOG[model];
    if (
      rates.inputNanoUsd < floor.inputNanoUsd ||
      rates.outputNanoUsd < floor.outputNanoUsd
    )
      ctx.addIssue({
        code: "custom",
        path: ["rates"],
        message:
          "Hosted rates must cover the selected model's reservation floors.",
      });
  });

export const ActiveGenerationSelectionSchema = z.discriminatedUnion(
  "provider",
  [LocalGenerationSelectionSchema, ActiveHostedGenerationSelectionSchema],
);
export type ActiveGenerationSelection = z.infer<
  typeof ActiveGenerationSelectionSchema
>;

const HistoricalHostedGenerationSelectionSchema = z
  .strictObject({
    ...hostedGrantFields,
    ...HistoricalHostedGenerationIdentitySchema.shape,
    budgetNanoUsd: z
      .number()
      .int()
      .min(1)
      .max(LEGACY_HOSTED_RUN_BUDGET_NANO_USD),
  })
  .superRefine(validateHostedRecovery);

// Immutable jobs may still contain the original non-secret authorization.
export const GenerationSelectionSchema = z.union([
  ActiveGenerationSelectionSchema,
  HistoricalHostedGenerationSelectionSchema,
]);
export type GenerationSelection = z.infer<typeof GenerationSelectionSchema>;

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
      automaticPrivateExport: z.literal(true).optional(),
      generationSelection: GenerationSelectionSchema.optional(),
      pacingProfileId: PacingProfileIdSchema.optional(),
      // Server-derived predecessor, never supplied by a generation form.
      technicalRecoverySourceJobId: IdSchema.optional(),
    }),
    z.strictObject({
      ...job,
      kind: z.literal("regenerate-scene"),
      ...SceneProposalRequestSchema.shape,
    }),
    z.strictObject({
      ...job,
      kind: z.literal("prepare-media"),
      automaticPrivateExport: z.literal(true).optional(),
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
      narrationSettings: LegacyNarrationSettingsSchema,
    }),
    z.strictObject({
      ...job,
      kind: z.literal("render"),
      manifestId: IdSchema,
      automaticPrivateExport: z.literal(true).optional(),
    }),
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
      isMixedAuthoredVisualPolicy(input.brief.documentaryVisualPolicy)
    )
      ctx.addIssue({
        code: "custom",
        path: ["brief", "documentaryVisualPolicy"],
        message:
          "Authored video does not support automatic storyboard generation.",
      });
    if (
      input.kind === "generate-storyboard" &&
      input.technicalRecoverySourceJobId &&
      (input.brief.documentaryVisualPolicy !==
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY ||
        input.generationSelection?.provider !== "vercel-ai-gateway" ||
        input.generationSelection.model !== GPT5_DIRECTOR_MODEL ||
        input.generationSelection.documentaryEngine ||
        input.pacingProfileId !== DOCUMENTARY_PACING_PROFILE_ID ||
        input.automaticPrivateExport)
    )
      ctx.addIssue({
        code: "custom",
        path: ["technicalRecoverySourceJobId"],
        message:
          "Technical recovery requires the calibrated GPT-5 hybrid route.",
      });
    if (
      input.kind === "generate-storyboard" &&
      input.brief.documentaryVisualPolicy ===
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
      (!input.generationSelection ||
        (input.generationSelection.provider === "vercel-ai-gateway" &&
          !isTechnicalDocumentaryHostedModel(
            input.generationSelection.model,
          )) ||
        input.generationSelection.documentaryEngine ||
        input.pacingProfileId !== DOCUMENTARY_PACING_PROFILE_ID ||
        input.automaticPrivateExport)
    )
      ctx.addIssue({
        code: "custom",
        path: ["generationSelection"],
        message:
          "Technical documentaries require local or approved hosted section generation and calibrated pacing.",
      });
    if (
      input.kind === "generate-storyboard" &&
      input.automaticPrivateExport &&
      (input.generationSelection?.provider !== "ollama" ||
        input.generationSelection.documentaryEngine ||
        input.pacingProfileId ||
        input.brief.targetDurationSec < 30 ||
        input.brief.targetDurationSec > 90 ||
        !["en", "en-us"].includes(input.brief.language.toLowerCase()))
    )
      ctx.addIssue({
        code: "custom",
        path: ["automaticPrivateExport"],
        message:
          "Automatic private export requires a local English short draft (30–90s).",
      });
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
