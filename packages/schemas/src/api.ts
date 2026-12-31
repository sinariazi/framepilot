import { NARRATION_REFORMULATION_POLICY } from "./narration-reformulation.ts";
import { z } from "zod";
import { IdSchema, TimestampSchema } from "./primitives.ts";
import {
  CreativeBriefSchema,
  supportsInitialDraftDuration,
  supportsAuthoredNativeDuration,
  isAuthoredNativeVisualPolicy,
  isMixedAuthoredVisualPolicy,
  ThemeSchema,
  StoryboardSchema,
} from "./storyboard.ts";
import {
  ProjectSchema,
  ProjectRevisionSchema,
  RegenerateMediaRequestSchema,
  ActiveGenerationSelectionSchema,
  GenerationSelectionSchema,
  PacingProfileIdSchema,
  AuthoredPacingProfileIdSchema,
  MODULAR_DOCUMENTARY_ENGINE,
} from "./projects.ts";

import { VideoManifestSchema } from "./manifest.ts";
import { MAX_RENDER_ELAPSED_MS } from "./render-limits.ts";
import {
  AssetSchema,
  CaptionSchema,
  NarrationSettingsSchema,
} from "./media.ts";
import {
  SceneProposalRequestSchema,
  SceneProposalRecordSchema,
  SceneProposalDecisionSchema,
  compatibleCorrectionRequest,
} from "./scene-proposals.ts";

export const EditVersionSchema = z.number().int().min(1).max(2147483647);
export const EditStoryboardRequestSchema = z.strictObject({
  expectedVersion: EditVersionSchema,
  storyboard: StoryboardSchema,
});
export const ApproveRevisionRequestSchema = z.strictObject({
  expectedVersion: EditVersionSchema,
});
export const NarrationReformulationRequestSchema = z.strictObject({
  policy: z.literal(NARRATION_REFORMULATION_POLICY),
  sceneId: IdSchema,
  original: z.string().min(1).max(10000),
  proposed: z.string().min(1).max(10000),
});
export type NarrationReformulationRequest = z.infer<
  typeof NarrationReformulationRequestSchema
>;
export const ForkRevisionRequestSchema = z.strictObject({
  theme: ThemeSchema.optional(),
  reformulation: NarrationReformulationRequestSchema.optional(),
});
export const RevisionStateResponseSchema = z.strictObject({
  revision: ProjectRevisionSchema,
  editVersion: EditVersionSchema,
  provenance: z.strictObject({
    model: z.string().max(200).optional(),
    promptVersion: z.string().max(80).optional(),
  }),
});
export const JobStageSchema = z.strictObject({
  id: IdSchema,
  status: z.enum(["queued", "running", "completed", "failed", "cancelled"]),
  attempt: z.number().int().min(0).max(5),
  maxAttempts: z.number().int().min(1).max(5),
  progress: z.number().int().min(0).max(100),
  errorCode: z
    .enum([
      "HANDLER_FAILED",
      "INTERRUPTED",
      "PERMANENT_FAILURE",
      "LEASE_EXPIRED",
      "QWEN_SWAP",
      "QWEN_MEMORY",
      "QWEN_DISK",
      "QWEN_BUSY",
      "QWEN_DIAGNOSTICS",
      "QWEN_SWAP_GROWTH",
      "QWEN_MEMORY_DURING",
      "QWEN_DISK_DURING",
      "QWEN_RUNTIME",
      "QWEN_TIMEOUT",
      "QWEN_AUDIO",
      "QWEN_SYNTHESIS",
    ])
    .optional(),
  cancelRequestedAt: TimestampSchema.optional(),
  finishedAt: TimestampSchema.optional(),
});
export const WorkflowStageKindSchema = z.enum([
  "generate-storyboard",
  "prepare-media",
  "render",
]);
export const JobKindSchema = z.enum([
  ...WorkflowStageKindSchema.options,
  "prepare-brand-media",
  "render-brand",
  "regenerate-scene",
  "voice-preview",
  "regenerate-media",
]);
export const SubmitJobRequestSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("generate-storyboard"),
      generationSelection: ActiveGenerationSelectionSchema.optional(),
      pacingProfileId: PacingProfileIdSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("prepare-media"),
      narrationSettings: NarrationSettingsSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("render"),
      expectedManifestId: IdSchema.optional(),
    }),
  ])
  .superRefine((request, ctx) => {
    if (
      request.kind === "generate-storyboard" &&
      request.generationSelection?.documentaryEngine ===
        MODULAR_DOCUMENTARY_ENGINE &&
      !request.pacingProfileId
    )
      ctx.addIssue({
        code: "custom",
        path: ["pacingProfileId"],
        message: "Modular generation requires calibrated documentary pacing.",
      });
  });
export const SubmitJobResponseSchema = z.strictObject({
  jobId: IdSchema,
  revisionId: IdSchema,
  kind: JobKindSchema,
});
export const CancelJobRequestSchema = z.strictObject({});
export const JobDetailResponseSchema = JobStageSchema.extend({
  projectId: IdSchema,
  revisionId: IdSchema,
  kind: JobKindSchema,
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  availableAt: TimestampSchema,
});
export const MediaRegenerationResponseSchema = z
  .strictObject({
    job: JobDetailResponseSchema,
    request: RegenerateMediaRequestSchema,
  })
  .refine((value) => value.job.kind === "regenerate-media");
export type MediaRegenerationResponse = z.infer<
  typeof MediaRegenerationResponseSchema
>;
export const VoicePreviewResponseSchema = z
  .strictObject({
    job: JobDetailResponseSchema,
    narrationSettings: NarrationSettingsSchema,
    assetId: IdSchema.nullable(),
  })
  .refine(
    (value) =>
      value.job.kind === "voice-preview" &&
      (value.job.status === "completed") === (value.assetId !== null),
  );
export type VoicePreviewResponse = z.infer<typeof VoicePreviewResponseSchema>;
export const SceneProposalJobSchema = z
  .strictObject({
    job: JobDetailResponseSchema,
    request: SceneProposalRequestSchema,
    proposal: SceneProposalRecordSchema.nullable(),
  })
  .refine(
    (value) =>
      value.job.kind === "regenerate-scene" &&
      (value.job.status === "completed") === (value.proposal !== null) &&
      (!value.proposal ||
        (value.proposal.jobId === value.job.id &&
          value.proposal.projectId === value.job.projectId &&
          value.proposal.revisionId === value.job.revisionId &&
          value.proposal.sceneId === value.request.sceneId &&
          value.proposal.expectedVersion === value.request.expectedVersion &&
          value.proposal.instructions === value.request.instructions &&
          compatibleCorrectionRequest(
            value.proposal.correction,
            value.request.correction,
          ))),
    { message: "Inconsistent scene proposal job." },
  );
export const SceneProposalListResponseSchema = z.strictObject({
  jobs: z.array(SceneProposalJobSchema).max(50),
  hasMore: z.boolean(),
});
export const SceneProposalDecisionRequestSchema = z.strictObject({
  decision: SceneProposalDecisionSchema,
});
export type SceneProposalJob = z.infer<typeof SceneProposalJobSchema>;
export type SceneProposalListResponse = z.infer<
  typeof SceneProposalListResponseSchema
>;
export const JobEventSchema = z.strictObject({
  attempt: z.number().int().min(0).max(5),
  event: z.enum([
    "queued",
    "claimed",
    "progress",
    "cancel-requested",
    "completed",
    "failed",
    "cancelled",
    "retry",
  ]),
  status: JobStageSchema.shape.status,
  progress: JobStageSchema.shape.progress,
  errorCode: JobStageSchema.shape.errorCode.unwrap().nullable(),
  createdAt: TimestampSchema,
});
export const JobEventsResponseSchema = z.strictObject({
  jobId: IdSchema,
  events: z.array(JobEventSchema),
});
const CaptionRecoveryHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const CaptionRecoveryRequestSchema = z.strictObject({
  sceneId: IdSchema,
  audioAssetId: IdSchema,
  audioSha256: CaptionRecoveryHashSchema,
  rawSha256: CaptionRecoveryHashSchema,
  confirmed: z.literal(true),
  texts: z.array(z.string().trim().min(1).max(120)).min(1).max(64),
});
export type CaptionRecoveryRequest = z.infer<
  typeof CaptionRecoveryRequestSchema
>;
export const CaptionRecoveryReceiptSchema = CaptionRecoveryRequestSchema.extend(
  {
    schemaVersion: z.literal(1),
    revisionId: IdSchema,
    reviewedAt: TimestampSchema,
    rawRecord: z.strictObject({
      schemaVersion: z.literal(1),
      sceneId: IdSchema,
      narrationHash: CaptionRecoveryHashSchema,
      language: z.string().min(1).max(100),
      audioAssetId: IdSchema,
      audioSha256: CaptionRecoveryHashSchema,
      audioDurationMs: z.number().int().positive(),
      provider: z.string().min(1).max(100),
      cues: z.array(CaptionSchema).min(1).max(64),
    }),
  },
);
export type CaptionRecoveryReceipt = z.infer<
  typeof CaptionRecoveryReceiptSchema
>;
export const CaptionRecoveryResponseSchema = z.strictObject({
  saved: z.literal(true),
});
export const CaptionRecoveryEvidenceSchema = z.strictObject({
  audioAssetId: IdSchema,
  audioSha256: CaptionRecoveryHashSchema,
  rawSha256: CaptionRecoveryHashSchema,
  rawCues: z.array(CaptionSchema).min(1).max(64),
});
export const RevisionDetailResponseSchema = RevisionStateResponseSchema.extend({
  theme: ThemeSchema,
  sourceRevisionId: IdSchema.nullable(),
  authoredStoryboard: z.literal(true).optional(),
  authoredPacingProfileId: AuthoredPacingProfileIdSchema.optional(),
  generation: JobStageSchema.nullable(),
  generationSelection: GenerationSelectionSchema.optional(),
  technicalHostedRecoveryRequired: z.literal(true).optional(),
  automaticPrivateExport: z.literal(true).optional(),
  pacingProfileId: PacingProfileIdSchema.optional(),
  media: JobStageSchema.nullable(),
  narrationSettings: NarrationSettingsSchema.optional(),
  render: JobStageSchema.nullable(),
  manifestId: IdSchema.nullable(),
  exportId: IdSchema.nullable(),
  preparedScenes: z.number().int().min(0).max(120),
  preparedSpeechScenes: z.number().int().min(0).max(120).optional(),
  captionRecoveredScenes: z.array(IdSchema).max(120).optional(),
  captionIssues: z
    .array(
      z.strictObject({
        sceneId: IdSchema,
        sceneIndex: z.number().int().min(1).max(120),
        phase: z.enum([
          "caption-reconciliation",
          "caption-anchors",
          "caption-checkpoint",
        ]),
        reason: z.string().min(1).max(300),
        script: z.string().max(2400),
        rawTranscript: z.string().max(90300),
        audioAssetId: IdSchema.optional(),
        recovery: CaptionRecoveryEvidenceSchema.optional(),
      }),
    )
    .max(120)
    .optional(),
});
export const ForkRevisionResponseSchema = z.strictObject({
  projectId: IdSchema,
  revisionId: IdSchema,
  sourceRevisionId: IdSchema,
  editVersion: EditVersionSchema,
});
export const FrozenManifestResponseSchema = z.strictObject({
  manifest: VideoManifestSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  createdAt: TimestampSchema,
});

export const CreateProjectRequestSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(160),
    brief: CreativeBriefSchema,
    theme: ThemeSchema,
    automaticPrivateExport: z.literal(true).optional(),
  })
  .superRefine(({ brief, theme, automaticPrivateExport }, ctx) => {
    if (
      automaticPrivateExport &&
      (brief.targetDurationSec < 30 ||
        brief.targetDurationSec > 90 ||
        isMixedAuthoredVisualPolicy(brief.documentaryVisualPolicy))
    )
      ctx.addIssue({
        code: "custom",
        path: ["automaticPrivateExport"],
        message: "Automatic private export supports 30–90 seconds.",
      });
    if (
      brief.themeId !== theme.id ||
      brief.visualStyle !== theme.visualStyle ||
      !["en", "en-us"].includes(brief.language.toLowerCase()) ||
      !(isAuthoredNativeVisualPolicy(brief.documentaryVisualPolicy)
        ? supportsAuthoredNativeDuration(brief.targetDurationSec) &&
          !theme.brandPresentation
        : supportsInitialDraftDuration(brief.targetDurationSec)) ||
      !brief.topic.trim() ||
      !brief.audience.trim()
    )
      ctx.addIssue({
        code: "custom",
        path: ["brief"],
        message: isAuthoredNativeVisualPolicy(brief.documentaryVisualPolicy)
          ? "Authored native video requires a matching compatible theme, English and 5–1200 seconds."
          : "Workflow requires matching theme, English and a duration of 5–120 or 900–1200 seconds.",
      });
  });
export const ListRequestSchema = z.strictObject({
  limit: z.number().int().min(1).max(100),
  after: IdSchema.optional(),
});
export const RevisionSummarySchema = z.strictObject({
  id: IdSchema,
  revisionNumber: z.number().int().positive(),
  status: z.enum(["draft", "approved"]),
});
export const CreateProjectResponseSchema = z.strictObject({
  projectId: IdSchema,
  revisionId: IdSchema,
});
export const RenameVideoRequestSchema = z.strictObject({
  title: z.string().trim().min(1).max(160),
  expectedTitle: z.string().min(1).max(160),
});
export const DeleteVideoRequestSchema = z.strictObject({
  expectedTitle: z.string().min(1).max(160),
});
export const VideoTrashResponseSchema = z.strictObject({
  projectId: IdSchema,
  trashed: z.boolean(),
});
export const ProjectPurgePlanSchema = z.strictObject({
  projectId: IdSchema,
  title: z.string().min(1).max(160),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  exportCount: z.number().int().min(0).max(100),
  retainedAssetCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  reclaimableBytes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
export const ProjectPurgeRequestSchema = z.strictObject({
  digest: ProjectPurgePlanSchema.shape.digest,
  confirmation: z.literal("DELETE PERMANENTLY"),
});
export const ProjectPurgeResultSchema = z.strictObject({
  projectId: IdSchema,
  cleanupComplete: z.boolean(),
});
export const ProjectPurgePendingSchema = z.strictObject({
  pending: z
    .array(
      z.strictObject({
        projectId: IdSchema,
        title: z.string().min(1).max(160),
      }),
    )
    .max(100),
});
export const ProjectPurgeBatchPlanSchema = z.strictObject({
  digest: ProjectPurgePlanSchema.shape.digest,
  projects: z.array(ProjectPurgePlanSchema).min(1).max(50),
  reclaimableBytes: ProjectPurgePlanSchema.shape.reclaimableBytes,
});
export const ProjectPurgeBatchResultSchema = z.strictObject({
  projectIds: z.array(IdSchema).min(1).max(50),
  pendingIds: z.array(IdSchema).max(50),
});
export type ProjectPurgeBatchPlan = z.infer<typeof ProjectPurgeBatchPlanSchema>;
export type ProjectPurgePlan = z.infer<typeof ProjectPurgePlanSchema>;
export const ProjectListResponseSchema = z.strictObject({
  projects: z.array(ProjectSchema),
  nextCursor: IdSchema.nullable(),
});
export const ProjectDetailResponseSchema = z.strictObject({
  project: ProjectSchema,
  revisions: z.array(RevisionSummarySchema),
  nextCursor: IdSchema.nullable(),
});
export const ApiErrorCodeSchema = z.enum([
  "INVALID_REQUEST",
  "FORBIDDEN",
  "NOT_FOUND",
  "METHOD_NOT_ALLOWED",
  "PAYLOAD_TOO_LARGE",
  "REQUEST_TIMEOUT",
  "UNSUPPORTED_MEDIA_TYPE",
  "CONFLICT",
  "INTERNAL_ERROR",
]);
export const ApiErrorSchema = z.strictObject({
  error: z.strictObject({ code: ApiErrorCodeSchema, message: z.string() }),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequestSchema>;
export type CreateProjectResponse = z.infer<typeof CreateProjectResponseSchema>;
export type ProjectListResponse = z.infer<typeof ProjectListResponseSchema>;
export type ProjectDetailResponse = z.infer<typeof ProjectDetailResponseSchema>;
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export type EditStoryboardRequest = z.infer<typeof EditStoryboardRequestSchema>;
export type ApproveRevisionRequest = z.infer<
  typeof ApproveRevisionRequestSchema
>;
export type ForkRevisionRequest = z.infer<typeof ForkRevisionRequestSchema>;
export type RevisionStateResponse = z.infer<typeof RevisionStateResponseSchema>;
export type RevisionDetailResponse = z.infer<
  typeof RevisionDetailResponseSchema
>;
export type ForkRevisionResponse = z.infer<typeof ForkRevisionResponseSchema>;
export type FrozenManifestResponse = z.infer<
  typeof FrozenManifestResponseSchema
>;

export type SubmitJobRequest = z.infer<typeof SubmitJobRequestSchema>;
export type SubmitJobResponse = z.infer<typeof SubmitJobResponseSchema>;
export type JobDetailResponse = z.infer<typeof JobDetailResponseSchema>;
export type JobEventsResponse = z.infer<typeof JobEventsResponseSchema>;

export const ExportFileNameSchema = z.enum([
  "approval.json",
  "captions.srt",
  "captions.vtt",
  "ffprobe.json",
  "manifest.json",
  "render-props.json",
  "verification.json",
  "video.mp4",
]);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const FileFingerprintSchema = z.strictObject({
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(512 * 1024 * 1024),
  sha256,
});
export const ExportArtifactMetadataSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    manifestSha256: sha256,
    files: z.record(ExportFileNameSchema, FileFingerprintSchema),
    video: z.strictObject({
      codec: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      fps: z.number().positive(),
      frames: z.number().int().positive(),
      durationSec: z.number().positive(),
      audioCodec: z.string(),
      audioSampleRate: z.number().int().positive(),
      audioChannels: z.number().int().positive(),
      audioDurationSec: z.number().positive(),
      containerDurationSec: z.number().positive(),
    }),
    renderElapsedMs: z.number().int().min(0).max(MAX_RENDER_ELAPSED_MS),
    decodedPeakDbfs: z.number().min(-60).max(0),
    modelRelease: z
      .enum(["not-loaded", "released", "unconfirmed", "unavailable"])
      .optional(),
  })
  .superRefine((metadata, ctx) => {
    for (const name of ExportFileNameSchema.options) {
      const file = metadata.files[name];
      if (
        !file ||
        file.sizeBytes >
          (name === "video.mp4" ? 512 * 1024 * 1024 : 2 * 1024 * 1024)
      )
        ctx.addIssue({
          code: "custom",
          path: ["files", name],
          message: "Invalid artifact size.",
        });
    }
  });
export const ExportDetailResponseSchema = z.strictObject({
  id: IdSchema,
  jobId: IdSchema,
  manifest: VideoManifestSchema,
  manifestSha256: sha256,
  createdAt: TimestampSchema,
  artifacts: ExportArtifactMetadataSchema.nullable(),
});
export const RenderHistoryEntrySchema = z
  .strictObject({
    job: JobDetailResponseSchema,
    revisionNumber: z.number().int().positive(),
    manifestId: IdSchema,
    exportId: IdSchema.nullable(),
    output: z
      .strictObject({
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        durationSec: z.number().positive(),
        sizeBytes: z.number().int().positive(),
      })
      .nullable(),
  })
  .superRefine((entry, ctx) => {
    if (
      entry.job.kind !== "render" ||
      (entry.exportId && entry.job.status !== "completed") ||
      (entry.output && !entry.exportId)
    )
      ctx.addIssue({
        code: "custom",
        message: "Inconsistent render history entry.",
      });
  });
export const RenderHistoryResponseSchema = z.strictObject({
  entries: z.array(RenderHistoryEntrySchema).max(100),
  nextCursor: IdSchema.nullable(),
});
export type RenderHistoryResponse = z.infer<typeof RenderHistoryResponseSchema>;
export const AssetDetailResponseSchema = AssetSchema;
export type ExportFileName = z.infer<typeof ExportFileNameSchema>;
export type ExportDetailResponse = z.infer<typeof ExportDetailResponseSchema>;
export type FileFingerprint = z.infer<typeof FileFingerprintSchema>;
