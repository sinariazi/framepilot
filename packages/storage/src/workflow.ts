import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "pg";
import {
  CreativeBriefSchema,
  confirmedNarrationReformulation,
  type NarrationReformulationRequest,
  CreateNativeVideoRequestSchema,
  AuthoredStoryboardRecordSchema,
  isAuthoredStoryboardRecord,
  authoredPacingVersion,
  authoredNarrationSettings,
  resolveAuthoredPacingProfile,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_PACING_PROFILE_ID,
  QWEN_AUTHORED_VOICE_ID,
  type AuthoredPacingProfileId,
  LegacyNarrationSettingsSchema,
  CreateProjectRequestSchema,
  productionVisualBrief,
  productionVisualIssue,
  isDocumentaryDuration,
  supportsInitialDraftDuration,
  BrandRenderPlanSchema,
  type BrandRenderPlan,
  applyBrandPresetToDraft,
  CaptionEditRequestSchema,
  IllustrationEditRequestSchema,
  replaceSceneIllustration,
  type IllustrationEditRequest,
  RegenerateMediaRequestSchema,
  type RegenerateMediaRequest,
  replaceSceneCaptions,
  type CaptionEditRequest,
  ThemeSchema,
  StoryboardSchema,
  ProjectRevisionSchema,
  VideoManifestSchema,
  AssetSchema,
  IdSchema,
  JobInputSchema,
  ActiveGenerationSelectionSchema,
  MODULAR_DOCUMENTARY_ENGINE,
  MICRO_DOCUMENTARY_ENGINE,
  PacingProfileIdSchema,
  supportsCalibratedPacing,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  isMixedAuthoredVisualPolicy,
  isAuthoredNativeVisualPolicy,
  AUTHORED_ILLUSTRATED_VISUAL_POLICY,
  GPT5_DIRECTOR_MODEL,
  isTechnicalDocumentaryHostedModel,
  DOCUMENTARY_PACING_PROFILE_ID,
  type PacingProfileId,
  type GenerationSelection,
  NarrationSettingsSchema,
  DEFAULT_NARRATION_SETTINGS,
  type NarrationSettings,
  SceneProposalListResponseSchema,
  SceneProposalRequestSchema,
  SceneProposalResultSchema,
  SceneProposalRecordSchema,
  SceneProposalDecisionSchema,
  correctionWordCount,
  validCorrectionTarget,
  compatibleCorrectionRequest,
  validDocumentaryRewrite,
  type SceneProposalRequest,
  type SceneProposalResult,
  type SceneProposalRecord,
  type SceneProposalDecision,
  type CreativeBrief,
  type Theme,
  type Storyboard,
  type VideoManifest,
  type JobInput,
  type Asset,
} from "@framepilot/schemas";
import { transaction } from "./database.ts";
import { repositories, manifestHash } from "./repositories.ts";
import {
  ProjectLifecycle,
  matchApprovedManifest,
  validateProvenance,
  forkDraftInTransaction,
} from "./lifecycle.ts";
import {
  DurableJobQueue,
  decodeQueueJob,
  type QueueJobRow,
  leaseFor,
  boundedInt,
  type QueueJob,
  type QueueCompletion,
  type JobKind,
} from "./queue.ts";

import { artifactHash, checkedCacheKey, type CacheKind } from "./cache.ts";
import { RenderAttemptRegistry } from "./render-attempts.ts";
import { readBrandBinding, readExactBrandPreset } from "./brand-presets.ts";
import { prepareChannelVideo, readChannelBinding } from "./channel-profiles.ts";
import { lockCreatorChannelSelection } from "./creator-channels.ts";
import { readExactNativeTheme } from "./creator-native-themes.ts";
import {
  freezeBrandPlan,
  FrozenBrandPlanRepository,
} from "./frozen-brand-plans.ts";
import { matchBrandMediaCheckpoints } from "./brand-media.ts";
import {
  automaticStoryboardIssues,
  automaticDurationWithin,
  enqueueAutomaticStage,
  validateAutomaticPreparation,
  persistAutomaticPreparation,
  type AutomaticNarrationPreparation,
} from "./automatic-private-export.ts";

function hasHostedTechnicalCheckpoint(record: unknown): boolean {
  return Boolean(
    record &&
    typeof record === "object" &&
    "kind" in record &&
    record.kind === "documentary-checkpoint" &&
    "data" in record &&
    record.data &&
    typeof record.data === "object" &&
    "hostedIdentity" in record.data &&
    record.data.hostedIdentity,
  );
}

export function findTechnicalRecoverySource(
  history: readonly {
    id: string;
    status: string;
    input: unknown;
    attempt: number;
    max_attempts: number;
  }[],
  currentJobId: string,
  binding: {
    projectId: string;
    revisionId: string;
    brief: CreativeBrief;
    pacingProfileId?: PacingProfileId;
  },
  selection: GenerationSelection | undefined,
): string {
  const fail = (): never => {
    throw new WorkflowError(
      "Hosted technical recovery requires the unchanged failed GPT-5 draft and its retained checkpoint.",
    );
  };

  if (
    selection?.provider !== "vercel-ai-gateway" ||
    selection.model !== GPT5_DIRECTOR_MODEL ||
    selection.documentaryEngine ||
    history[0]?.id !== currentJobId
  )
    throw new WorkflowError(
      "Select GPT-5 with a fresh bounded grant to recover the retained technical checkpoint.",
    );

  for (const row of history) {
    const input = JobInputSchema.parse(row.input);

    if (
      row.status !== "failed" ||
      input.kind !== "generate-storyboard" ||
      input.projectId !== binding.projectId ||
      input.revisionId !== binding.revisionId ||
      !isDeepStrictEqual(input.brief, binding.brief) ||
      input.pacingProfileId !== binding.pacingProfileId ||
      input.automaticPrivateExport ||
      input.generationSelection?.documentaryEngine
    )
      fail();

    if (input.kind !== "generate-storyboard") fail();
    if (input.kind !== "generate-storyboard")
      throw new Error("Invalid recovery input");

    const prior = input.generationSelection;

    // Earlier incompatible local retries may have changed the current
    // job pointer without modifying the hosted checkpoint.
    if (prior?.provider === "ollama") continue;

    if (
      prior?.provider !== "vercel-ai-gateway" ||
      prior.model !== selection.model ||
      prior.upstream !== selection.upstream ||
      row.attempt !== 1 ||
      row.max_attempts !== 1
    )
      fail();

    return row.id;
  }

  return fail();
}

export class WorkflowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkflowError";
  }
}
type Run = {
  revision_id: string;
  project_id: string;
  theme: unknown;
  source_revision_id: string | null;
  generation_version: number | null;
  generation_job_id: string | null;
  generation_result: unknown;
  media_job_id: string | null;
  manifest_id: string | null;
  render_job_id: string | null;
  export_id: string | null;
};
type MediaRow = { speech: unknown; captions: unknown };

function modularRecordObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new WorkflowError("Invalid modular record.");
  // Match JSONB representation (undefined optional properties are omitted).
  const normalized: unknown = JSON.parse(JSON.stringify(value));
  if (
    !normalized ||
    typeof normalized !== "object" ||
    Array.isArray(normalized)
  )
    throw new WorkflowError("Invalid modular record.");
  return normalized as Record<string, unknown>;
}

function modularRecordStage(value: Record<string, unknown>) {
  const count = modularRecordObject(value.input).sceneCount;
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 8 ||
    !Array.isArray(value.plan) ||
    !Array.isArray(value.scenes) ||
    value.plan.length < 1 ||
    value.plan.length > count ||
    value.scenes.length > count ||
    (value.scenes.length > 0 && value.plan.length !== count) ||
    value.scenes.some(
      (scene: unknown, index) =>
        modularRecordObject(scene).visual === undefined &&
        index !== (value.scenes as unknown[]).length - 1,
    )
  )
    throw new WorkflowError("Invalid modular checkpoint stages.");
  return (
    value.plan.length +
    value.scenes.length +
    value.scenes.filter(
      (scene: unknown) => modularRecordObject(scene).visual !== undefined,
    ).length
  );
}
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new WorkflowError("Required workflow record is missing.");
  return value;
}
async function locked(client: PoolClient, revisionId: string) {
  const r = await client.query<Run>(
    "SELECT * FROM workflow_runs WHERE revision_id=$1 FOR UPDATE",
    [IdSchema.parse(revisionId)],
  );
  return required(r.rows[0]);
}
type ProposalRow = {
  job_id: string;
  project_id: string;
  revision_id: string;
  expected_version: number;
  scene_id: string;
  instructions: string;
  result: unknown;
  decision: string;
  accepted_version: number | null;
  created_at: Date;
  decided_at: Date | null;
};
function decodeProposal(row: ProposalRow): SceneProposalRecord {
  return SceneProposalRecordSchema.parse({
    ...SceneProposalResultSchema.parse(row.result),
    jobId: row.job_id,
    projectId: row.project_id,
    revisionId: row.revision_id,
    expectedVersion: row.expected_version,
    sceneId: row.scene_id,
    instructions: row.instructions,
    decision: row.decision,
    acceptedVersion: row.accepted_version,
    createdAt: row.created_at.toISOString(),
    decidedAt: row.decided_at?.toISOString() ?? null,
  });
}
// Lock in the same project -> revision order as the draft lifecycle.
async function proposalSource(
  client: PoolClient,
  projectId: string,
  revisionId: string,
  request: SceneProposalRequest,
) {
  // Lock the approved source run before the project lock, matching fork's lock
  // order. The draft's source_revision_id is set once on creation.
  let correctionManifest: VideoManifest | undefined;
  if (request.correction) {
    const lineage = await client.query<{ source_revision_id: string | null }>(
      "SELECT source_revision_id FROM workflow_runs WHERE revision_id=$1 AND project_id=$2",
      [revisionId, projectId],
    );
    const sourceId = lineage.rows[0]?.source_revision_id;
    if (!sourceId || sourceId === revisionId)
      throw new WorkflowError("Narration correction source changed.");
    const source = (
      await client.query<Run>(
        "SELECT * FROM workflow_runs WHERE revision_id=$1 AND project_id=$2 FOR SHARE",
        [sourceId, projectId],
      )
    ).rows[0];
    if (
      !source ||
      source.manifest_id !== request.correction.sourceManifestId ||
      !source.media_job_id
    )
      throw new WorkflowError("Narration correction source changed.");
    const repo = repositories(client);
    const media = await repo.jobs.get(source.media_job_id);
    const approved = await repo.revisions.get(sourceId);
    const saved = (
      await client.query<{ manifest: unknown; sha256: string }>(
        "SELECT manifest,sha256 FROM frozen_manifests WHERE id=$1 AND project_id=$2 AND revision_id=$3",
        [request.correction.sourceManifestId, projectId, sourceId],
      )
    ).rows[0];
    if (
      !saved ||
      !approved ||
      approved.status !== "approved" ||
      media?.status !== "completed" ||
      media.input.kind !== "prepare-media"
    )
      throw new WorkflowError("Narration correction source changed.");
    correctionManifest = VideoManifestSchema.parse(saved.manifest);
    if (
      manifestHash(correctionManifest) !== saved.sha256 ||
      correctionManifest.id !== request.correction.sourceManifestId
    )
      throw new WorkflowError("Narration correction source changed.");
    matchApprovedManifest(correctionManifest, approved);
  }
  const project = await client.query<{
    current_draft_revision_id: string | null;
  }>("SELECT current_draft_revision_id FROM projects WHERE id=$1 FOR UPDATE", [
    projectId,
  ]);
  if (project.rows[0]?.current_draft_revision_id !== revisionId)
    throw new WorkflowError("Revision is not the current draft.");
  const version = await client.query<{ edit_version: number }>(
    "SELECT edit_version FROM revisions WHERE id=$1 AND project_id=$2 FOR UPDATE",
    [revisionId, projectId],
  );
  const revision = required(
    await repositories(client).revisions.get(revisionId),
  );
  if (
    version.rows[0]?.edit_version !== request.expectedVersion ||
    revision.status !== "draft" ||
    !revision.storyboard
  )
    throw new WorkflowError("Draft version conflict.");
  const original = revision.storyboard.scenes.find(
    (scene) => scene.id === request.sceneId,
  );
  if (!original)
    throw new WorkflowError("Selected scene is not in the saved storyboard.");
  if (original.type === "diagram" && original.objectAnimation)
    throw new WorkflowError(
      "Remove the explicit animation plan before scene regeneration or narration correction.",
    );
  let measuredAudioMs: number | undefined;
  if (request.correction) {
    const entry = correctionManifest?.scenes.find(
      (scene) => scene.scene.id === request.sceneId,
    );
    if (
      !entry?.audioDurationMs ||
      !entry.audioAssetId ||
      !isDeepStrictEqual(entry.scene, original) ||
      !validCorrectionTarget(
        correctionWordCount(original.narration),
        request.correction.targetWords,
      )
    )
      throw new WorkflowError("Narration correction source changed.");
    measuredAudioMs = entry.audioDurationMs;
  }
  return {
    revision,
    storyboard: revision.storyboard,
    original,
    measuredAudioMs,
  };
}
function replacement(
  board: Storyboard,
  original: SceneProposalResult["original"],
  result: SceneProposalResult,
  targetDurationSec: number,
) {
  if (!isDeepStrictEqual(original, result.original))
    throw new WorkflowError("Scene proposal source changed.");
  if (
    result.correction &&
    isDocumentaryDuration(targetDurationSec) &&
    !validDocumentaryRewrite(
      original.narration,
      result.proposed.narration,
      result.promptVersion,
    )
  )
    throw new WorkflowError(
      "Documentary narration correction violates protected anchors.",
    );
  return StoryboardSchema.parse({
    ...board,
    scenes: board.scenes.map((scene) =>
      scene.id === original.id ? result.proposed : scene,
    ),
  });
}
const columns = {
  "generate-storyboard": "generation_job_id",
  "prepare-media": "media_job_id",
  "prepare-brand-media": "media_job_id",
  render: "render_job_id",
} as const;
export function preserveMediaRetryCheckpoints(
  saved: NarrationSettings | undefined,
  narration: NarrationSettings,
  frozen: boolean,
) {
  return !frozen && saved !== undefined && isDeepStrictEqual(saved, narration);
}

export function canRetry(status: string | null) {
  return status === null || status === "failed" || status === "cancelled";
}
// A completed parent preparation has immutable submitted settings. Do not
// inherit failed/active jobs, unrelated projects or unmeasured ancestors.
async function inheritedNarrationSettings(
  db: Pool | PoolClient,
  run: Run,
): Promise<NarrationSettings | undefined> {
  if (!run.source_revision_id) return undefined;
  const source = (
    await db.query<{ media_job_id: string | null; manifest_id: string | null }>(
      "SELECT w.media_job_id,w.manifest_id FROM workflow_runs w JOIN revisions r ON r.id=w.revision_id AND r.project_id=w.project_id WHERE w.revision_id=$1 AND w.project_id=$2 AND r.status='approved'",
      [run.source_revision_id, run.project_id],
    )
  ).rows[0];
  if (!source?.media_job_id || !source.manifest_id) return undefined;
  const job = await repositories(db).jobs.get(source.media_job_id);
  if (
    job?.status !== "completed" ||
    job.input.kind !== "prepare-media" ||
    job.input.projectId !== run.project_id ||
    job.input.revisionId !== run.source_revision_id
  )
    return undefined;
  return job.input.narrationSettings ?? DEFAULT_NARRATION_SETTINGS;
}

function authoredProfile(promptVersion: string | undefined, run: Run) {
  try {
    return resolveAuthoredPacingProfile({
      promptVersion,
      generationResult: run.generation_result,
      sourceRevisionId: run.source_revision_id,
    });
  } catch (error) {
    throw new WorkflowError(
      error instanceof Error
        ? error.message
        : "Authored storyboard pacing provenance changed.",
    );
  }
}

function checkAuthoredNarration(
  profile: AuthoredPacingProfileId | undefined,
  settings: NarrationSettings,
) {
  if (
    settings.voiceId === "am_michael" &&
    profile !== MICHAEL_AUTHORED_PACING_PROFILE_ID
  )
    throw new WorkflowError(
      "Michael requires a bound authored narration profile.",
    );
  if (
    settings.voiceId === QWEN_AUTHORED_VOICE_ID &&
    profile !== QWEN_AUTHORED_PACING_PROFILE_ID
  )
    throw new WorkflowError(
      "Qwen requires a bound authored narration profile.",
    );
  if (
    profile === QWEN_AUTHORED_PACING_PROFILE_ID &&
    process.env.FRAMEPILOT_ENABLE_QWEN_NARRATION !== "1"
  )
    throw new WorkflowError("Qwen authored narration is not enabled.");
  if (
    profile === MICHAEL_AUTHORED_PACING_PROFILE_ID &&
    process.env.FRAMEPILOT_ENABLE_MICHAEL_NARRATION !== "1"
  )
    throw new WorkflowError("Michael authored narration is not enabled.");
  if (
    profile &&
    !isDeepStrictEqual(settings, authoredNarrationSettings(profile))
  )
    throw new WorkflowError(
      profile === QWEN_AUTHORED_PACING_PROFILE_ID
        ? "Imported calibrated documentary requires Qwen sina_clone_v1 at speed 1."
        : `Imported calibrated documentary requires Kokoro ${authoredNarrationSettings(profile).voiceId} at speed 1.`,
    );
}

export class WorkflowService {
  readonly lifecycle: ProjectLifecycle;
  readonly queue: DurableJobQueue;
  readonly renderAttempts: RenderAttemptRegistry;
  constructor(private readonly pool: Pool) {
    this.lifecycle = new ProjectLifecycle(pool);
    this.queue = new DurableJobQueue(pool);
    this.renderAttempts = new RenderAttemptRegistry(pool, this.queue);
  }
  async create(
    title: string,
    briefInput: CreativeBrief,
    themeInput: Theme,
    automaticPrivateExport?: true,
  ) {
    const brief = productionVisualBrief(CreativeBriefSchema.parse(briefInput)),
      theme = ThemeSchema.parse(themeInput);
    if (isMixedAuthoredVisualPolicy(brief.documentaryVisualPolicy))
      throw new WorkflowError(
        "Authored video requires native storyboard import.",
      );
    if (theme.brandPresentation)
      throw new WorkflowError(
        "Brand presentation requires a saved native theme.",
      );
    if (
      brief.themeId !== theme.id ||
      brief.visualStyle !== theme.visualStyle ||
      !["en", "en-us"].includes(brief.language.toLowerCase()) ||
      !supportsInitialDraftDuration(brief.targetDurationSec) ||
      !brief.topic.trim() ||
      !brief.audience.trim()
    )
      throw new WorkflowError(
        "Workflow requires matching theme, English and a duration of 5–120 or 900–1200 seconds.",
      );
    if (
      automaticPrivateExport &&
      (brief.targetDurationSec < 30 || brief.targetDurationSec > 90)
    )
      throw new WorkflowError(
        "Automatic private export supports 30–90 seconds.",
      );
    return transaction(this.pool, async (client) => {
      const created = await this.createDraft(client, title, brief, theme);
      if (automaticPrivateExport)
        await this.enqueueInitialAutomatic(client, created, brief);
      return created;
    });
  }

  private async enqueueInitialAutomatic(
    client: PoolClient,
    created: { projectId: string; revisionId: string },
    brief: CreativeBrief,
  ) {
    await client.query(
      "UPDATE workflow_runs SET generation_version=(SELECT edit_version FROM revisions WHERE id=$1) WHERE revision_id=$1",
      [created.revisionId],
    );
    await enqueueAutomaticStage(client, {
      schemaVersion: 1,
      ...created,
      kind: "generate-storyboard",
      brief,
      generationSelection: { provider: "ollama" },
      automaticPrivateExport: true,
    });
  }

  // Native themes deliberately represent exactly the existing Theme contract,
  // not a projection of a locked channel profile or a branded render plan.
  // The original job route and automatic progression are unchanged.
  async createNativeVideo(input: unknown) {
    const request = CreateNativeVideoRequestSchema.parse(input);
    if (
      request.authoredPacingProfileId === MICHAEL_AUTHORED_PACING_PROFILE_ID &&
      process.env.FRAMEPILOT_ENABLE_MICHAEL_NARRATION !== "1"
    )
      throw new WorkflowError("Michael authored narration is not enabled.");
    if (
      request.authoredPacingProfileId === QWEN_AUTHORED_PACING_PROFILE_ID &&
      process.env.FRAMEPILOT_ENABLE_QWEN_NARRATION !== "1"
    )
      throw new WorkflowError("Qwen authored narration is not enabled.");
    return transaction(this.pool, async (client) => {
      const stored = await readExactNativeTheme(client, request.reference);
      if (!stored || stored.sha256 !== request.reference.sha256)
        throw new WorkflowError(
          "Reviewed native theme version or digest mismatch.",
        );
      if (request.channelId !== undefined)
        await lockCreatorChannelSelection(
          client,
          request.channelId,
          request.reference,
        );
      if (isAuthoredNativeVisualPolicy(request.brief.documentaryVisualPolicy)) {
        const illustrated =
          request.brief.documentaryVisualPolicy ===
          AUTHORED_ILLUSTRATED_VISUAL_POLICY;
        const theme = stored.preset.theme;

        if (
          theme.brandPresentation ||
          (illustrated
            ? theme.visualStyle !== "psychology-cartoon-v1"
            : theme.visualStyle !== undefined)
        )
          throw new WorkflowError(
            "Authored native video requires the exact compatible native theme.",
          );
      }
      const validated = CreateProjectRequestSchema.parse({
        title: request.title,
        brief: request.brief,
        theme: stored.preset.theme,
        automaticPrivateExport: request.automaticPrivateExport,
      });
      if (
        validated.theme.brandPresentation &&
        validated.brief.targetDurationSec > 120
      )
        throw new WorkflowError(
          "Native brand presentation currently supports short videos only.",
        );
      const brief = productionVisualBrief(validated.brief);
      const authored = request.authoredStoryboard;
      const created = await this.createDraft(
        client,
        validated.title,
        brief,
        validated.theme,
      );
      // Migration 025 requires the first draft to have no storyboard when
      // the immutable native theme is bound. Keep creation, membership,
      // theme binding and authored content in this one transaction.
      if (request.channelId !== undefined)
        await client.query(
          "INSERT INTO creator_channel_projects(project_id,channel_id) VALUES ($1,$2)",
          [created.projectId, request.channelId],
        );
      await client.query(
        "INSERT INTO creator_native_project_themes(project_id,preset_id,version,sha256) VALUES ($1,$2,$3,$4)",
        [
          created.projectId,
          request.reference.presetId,
          request.reference.presetVersion,
          request.reference.sha256,
        ],
      );
      if (authored) {
        const receipt = AuthoredStoryboardRecordSchema.parse({
          kind: "externally-authored-storyboard",
          version: 1,
          storyboardSha256: artifactHash(JSON.parse(JSON.stringify(authored))),
          pacingProfileId:
            request.authoredPacingProfileId ?? DOCUMENTARY_PACING_PROFILE_ID,
        });
        // Import directly into the new draft transaction. No inference job,
        // fake completion event, provider authorization or approval is created.
        const provenance = validateProvenance({
          model: "External storyboard import",
          promptVersion: authoredPacingVersion(receipt.pacingProfileId),
        });
        const saved = await client.query(
          "UPDATE revisions SET storyboard=$2,model=$3,prompt_version=$4 WHERE id=$1 AND status='draft' AND storyboard IS NULL",
          [
            created.revisionId,
            JSON.stringify(authored),
            provenance.model,
            provenance.promptVersion,
          ],
        );
        if (saved.rowCount !== 1)
          throw new WorkflowError(
            "Authored storyboard requires a pristine draft.",
          );
        await client.query(
          "UPDATE workflow_runs SET generation_result=$2 WHERE revision_id=$1",
          [created.revisionId, JSON.stringify(receipt)],
        );
      }
      if (validated.automaticPrivateExport)
        await this.enqueueInitialAutomatic(client, created, brief);
      return { ...created, binding: stored };
    });
  }

  private async createDraft(
    client: PoolClient,
    title: string,
    brief: CreativeBrief,
    theme: Theme,
  ) {
    const repo = repositories(client),
      project = await repo.projects.create(title),
      id = randomUUID();
    const revision = await repo.revisions.create({
      schemaVersion: 1,
      id,
      projectId: project.id,
      revisionNumber: 1,
      status: "draft",
      brief,
      createdAt: new Date().toISOString(),
    });
    await client.query(
      "UPDATE projects SET current_draft_revision_id=$2 WHERE id=$1",
      [project.id, id],
    );
    await client.query(
      "INSERT INTO workflow_runs(revision_id,project_id,theme) VALUES ($1,$2,$3)",
      [id, project.id, JSON.stringify(theme)],
    );
    return { projectId: project.id, revisionId: revision.id };
  }

  // Internal draft creation only. Migration 20 prevents legacy job insertion
  // and edits until profile-aware consumers are qualified.
  async createChannelDraft(
    title: string,
    requestInput: unknown,
    expectedSha256: string,
    creatorChannelId?: string,
  ) {
    return transaction(this.pool, async (client) => {
      const prepared = await prepareChannelVideo(
        client,
        requestInput,
        expectedSha256,
      );
      if (creatorChannelId !== undefined)
        await lockCreatorChannelSelection(client, creatorChannelId, {
          ...prepared.reference,
          sha256: prepared.profileSha256,
        });
      if (!prepared.brief.topic.trim() || !prepared.brief.audience.trim())
        throw new WorkflowError(
          "Channel topic and audience must not be blank.",
        );
      const created = await this.createDraft(
        client,
        title,
        prepared.brief,
        prepared.brand.theme,
      );
      await client.query(
        "INSERT INTO revision_brand_presets(revision_id,preset_id,version) VALUES ($1,$2,$3)",
        [
          created.revisionId,
          prepared.reference.presetId,
          prepared.reference.presetVersion,
        ],
      );
      const binding = required(
        await readChannelBinding(client, created.revisionId),
      );
      if (binding.sha256 !== prepared.profileSha256)
        throw new WorkflowError("Channel binding digest mismatch.");
      if (creatorChannelId !== undefined)
        await client.query(
          "INSERT INTO creator_channel_projects(project_id,channel_id) VALUES ($1,$2)",
          [created.projectId, creatorChannelId],
        );
      return { ...created, binding };
    });
  }

  async getChannelProfile(revisionId: string) {
    return readChannelBinding(this.pool, revisionId);
  }

  async fork(
    approvedRevisionId: string,
    themeInput?: Theme,
    reformulation?: NarrationReformulationRequest,
  ) {
    return transaction(this.pool, async (client) => {
      const source = await locked(client, approvedRevisionId);
      const theme = ThemeSchema.parse(themeInput ?? source.theme);
      const binding = await readBrandBinding(client, source.revision_id);
      if (binding && !isDeepStrictEqual(theme, binding.preset.theme))
        throw new WorkflowError("Fork must preserve the bound brand theme.");
      if (reformulation) {
        const media = source.media_job_id
          ? await repositories(client).jobs.get(source.media_job_id)
          : undefined;
        if (
          binding ||
          !isDeepStrictEqual(theme, ThemeSchema.parse(source.theme)) ||
          source.manifest_id ||
          source.render_job_id ||
          source.generation_job_id ||
          media?.status !== "failed" ||
          media.input.kind !== "prepare-media" ||
          media.input.projectId !== source.project_id ||
          media.input.revisionId !== source.revision_id ||
          media.input.automaticPrivateExport ||
          media.input.narrationSettings?.voiceId !== QWEN_AUTHORED_VOICE_ID
        )
          throw new WorkflowError(
            "Reformulation requires an ordinary failed authored Qwen media revision.",
          );
      }
      const draft = await forkDraftInTransaction(
        client,
        source.project_id,
        source.revision_id,
        reformulation
          ? (board) => {
              const scene = board?.scenes.find(
                (item) => item.id === reformulation.sceneId,
              );
              const proposal =
                scene && confirmedNarrationReformulation(scene, reformulation);
              if (!board || !scene || !proposal)
                throw new WorkflowError(
                  "Narration reformulation is stale or unavailable.",
                );
              return StoryboardSchema.parse({
                ...board,
                scenes: board.scenes.map((item) =>
                  item.id === scene.id
                    ? { ...item, narration: proposal.proposed }
                    : item,
                ),
              });
            }
          : undefined,
      );
      if (
        reformulation &&
        authoredProfile(draft.provenance.promptVersion, source) !==
          QWEN_AUTHORED_PACING_PROFILE_ID
      )
        throw new WorkflowError(
          "Reformulation requires authored Qwen provenance.",
        );
      if (theme.id !== draft.revision.brief.themeId)
        throw new WorkflowError("Fork theme ID must match original brief.");
      await client.query(
        "INSERT INTO workflow_runs(revision_id,project_id,theme,source_revision_id) VALUES ($1,$2,$3,$4)",
        [
          draft.revision.id,
          source.project_id,
          JSON.stringify(theme),
          source.revision_id,
        ],
      );
      if (binding)
        await client.query(
          "INSERT INTO revision_brand_presets(revision_id,preset_id,version) VALUES ($1,$2,$3)",
          [draft.revision.id, binding.preset.theme.id, binding.preset.revision],
        );
      return {
        projectId: source.project_id,
        revisionId: draft.revision.id,
        sourceRevisionId: source.revision_id,
        editVersion: draft.editVersion,
      };
    });
  }
  async getBrandPreset(revisionId: string) {
    return readBrandBinding(this.pool, revisionId);
  }
  async applyBrandPreset(
    revisionId: string,
    expectedVersion: number,
    presetId: string,
    presetVersion: number,
  ) {
    boundedInt(expectedVersion, 1, 2147483646, "draft version");
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId);
      const project = await client.query<{
        current_draft_revision_id: string | null;
      }>(
        "SELECT current_draft_revision_id FROM projects WHERE id=$1 FOR UPDATE",
        [run.project_id],
      );
      if (project.rows[0]?.current_draft_revision_id !== revisionId)
        throw new WorkflowError("Revision is not the current draft.");
      const version = await client.query<{ edit_version: number }>(
        "SELECT edit_version FROM revisions WHERE id=$1 AND project_id=$2 FOR UPDATE",
        [revisionId, run.project_id],
      );
      const repo = repositories(client);
      const revision = required(await repo.revisions.get(revisionId));
      if (
        revision.status !== "draft" ||
        version.rows[0]?.edit_version !== expectedVersion ||
        !revision.storyboard ||
        run.media_job_id ||
        run.manifest_id ||
        run.render_job_id ||
        run.export_id ||
        (!run.source_revision_id &&
          (!run.generation_job_id ||
            (await repo.jobs.get(run.generation_job_id))?.status !==
              "completed"))
      )
        throw new WorkflowError(
          "Brand application requires the current reviewed draft version.",
        );
      const blocked = await client.query(
        `SELECT 1 FROM jobs j LEFT JOIN scene_proposals p ON p.job_id=j.id
         WHERE j.revision_id=$1 AND (j.status IN ('queued','running')
         OR (p.decision='pending' AND p.expected_version=$2)) LIMIT 1`,
        [revisionId, expectedVersion],
      );
      if (blocked.rowCount)
        throw new WorkflowError("Resolve active jobs and current proposals.");
      const selected = await readExactBrandPreset(
        client,
        presetId,
        presetVersion,
      );
      if (!selected) throw new WorkflowError("Brand preset version not found.");
      if (await readChannelBinding(client, revisionId))
        throw new WorkflowError("Channel draft identity is immutable.");
      const projection = applyBrandPresetToDraft(revision, selected.preset);
      // Remove only the draft binding inside this transaction, so the theme
      // consistency guards also cover ordinary edits outside this operation.
      await client.query(
        "DELETE FROM revision_brand_presets WHERE revision_id=$1",
        [revisionId],
      );
      await repo.revisions.updateDraft(projection.revision, expectedVersion);
      await client.query(
        "UPDATE workflow_runs SET theme=$2,updated_at=now() WHERE revision_id=$1",
        [revisionId, JSON.stringify(projection.theme)],
      );
      await client.query(
        "INSERT INTO revision_brand_presets(revision_id,preset_id,version) VALUES ($1,$2,$3)",
        [revisionId, selected.preset.theme.id, selected.preset.revision],
      );
      await client.query("UPDATE projects SET updated_at=now() WHERE id=$1", [
        run.project_id,
      ]);
      return {
        revision: projection.revision,
        editVersion: expectedVersion + 1,
        binding: selected,
      };
    });
  }
  async cached(
    projectId: string,
    kind: CacheKind,
    key: string,
  ): Promise<unknown> {
    const r = await this.pool.query<{ record: unknown; record_sha256: string }>(
      "SELECT record,record_sha256 FROM artifact_cache WHERE project_id=$1 AND kind=$2 AND cache_key=$3",
      [IdSchema.parse(projectId), kind, checkedCacheKey(key)],
    );
    const entry = r.rows[0];
    return entry && artifactHash(entry.record) === entry.record_sha256
      ? entry.record
      : undefined;
  }
  async matchesRegisteredAsset(asset: Asset) {
    return isDeepStrictEqual(
      await repositories(this.pool).assets.get(asset.id),
      asset,
    );
  }
  async get(revisionId: string) {
    const r = await this.pool.query<Run>(
      "SELECT * FROM workflow_runs WHERE revision_id=$1",
      [IdSchema.parse(revisionId)],
    );
    const run = required(r.rows[0]),
      state = await this.lifecycle.getRevision(revisionId);
    const profile = authoredProfile(state.provenance.promptVersion, run);
    const jobs = await Promise.all(
      [run.generation_job_id, run.media_job_id, run.render_job_id].map((id) =>
        id ? this.queue.get(id) : undefined,
      ),
    );
    const safe = jobs.map((job) =>
      job
        ? {
            id: job.id,
            status: job.status,
            attempt: job.attempt,
            maxAttempts: job.maxAttempts,
            progress: job.progress,
            errorCode: job.errorCode,
            cancelRequestedAt: job.cancelRequestedAt,
            finishedAt: job.finishedAt,
          }
        : null,
    );
    const count = await this.pool.query<{ count: string; speech_count: string }>(
      "SELECT count(*) FILTER (WHERE captions IS NOT NULL) AS count, count(*) AS speech_count FROM workflow_scene_media WHERE revision_id=$1",
      [revisionId],
    );
    return {
      projectId: run.project_id,
      revisionId,
      theme: ThemeSchema.parse(run.theme),
      ...state,
      sourceRevisionId: run.source_revision_id,
      ...(!run.generation_job_id && state.revision.storyboard && profile
        ? {
            authoredStoryboard: true as const,
            authoredPacingProfileId: profile,
          }
        : {}),
      generation: safe[0],
      ...(jobs[0]?.input.kind === "generate-storyboard" &&
      jobs[0].input.automaticPrivateExport
        ? { automaticPrivateExport: true as const }
        : {}),
      generationSelection:
        jobs[0]?.input.kind === "generate-storyboard"
          ? jobs[0].input.generationSelection
          : undefined,
      pacingProfileId:
        jobs[0]?.input.kind === "generate-storyboard"
          ? jobs[0].input.pacingProfileId
          : profile === DOCUMENTARY_PACING_PROFILE_ID
            ? DOCUMENTARY_PACING_PROFILE_ID
            : undefined,
      media: safe[1],
      narrationSettings:
        jobs[1]?.input.kind === "prepare-media" ||
        jobs[1]?.input.kind === "prepare-brand-media"
          ? (jobs[1].input.narrationSettings ?? DEFAULT_NARRATION_SETTINGS)
          : profile
            ? authoredNarrationSettings(profile)
            : await inheritedNarrationSettings(this.pool, run),
      render: safe[2],
      ...(state.revision.brief.documentaryVisualPolicy ===
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
      !state.revision.storyboard &&
      hasHostedTechnicalCheckpoint(run.generation_result)
        ? { technicalHostedRecoveryRequired: true as const }
        : {}),
      generationResult: run.generation_result,
      manifestId: run.manifest_id,
      exportId: run.export_id,
      preparedScenes: Number(count.rows[0]?.count ?? 0),
      preparedSpeechScenes: Number(count.rows[0]?.speech_count ?? 0),
    };
  }
  // The application API only exposes jobs belonging to a persisted workflow.
  async listRenderHistory(projectId: string, limit: number, after?: string) {
    const project = IdSchema.parse(projectId);
    boundedInt(limit, 1, 100, "history limit");
    const cursor = after === undefined ? null : IdSchema.parse(after);
    const rows = await this.pool.query<
      QueueJobRow & {
        revision_number: number;
        export_id: string | null;
        metadata: unknown;
        manifest_sha256: string | null;
      }
    >(
      `SELECT j.*,r.revision_number,e.id AS export_id,a.metadata,e.manifest_sha256
       FROM jobs j JOIN workflow_jobs w ON w.job_id=j.id AND w.revision_id=j.revision_id
       JOIN revisions r ON r.id=j.revision_id AND r.project_id=j.project_id
       LEFT JOIN exports e ON e.job_id=j.id AND e.project_id=j.project_id AND e.revision_id=j.revision_id
       LEFT JOIN export_artifacts a ON a.export_id=e.id
       WHERE j.project_id=$1 AND j.kind='render' AND j.queue_managed
       AND ($2::text IS NULL OR (j.created_at,j.id) < (
         SELECT c.created_at,c.id FROM jobs c JOIN workflow_jobs cw ON cw.job_id=c.id AND cw.revision_id=c.revision_id
         WHERE c.id=$2 AND c.project_id=$1 AND c.kind='render' AND c.queue_managed
       ))
       ORDER BY j.created_at DESC,j.id DESC LIMIT $3`,
      [project, cursor, limit + 1],
    );
    // One statement observes the job and its publication in the same MVCC snapshot.
    const entries = rows.rows.slice(0, limit).map((row) => ({
      id: row.id,
      revision_number: row.revision_number,
      export_id: row.export_id,
      metadata: row.metadata,
      manifest_sha256: row.manifest_sha256,
      job: decodeQueueJob(row),
    }));
    return {
      entries,
      nextCursor: rows.rows.length > limit ? entries.at(-1)!.id : null,
    };
  }
  async getWorkflowJob(id: string) {
    const checked = IdSchema.parse(id);
    const linked = await this.pool.query(
      "SELECT 1 FROM workflow_jobs WHERE job_id=$1",
      [checked],
    );
    return linked.rowCount ? this.queue.get(checked) : undefined;
  }
  async isModularRecoveryPublicationJob(jobId: string) {
    return Boolean(
      (
        await this.pool.query(
          "SELECT 1 FROM modular_recovery_claims WHERE id=$1",
          [IdSchema.parse(jobId)],
        )
      ).rowCount,
    );
  }
  async submit(
    revisionId: string,
    kind: JobKind,
    maxAttempts = 3,
    narrationSettings?: NarrationSettings,
    expectedManifestId?: string,
    generationSelection?: GenerationSelection,
    pacingProfileId?: PacingProfileId,
  ) {
    const selection =
      generationSelection === undefined
        ? undefined
        : ActiveGenerationSelectionSchema.parse(generationSelection);
    if (selection && kind !== "generate-storyboard")
      throw new WorkflowError("Provider selection requires generation.");
    // Server-side opt-in; local modular routing has not been qualified.
    if (selection?.documentaryEngine === MODULAR_DOCUMENTARY_ENGINE) {
      if (
        selection.provider !== "vercel-ai-gateway" ||
        process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY !== "1" ||
        process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION !== "1" ||
        process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING !== "1"
      )
        throw new WorkflowError(
          "Modular documentary generation is not enabled.",
        );
      maxAttempts = 1;
    }
    const pacing =
      pacingProfileId === undefined
        ? undefined
        : PacingProfileIdSchema.parse(pacingProfileId);
    if (pacing && kind !== "generate-storyboard")
      throw new WorkflowError("Pacing profile requires generation.");
    if (selection?.provider === "vercel-ai-gateway") {
      if (selection.recoverSettledAttempts) {
        if (!selection.documentaryEngine || !pacing)
          throw new WorkflowError(
            "Hosted recovery requires micro documentary and calibrated pacing.",
          );
        maxAttempts = 3;
      } else {
        maxAttempts = 1;
      }
    }
    if (
      kind === "regenerate-scene" ||
      kind === "voice-preview" ||
      kind === "regenerate-media" ||
      kind === "render-brand" ||
      !Object.hasOwn(columns, kind)
    )
      throw new WorkflowError("Unknown workflow stage.");
    boundedInt(maxAttempts, 1, 5, "max attempts");
    if (
      narrationSettings !== undefined &&
      kind !== "prepare-media" &&
      kind !== "prepare-brand-media"
    )
      throw new WorkflowError("Narration settings require media preparation.");
    const settings =
      narrationSettings === undefined
        ? undefined
        : NarrationSettingsSchema.parse(narrationSettings);
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId),
        repo = repositories(client);
      const v = await client.query<{
        edit_version: number;
        prompt_version: string | null;
      }>(
        "SELECT edit_version,prompt_version FROM revisions WHERE id=$1 FOR UPDATE",
        [revisionId],
      );
      const revision = required(await repo.revisions.get(revisionId));
      if (await readChannelBinding(client, revisionId))
        throw new WorkflowError(
          "Channel drafts require the profile-aware generation workflow.",
        );
      const previous = run[columns[kind]];
      if (previous && !canRetry(required(await repo.jobs.get(previous)).status))
        throw new WorkflowError("Stage is already active or completed.");
      let input: JobInput;
      const base = {
        schemaVersion: 1 as const,
        projectId: run.project_id,
        revisionId,
      };
      if (kind === "generate-storyboard") {
        if (isMixedAuthoredVisualPolicy(revision.brief.documentaryVisualPolicy))
          throw new WorkflowError(
            "Authored video requires an imported storyboard.",
          );
        // A claimed recovery lineage cannot be replaced by normal generation
        // with a fresh budget. This shares the existing workflow row lock.
        if (
          previous &&
          (
            await client.query(
              "SELECT 1 FROM modular_recovery_claims WHERE revision_id=$1",
              [revisionId],
            )
          ).rowCount
        )
          throw new WorkflowError("Modular recovery intent already exists.");
        if (revision.status !== "draft" || revision.storyboard)
          throw new WorkflowError("Generation requires an empty draft.");
        if (
          revision.brief.documentaryVisualPolicy ===
            TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
          (!selection ||
            (selection.provider === "vercel-ai-gateway" &&
              !isTechnicalDocumentaryHostedModel(selection.model)) ||
            selection.documentaryEngine ||
            pacing !== DOCUMENTARY_PACING_PROFILE_ID)
        )
          throw new WorkflowError(
            "Technical documentary requires approved section generation and calibrated pacing.",
          );

        let technicalRecoverySourceJobId: string | undefined;

        if (
          revision.brief.documentaryVisualPolicy ===
            TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
          previous
        ) {
          const prior = await repo.jobs.get(previous);
          const record = run.generation_result;
          const retainedHosted = hasHostedTechnicalCheckpoint(record);

          if (
            retainedHosted ||
            selection?.provider === "vercel-ai-gateway" ||
            (prior?.input.kind === "generate-storyboard" &&
              prior.input.generationSelection?.provider === "vercel-ai-gateway")
          ) {
            if (
              !retainedHosted ||
              run.generation_version !== required(v.rows[0]).edit_version ||
              !record ||
              typeof record !== "object" ||
              !("editVersion" in record) ||
              record.editVersion !== run.generation_version
            )
              throw new WorkflowError(
                "Hosted technical recovery checkpoint or revision identity changed.",
              );

            const history = await client.query<{
              id: string;
              status: string;
              input: unknown;
              attempt: number;
              max_attempts: number;
            }>(
              `SELECT j.id,j.status,j.input,j.attempt,j.max_attempts
               FROM jobs j
               JOIN workflow_jobs w
                 ON w.job_id=j.id AND w.revision_id=j.revision_id
               WHERE j.project_id=$1 AND j.revision_id=$2
                 AND j.kind='generate-storyboard' AND j.queue_managed
               ORDER BY j.created_at DESC,j.id DESC
               LIMIT 100`,
              [run.project_id, revisionId],
            );

            technicalRecoverySourceJobId = findTechnicalRecoverySource(
              history.rows,
              previous,
              {
                projectId: run.project_id,
                revisionId,
                brief: revision.brief,
                pacingProfileId: pacing,
              },
              selection,
            );
          }
        }
        if (pacing && !supportsCalibratedPacing(revision.brief))
          throw new WorkflowError(
            "Calibrated pacing requires an English documentary.",
          );
        if (
          selection?.documentaryEngine &&
          (!pacing || !supportsCalibratedPacing(revision.brief))
        )
          throw new WorkflowError(
            "Documentary engine requires calibrated English documentary pacing.",
          );
        await client.query(
          "UPDATE workflow_runs SET generation_version=$2 WHERE revision_id=$1",
          [revisionId, required(v.rows[0]).edit_version],
        );
        input = {
          ...base,
          kind,
          brief: revision.brief,
          generationSelection: selection,
          pacingProfileId: pacing,
          ...(technicalRecoverySourceJobId
            ? { technicalRecoverySourceJobId }
            : {}),
        };
      } else {
        const generated = run.generation_job_id
          ? await repo.jobs.get(run.generation_job_id)
          : undefined;
        if (
          revision.status !== "approved" ||
          !revision.storyboard ||
          (generated?.status !== "completed" &&
            !run.source_revision_id &&
            !(
              run.generation_job_id === null &&
              isAuthoredStoryboardRecord(run.generation_result)
            ))
        )
          throw new WorkflowError(
            "Stage requires generated and approved storyboard.",
          );
        if (kind === "prepare-media" || kind === "prepare-brand-media") {
          const binding = await readBrandBinding(client, revisionId);
          if (kind === "prepare-media" && binding)
            throw new WorkflowError(
              "Branded media preparation requires renderer integration.",
            );
          if (kind === "prepare-brand-media" && (!binding || run.manifest_id))
            throw new WorkflowError("Approved brand media binding required.");
          // Old callers omit settings; retries keep the previous job configuration.
          const previousRow = previous
            ? (
                await client.query<{ input: unknown }>(
                  "SELECT input FROM jobs WHERE id=$1",
                  [previous],
                )
              ).rows[0]
            : undefined;
          const previousInput = previousRow
            ? JobInputSchema.parse(previousRow.input)
            : undefined;
          const saved =
            previousInput?.kind === "prepare-media" ||
            previousInput?.kind === "prepare-brand-media"
              ? (previousInput.narrationSettings ?? DEFAULT_NARRATION_SETTINGS)
              : undefined;
          const profile = authoredProfile(
            v.rows[0]?.prompt_version ?? undefined,
            run,
          );
          const narration =
            settings ??
            saved ??
            (profile ? authoredNarrationSettings(profile) : undefined) ??
            (await inheritedNarrationSettings(client, run)) ??
            DEFAULT_NARRATION_SETTINGS;
          checkAuthoredNarration(profile, narration);
          // A same-settings retry of the original automatic stage is a
          // continuation of its private-export authorization, not a new
          // storyboard or a manual render path. Changed voice settings keep
          // the existing manual behavior and invalidate old checkpoints.
          const resumeAutomatic =
            kind === "prepare-media" &&
            previousInput?.kind === "prepare-media" &&
            previousInput.automaticPrivateExport === true &&
            generated?.input.kind === "generate-storyboard" &&
            generated.input.automaticPrivateExport === true &&
            isDeepStrictEqual(narration, saved) &&
            !run.manifest_id &&
            !run.render_job_id &&
            !run.export_id;
          if (resumeAutomatic) maxAttempts = 1;
          input =
            kind === "prepare-brand-media"
              ? {
                  ...base,
                  kind,
                  presetId: required(binding).preset.theme.id,
                  presetVersion: required(binding).preset.revision,
                  presetSha256: required(binding).sha256,
                  narrationSettings:
                    LegacyNarrationSettingsSchema.parse(narration),
                }
              : {
                  ...base,
                  kind,
                  narrationSettings: narration,
                  ...(resumeAutomatic
                    ? { automaticPrivateExport: true as const }
                    : {}),
                };
          // Same-settings retries preserve exact revision checkpoints.
          if (
            !resumeAutomatic &&
            !preserveMediaRetryCheckpoints(saved, narration, !!run.manifest_id)
          )
            await client.query(
              "DELETE FROM workflow_scene_media WHERE revision_id=$1",
              [revisionId],
            );
        } else {
          await this.requireNoMediaRegeneration(client, revisionId);
          const media = run.media_job_id
            ? await repo.jobs.get(run.media_job_id)
            : undefined;
          if (media?.status !== "completed" || !run.manifest_id)
            throw new WorkflowError(
              "Render requires completed media and frozen manifest.",
            );
          if (
            expectedManifestId !== undefined &&
            run.manifest_id !== expectedManifestId
          )
            throw new WorkflowError("Render snapshot changed.");
          input = { ...base, kind, manifestId: run.manifest_id };
        }
      }
      const jobId = randomUUID();
      await client.query(
        "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES ($1,$2,$3,$4,$5,true,$6)",
        [
          jobId,
          run.project_id,
          revisionId,
          kind,
          JSON.stringify(JobInputSchema.parse(input)),
          maxAttempts,
        ],
      );
      await client.query(
        "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
        [jobId, revisionId],
      );
      await client.query(
        "UPDATE workflow_runs SET " +
          columns[kind] +
          "=$2,updated_at=now() WHERE revision_id=$1",
        [revisionId, jobId],
      );
      return { jobId, revisionId, kind };
    });
  }
  private async requireNoMediaRegeneration(
    client: PoolClient,
    revisionId: string,
  ) {
    const active = await client.query(
      "SELECT 1 FROM jobs WHERE revision_id=$1 AND kind='regenerate-media' AND status IN ('queued','running')",
      [revisionId],
    );
    if (active.rowCount)
      throw new WorkflowError("Media regeneration is already active.");
  }
  async latestMediaRegeneration(revisionId: string) {
    const result = await this.pool.query<{ id: string }>(
      "SELECT j.id FROM jobs j JOIN workflow_jobs w ON w.job_id=j.id AND w.revision_id=j.revision_id WHERE j.revision_id=$1 AND j.kind='regenerate-media' AND j.queue_managed ORDER BY CASE WHEN j.status IN ('queued','running') THEN 0 ELSE 1 END,j.created_at DESC,j.id DESC LIMIT 1",
      [IdSchema.parse(revisionId)],
    );
    return result.rows[0] ? this.queue.get(result.rows[0].id) : undefined;
  }
  async submitMediaRegeneration(
    revisionId: string,
    input: RegenerateMediaRequest,
  ) {
    const request = RegenerateMediaRequestSchema.parse(input);
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId);
      await this.requireNoMediaRegeneration(client, revisionId);
      const repo = repositories(client);
      if (
        run.manifest_id !== request.expectedManifestId ||
        !run.media_job_id ||
        run.render_job_id ||
        run.export_id
      )
        throw new WorkflowError(
          "Regeneration requires current unrendered media.",
        );
      const media = required(await repo.jobs.get(run.media_job_id));
      if (media.status !== "completed" || media.input.kind !== "prepare-media")
        throw new WorkflowError(
          "Regeneration requires current unrendered media.",
        );
      const row = required(
        (
          await client.query<{ manifest: unknown; sha256: string }>(
            "SELECT manifest,sha256 FROM frozen_manifests WHERE id=$1",
            [request.expectedManifestId],
          )
        ).rows[0],
      );
      const frozen = VideoManifestSchema.parse(row.manifest);
      if (
        manifestHash(frozen) !== row.sha256 ||
        frozen.revisionId !== revisionId ||
        frozen.projectId !== run.project_id ||
        !frozen.scenes.some(
          (entry) => entry.scene.id === request.sceneId && entry.audioAssetId,
        )
      )
        throw new WorkflowError(
          "Selected scene is not in the saved storyboard.",
        );
      const jobId = randomUUID();
      const jobInput = JobInputSchema.parse({
        schemaVersion: 1,
        projectId: run.project_id,
        revisionId,
        kind: "regenerate-media",
        ...request,
        narrationSettings:
          media.input.narrationSettings ?? DEFAULT_NARRATION_SETTINGS,
      });
      await client.query(
        "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES ($1,$2,$3,'regenerate-media',$4,true,1)",
        [jobId, run.project_id, revisionId, JSON.stringify(jobInput)],
      );
      await client.query(
        "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
        [jobId, revisionId],
      );
      return { jobId, revisionId, kind: "regenerate-media" as const };
    });
  }
  async mediaRegenerationContext(job: QueueJob) {
    if (job.input.kind !== "regenerate-media")
      throw new WorkflowError("Wrong regeneration job.");
    const linked = await this.getWorkflowJob(job.id);
    if (!linked || !isDeepStrictEqual(linked.input, job.input))
      throw new WorkflowError("Unlinked regeneration job.");
    const state = await this.get(job.input.revisionId);
    if (
      state.manifestId !== job.input.expectedManifestId ||
      state.render ||
      state.exportId
    )
      throw new WorkflowError(
        "Regeneration requires current unrendered media.",
      );
    const frozen = required(
      await this.lifecycle.getFrozen(job.input.expectedManifestId),
    );
    if (
      frozen.manifest.projectId !== job.input.projectId ||
      frozen.manifest.revisionId !== job.input.revisionId
    )
      throw new WorkflowError("Regeneration snapshot mismatch.");
    return {
      source: frozen.manifest,
      revision: state.revision,
      provenance: state.provenance,
      generationResult: state.generationResult,
      sourceRevisionId: state.sourceRevisionId,
    };
  }
  mediaRegenerationCompletion(
    job: QueueJob,
    input: VideoManifest,
  ): QueueCompletion {
    const manifest = VideoManifestSchema.parse(input);
    return async (client, completed) => {
      if (
        job.input.kind !== "regenerate-media" ||
        completed.id !== job.id ||
        !isDeepStrictEqual(completed.input, job.input)
      )
        throw new WorkflowError("Publication job mismatch.");
      const run = await locked(client, job.input.revisionId);
      if (
        run.manifest_id !== job.input.expectedManifestId ||
        run.render_job_id ||
        run.export_id ||
        manifest.id === run.manifest_id
      )
        throw new WorkflowError(
          "Regeneration requires current unrendered media.",
        );
      const row = required(
        (
          await client.query<{ manifest: unknown; sha256: string }>(
            "SELECT manifest,sha256 FROM frozen_manifests WHERE id=$1",
            [run.manifest_id],
          )
        ).rows[0],
      );
      const source = VideoManifestSchema.parse(row.manifest);
      if (manifestHash(source) !== row.sha256)
        throw Error("Frozen manifest checksum mismatch.");
      const selected = job.input.sceneId;
      if (
        !source.scenes.some((entry) => entry.scene.id === selected) ||
        !isDeepStrictEqual(
          {
            ...source,
            id: manifest.id,
            scenes: [],
            assets: [],
            durationInFrames: manifest.durationInFrames,
          },
          { ...manifest, scenes: [], assets: [] },
        )
      )
        throw new WorkflowError("Regeneration snapshot mismatch.");
      for (const [i, old] of source.scenes.entries()) {
        const next = required(manifest.scenes[i]);
        if (
          old.scene.id !== selected &&
          !isDeepStrictEqual({ ...old, startFrame: next.startFrame }, next)
        )
          throw new WorkflowError("Unaffected scene changed.");
        if (
          old.scene.id === selected &&
          (Boolean(old.illustratedMotion) !== Boolean(next.illustratedMotion) ||
            Boolean(old.executionBinding) !== Boolean(next.executionBinding) ||
            Boolean(old.choreography) !== Boolean(next.choreography) ||
            old.choreography?.origin !== next.choreography?.origin ||
            old.choreography?.continuity !== next.choreography?.continuity ||
            (old.choreography?.origin === "creator" &&
              (!isDeepStrictEqual(
                old.choreography.cues,
                next.choreography?.cues,
              ) ||
                !isDeepStrictEqual(
                  old.captions.map(({ id, text }) => ({ id, text })),
                  next.captions.map(({ id, text }) => ({ id, text })),
                ))))
        )
          throw new WorkflowError(
            "Regeneration changed choreography presence.",
          );
        if (
          job.input.mode === "captions" &&
          !isDeepStrictEqual(
            {
              ...old,
              captions: next.captions,
              ...(next.choreography ? { choreography: next.choreography } : {}),
              ...(next.executionBinding
                ? { executionBinding: next.executionBinding }
                : {}),
              ...(next.illustratedMotion
                ? { illustratedMotion: next.illustratedMotion }
                : {}),
            },
            next,
          )
        )
          throw new WorkflowError(
            "Caption regeneration changed audio or timing.",
          );
      }
      if (
        job.input.mode === "captions" &&
        !isDeepStrictEqual(source.assets, manifest.assets)
      )
        throw new WorkflowError("Caption regeneration changed assets.");
      const repo = repositories(client);
      const approved = required(await repo.revisions.get(run.revision_id));
      matchApprovedManifest(manifest, approved);
      if (isMixedAuthoredVisualPolicy(approved.brief.documentaryVisualPolicy)) {
        const issue = productionVisualIssue(
          approved.brief,
          manifest.scenes,
          true,
        );
        if (issue) throw new WorkflowError(issue);
      }
      for (const asset of manifest.assets) {
        const existing = await repo.assets.get(asset.id);
        if (existing && !isDeepStrictEqual(existing, asset))
          throw new WorkflowError("Asset metadata conflict.");
        if (!existing) await repo.assets.create(asset);
      }
      await client.query(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5)",
        [
          manifest.id,
          run.project_id,
          run.revision_id,
          JSON.stringify(manifest),
          manifestHash(manifest),
        ],
      );
      await client.query(
        "UPDATE workflow_runs SET manifest_id=$2,updated_at=now() WHERE revision_id=$1",
        [run.revision_id, manifest.id],
      );
    };
  }
  async editCaptions(revisionId: string, input: CaptionEditRequest) {
    const request = CaptionEditRequestSchema.parse(input);
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId);
      await this.requireNoMediaRegeneration(client, revisionId);
      const repo = repositories(client);
      if (
        run.manifest_id !== request.expectedManifestId ||
        !run.media_job_id ||
        run.render_job_id ||
        run.export_id
      )
        throw new WorkflowError(
          "Caption edit requires current unrendered media.",
        );
      if ((await repo.jobs.get(run.media_job_id))?.status !== "completed")
        throw new WorkflowError(
          "Caption edit requires current unrendered media.",
        );
      const result = await client.query<{ manifest: unknown; sha256: string }>(
        "SELECT manifest,sha256 FROM frozen_manifests WHERE id=$1 AND project_id=$2 AND revision_id=$3",
        [run.manifest_id, run.project_id, revisionId],
      );
      const row = required(result.rows[0]);
      const source = VideoManifestSchema.parse(row.manifest);
      if (manifestHash(source) !== row.sha256)
        throw Error("Frozen manifest checksum mismatch.");
      let manifest: VideoManifest;
      try {
        manifest = replaceSceneCaptions(source, request, randomUUID());
      } catch {
        throw new WorkflowError("Invalid caption cues.");
      }
      matchApprovedManifest(
        manifest,
        required(await repo.revisions.get(revisionId)),
      );
      const sha256 = manifestHash(manifest);
      const saved = await client.query<{ created_at: Date }>(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5) RETURNING created_at",
        [
          manifest.id,
          run.project_id,
          revisionId,
          JSON.stringify(manifest),
          sha256,
        ],
      );
      await client.query(
        "UPDATE workflow_runs SET manifest_id=$2,updated_at=now() WHERE revision_id=$1",
        [revisionId, manifest.id],
      );
      return {
        manifest,
        sha256,
        createdAt: required(saved.rows[0]).created_at.toISOString(),
      };
    });
  }
  // The caller must supply a trusted local byte and durable receipt verifier.
  // HTTP publication is disabled by default until coordinated qualification.
  async editIllustration(
    revisionId: string,
    input: IllustrationEditRequest,
    verifyAsset: (asset: Asset) => Promise<void>,
  ) {
    const request = IllustrationEditRequestSchema.parse(input);
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId);
      await this.requireNoMediaRegeneration(client, revisionId);
      const repo = repositories(client);
      if (
        run.manifest_id !== request.expectedManifestId ||
        !run.media_job_id ||
        run.render_job_id ||
        run.export_id
      )
        throw new WorkflowError(
          "Illustration edit requires current unrendered media.",
        );
      const media = await repo.jobs.get(run.media_job_id);
      if (media?.status !== "completed" || media.input.kind !== "prepare-media")
        throw new WorkflowError(
          "Illustration edit requires current unrendered media.",
        );
      const row = required(
        (
          await client.query<{ manifest: unknown; sha256: string }>(
            "SELECT manifest,sha256 FROM frozen_manifests WHERE id=$1 AND project_id=$2 AND revision_id=$3",
            [run.manifest_id, run.project_id, revisionId],
          )
        ).rows[0],
      );
      const source = VideoManifestSchema.parse(row.manifest);
      if (manifestHash(source) !== row.sha256)
        throw Error("Frozen manifest checksum mismatch.");
      const approved = required(await repo.revisions.get(revisionId));
      matchApprovedManifest(source, approved);
      const asset =
        request.action === "attach"
          ? required(await repo.assets.get(request.assetId))
          : undefined;
      let manifest: VideoManifest;
      try {
        manifest = replaceSceneIllustration(
          source,
          request,
          randomUUID(),
          asset,
        );
      } catch {
        throw new WorkflowError("Invalid illustration edit.");
      }
      matchApprovedManifest(manifest, approved);
      for (const entry of manifest.assets)
        if (!isDeepStrictEqual(await repo.assets.get(entry.id), entry))
          throw new WorkflowError("Missing frozen asset metadata.");
      if (asset) await verifyAsset(asset);
      const sha256 = manifestHash(manifest);
      const saved = await client.query<{ created_at: Date }>(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5) RETURNING created_at",
        [
          manifest.id,
          run.project_id,
          revisionId,
          JSON.stringify(manifest),
          sha256,
        ],
      );
      await client.query(
        "UPDATE workflow_runs SET manifest_id=$2,updated_at=now() WHERE revision_id=$1",
        [revisionId, manifest.id],
      );
      return {
        manifest,
        sha256,
        createdAt: required(saved.rows[0]).created_at.toISOString(),
      };
    });
  }
  async submitVoicePreview(revisionId: string, input: NarrationSettings) {
    const settings = NarrationSettingsSchema.parse(input);
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId);
      const revision = required(
        await repositories(client).revisions.get(revisionId),
      );
      if (revision.status !== "approved")
        throw new WorkflowError("Voice preview requires approved revision.");
      const row = await client.query<{ prompt_version: string | null }>(
        "SELECT prompt_version FROM revisions WHERE id=$1 FOR UPDATE",
        [revisionId],
      );
      checkAuthoredNarration(
        authoredProfile(row.rows[0]?.prompt_version ?? undefined, run),
        settings,
      );
      const active = await client.query<{ id: string; input: unknown }>(
        "SELECT id,input FROM jobs WHERE revision_id=$1 AND kind='voice-preview' AND status IN ('queued','running')",
        [revisionId],
      );
      const current = active.rows[0];
      if (current) {
        const previous = JobInputSchema.parse(current.input);
        if (
          previous.kind === "voice-preview" &&
          isDeepStrictEqual(previous.narrationSettings, settings)
        )
          return {
            jobId: current.id,
            revisionId,
            kind: "voice-preview" as const,
          };
        throw new WorkflowError("Voice preview is already active.");
      }
      const jobId = randomUUID();
      const jobInput = JobInputSchema.parse({
        schemaVersion: 1,
        projectId: run.project_id,
        revisionId,
        kind: "voice-preview",
        narrationSettings: settings,
      });
      await client.query(
        "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES ($1,$2,$3,'voice-preview',$4,true,1)",
        [jobId, run.project_id, revisionId, JSON.stringify(jobInput)],
      );
      await client.query(
        "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
        [jobId, revisionId],
      );
      return { jobId, revisionId, kind: "voice-preview" as const };
    });
  }
  async latestVoicePreview(revisionId: string) {
    const id = IdSchema.parse(revisionId);
    const result = await this.pool.query<{ id: string }>(
      "SELECT j.id FROM jobs j JOIN workflow_jobs w ON w.job_id=j.id AND w.revision_id=j.revision_id WHERE j.revision_id=$1 AND j.kind='voice-preview' AND j.queue_managed ORDER BY CASE WHEN j.status IN ('queued','running') THEN 0 ELSE 1 END,j.created_at DESC,j.id DESC LIMIT 1",
      [id],
    );
    const jobId = result.rows[0]?.id;
    return jobId ? this.queue.get(jobId) : undefined;
  }
  async cachedVoicePreview(projectId: string, key: string) {
    const result = await this.pool.query<{ asset_id: string }>(
      "SELECT asset_id FROM voice_preview_cache WHERE project_id=$1 AND cache_key=$2",
      [IdSchema.parse(projectId), checkedCacheKey(key)],
    );
    return result.rows[0]?.asset_id;
  }
  async voicePreviewAsset(jobId: string) {
    const result = await this.pool.query<{ asset_id: string }>(
      "SELECT asset_id FROM voice_previews WHERE job_id=$1",
      [IdSchema.parse(jobId)],
    );
    return result.rows[0]?.asset_id ?? null;
  }
  voicePreviewCompletion(
    job: QueueJob,
    input: Asset,
    cacheKey: string,
  ): QueueCompletion {
    const key = checkedCacheKey(cacheKey);
    const asset = AssetSchema.parse(input);
    if (
      job.input.kind !== "voice-preview" ||
      asset.kind !== "audio" ||
      asset.mimeType !== "audio/wav"
    )
      throw new WorkflowError("Invalid voice preview publication.");
    return async (client, completed) => {
      if (
        completed.id !== job.id ||
        !isDeepStrictEqual(completed.input, job.input)
      )
        throw new WorkflowError("Publication job mismatch.");
      const repo = repositories(client);
      const existing = await repo.assets.get(asset.id);
      if (existing && !isDeepStrictEqual(existing, asset))
        throw new WorkflowError("Preview asset metadata mismatch.");
      if (!existing) await repo.assets.create(asset);
      await client.query(
        "INSERT INTO voice_previews(job_id,asset_id) VALUES ($1,$2)",
        [job.id, asset.id],
      );
      await client.query(
        "INSERT INTO voice_preview_cache(project_id,cache_key,asset_id) VALUES ($1,$2,$3) ON CONFLICT(project_id,cache_key) DO UPDATE SET asset_id=excluded.asset_id,updated_at=now()",
        [job.input.projectId, key, asset.id],
      );
    };
  }
  async submitSceneProposal(
    revisionId: string,
    input: SceneProposalRequest,
    maxAttempts = 3,
  ) {
    const request = SceneProposalRequestSchema.parse(input);
    boundedInt(maxAttempts, 1, 5, "max attempts");
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId);
      await proposalSource(client, run.project_id, revisionId, request);
      const repo = repositories(client);
      const revision = required(await repo.revisions.get(revisionId));
      if (isMixedAuthoredVisualPolicy(revision.brief.documentaryVisualPolicy))
        throw new WorkflowError(
          "Edit the authored storyboard directly; AI scene proposals are not enabled for this policy.",
        );
      if (
        !run.source_revision_id &&
        !(
          run.generation_job_id === null &&
          isAuthoredStoryboardRecord(run.generation_result)
        ) &&
        (!run.generation_job_id ||
          (await repo.jobs.get(run.generation_job_id))?.status !== "completed")
      )
        throw new WorkflowError(
          "Review a completed narrated storyboard before approval.",
        );
      const active = await client.query(
        "SELECT 1 FROM jobs WHERE revision_id=$1 AND kind='regenerate-scene' AND status IN ('queued','running')",
        [revisionId],
      );
      if (active.rowCount)
        throw new WorkflowError("Scene proposal is already active.");
      const jobId = randomUUID();
      const jobInput = JobInputSchema.parse({
        schemaVersion: 1,
        projectId: run.project_id,
        revisionId,
        kind: "regenerate-scene",
        ...request,
      });
      await client.query(
        "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES ($1,$2,$3,'regenerate-scene',$4,true,$5)",
        [
          jobId,
          run.project_id,
          revisionId,
          JSON.stringify(jobInput),
          request.correction ? 1 : maxAttempts,
        ],
      );
      await client.query(
        "INSERT INTO workflow_jobs(job_id,revision_id) VALUES ($1,$2)",
        [jobId, revisionId],
      );
      return { jobId, revisionId, kind: "regenerate-scene" as const };
    });
  }
  async sceneProposalContext(job: QueueJob) {
    const input = job.input;
    if (input.kind !== "regenerate-scene")
      throw new WorkflowError("Wrong scene proposal job.");
    const linked = await this.getWorkflowJob(job.id);
    if (!linked || !isDeepStrictEqual(linked.input, input))
      throw new WorkflowError("Scene job is not linked to a workflow.");
    return transaction(this.pool, (client) =>
      proposalSource(client, input.projectId, input.revisionId, input),
    );
  }
  sceneProposalCompletion(
    job: QueueJob,
    value: SceneProposalResult,
  ): QueueCompletion {
    const input = job.input;
    if (input.kind !== "regenerate-scene")
      throw new WorkflowError("Wrong scene proposal job.");
    const result = SceneProposalResultSchema.parse(value);
    if (!compatibleCorrectionRequest(input.correction, result.correction))
      throw new WorkflowError("Narration correction source changed.");
    return async (client, completed) => {
      if (completed.id !== job.id || !isDeepStrictEqual(completed.input, input))
        throw new WorkflowError("Publication job mismatch.");
      const source = await proposalSource(
        client,
        input.projectId,
        input.revisionId,
        input,
      );
      replacement(
        source.storyboard,
        source.original,
        result,
        source.revision.brief.targetDurationSec,
      );
      await client.query(
        "INSERT INTO scene_proposals(job_id,project_id,revision_id,expected_version,scene_id,instructions,result) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [
          job.id,
          input.projectId,
          input.revisionId,
          input.expectedVersion,
          input.sceneId,
          input.instructions,
          JSON.stringify(result),
        ],
      );
    };
  }
  // One SQL snapshot prevents a completed job from being observed without its
  // transactionally published proposal. Return only safe public fields.
  async listSceneProposals(revisionId: string) {
    const id = IdSchema.parse(revisionId);
    const result = await this.pool.query<{
      id: string;
      project_id: string;
      revision_id: string;
      input: unknown;
      status: string;
      attempt: number;
      max_attempts: number;
      progress: number;
      error_code: string | null;
      cancel_requested_at: Date | null;
      finished_at: Date | null;
      created_at: Date;
      updated_at: Date;
      available_at: Date;
      proposal_job_id: string | null;
      expected_version: number;
      scene_id: string;
      instructions: string;
      result: unknown;
      decision: string;
      accepted_version: number | null;
      proposal_created_at: Date | null;
      decided_at: Date | null;
    }>(
      `SELECT j.id,j.project_id,j.revision_id,j.input,j.status,j.attempt,j.max_attempts,j.progress,j.error_code,
      j.cancel_requested_at,j.finished_at,j.created_at,j.updated_at,j.available_at,
      p.job_id AS proposal_job_id,p.expected_version,p.scene_id,p.instructions,p.result,p.decision,p.accepted_version,p.created_at AS proposal_created_at,p.decided_at
      FROM jobs j JOIN workflow_jobs w ON w.job_id=j.id AND w.revision_id=j.revision_id
      LEFT JOIN scene_proposals p ON p.job_id=j.id
      WHERE j.revision_id=$1 AND j.kind='regenerate-scene' AND j.queue_managed
      ORDER BY CASE WHEN j.status IN ('queued','running') THEN 0 WHEN p.decision='pending' THEN 1 ELSE 2 END,
      j.created_at DESC,j.id DESC LIMIT 51`,
      [id],
    );
    const jobs = result.rows.slice(0, 50).map((row) => {
      const input = JobInputSchema.parse(row.input);
      if (
        input.kind !== "regenerate-scene" ||
        input.projectId !== row.project_id ||
        input.revisionId !== id
      )
        throw new WorkflowError("Scene job identity mismatch.");
      return {
        job: {
          id: row.id,
          projectId: row.project_id,
          revisionId: row.revision_id,
          kind: input.kind,
          status: row.status,
          attempt: row.attempt,
          maxAttempts: row.max_attempts,
          progress: row.progress,
          errorCode: row.error_code ?? undefined,
          cancelRequestedAt: row.cancel_requested_at?.toISOString(),
          finishedAt: row.finished_at?.toISOString(),
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
          availableAt: row.available_at.toISOString(),
        },
        request: {
          sceneId: input.sceneId,
          expectedVersion: input.expectedVersion,
          instructions: input.instructions,
          correction: input.correction,
        },
        proposal: row.proposal_job_id
          ? decodeProposal({
              ...row,
              job_id: row.proposal_job_id,
              created_at: required(row.proposal_created_at),
            })
          : null,
      };
    });
    return SceneProposalListResponseSchema.parse({
      jobs,
      hasMore: result.rows.length > 50,
    });
  }
  async getSceneProposal(jobId: string) {
    const row = (
      await this.pool.query<ProposalRow>(
        "SELECT * FROM scene_proposals WHERE job_id=$1",
        [IdSchema.parse(jobId)],
      )
    ).rows[0];
    return row ? decodeProposal(row) : undefined;
  }
  async decideSceneProposal(
    jobId: string,
    decisionInput: SceneProposalDecision,
  ) {
    const decision = SceneProposalDecisionSchema.parse(decisionInput);
    const id = IdSchema.parse(jobId);
    return transaction(this.pool, async (client) => {
      const initial = (
        await client.query<ProposalRow>(
          "SELECT * FROM scene_proposals WHERE job_id=$1",
          [id],
        )
      ).rows[0];
      if (!initial) throw new WorkflowError("Scene proposal not found.");
      const proposal = decodeProposal(initial);
      if (proposal.decision !== "pending")
        throw new WorkflowError("Scene proposal already decided.");
      // Accept requires the exact saved revision version. Reject may discard stale proposals.
      if (decision === "accept") {
        const source = await proposalSource(
          client,
          proposal.projectId,
          proposal.revisionId,
          proposal,
        );
        const next = replacement(
          source.storyboard,
          source.original,
          proposal,
          source.revision.brief.targetDurationSec,
        );
        ProjectRevisionSchema.parse({ ...source.revision, storyboard: next });
        const updated = await client.query(
          "UPDATE revisions SET storyboard=$4 WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' RETURNING id",
          [
            proposal.revisionId,
            proposal.projectId,
            proposal.expectedVersion,
            JSON.stringify(next),
          ],
        );
        if (updated.rowCount !== 1)
          throw new WorkflowError("Draft version conflict.");
        await client.query("UPDATE projects SET updated_at=now() WHERE id=$1", [
          proposal.projectId,
        ]);
      }
      // Concurrent reject/accept: the loser rolls back any draft update.
      const updated = await client.query<ProposalRow>(
        "UPDATE scene_proposals SET decision=$2,accepted_version=$3,decided_at=now() WHERE job_id=$1 AND decision='pending' RETURNING *",
        [
          id,
          decision === "accept" ? "accepted" : "rejected",
          decision === "accept" ? proposal.expectedVersion + 1 : null,
        ],
      );
      if (!updated.rows[0])
        throw new WorkflowError("Scene proposal already decided.");
      return decodeProposal(updated.rows[0]);
    });
  }
  async approve(revisionId: string, expectedVersion: number) {
    const run = await this.get(revisionId);
    if (run.editVersion !== expectedVersion)
      throw new WorkflowError("Draft version conflict.");
    if (
      (run.generation?.status !== "completed" &&
        !run.sourceRevisionId &&
        !run.authoredStoryboard) ||
      !run.revision.storyboard ||
      run.revision.storyboard.scenes.some((scene) => !scene.narration.trim())
    )
      throw new WorkflowError(
        "Review a completed narrated storyboard before approval.",
      );
    if (
      run.revision.brief.documentaryVisualPolicy ===
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY ||
      isMixedAuthoredVisualPolicy(run.revision.brief.documentaryVisualPolicy)
    ) {
      const issue = productionVisualIssue(
        run.revision.brief,
        run.revision.storyboard.scenes.map((scene) => ({ scene })),
      );
      if (issue) throw new WorkflowError(issue);
    }
    if (run.theme.visualStyle === "psychology-cartoon-v1") {
      if (run.revision.brief.visualStyle !== run.theme.visualStyle)
        throw new WorkflowError("Draft style must match saved theme.");
      const issue = productionVisualIssue(
        run.revision.brief,
        run.revision.storyboard.scenes.map((scene) => ({ scene })),
      );
      if (issue)
        throw new WorkflowError(
          "Review a storyboard matching the saved cartoon style before approval.",
        );
    }
    return this.lifecycle.approve(
      run.projectId,
      revisionId,
      expectedVersion,
      async (client) => {
        // The lifecycle holds the project lock: proposal submission, acceptance and
        // publication serialize on it. A concurrent completion still appears active
        // until its transaction commits, so approval cannot bypass pending review.
        const blocked = await client.query(
          `SELECT 1 FROM jobs j JOIN workflow_jobs w ON w.job_id=j.id
          LEFT JOIN scene_proposals p ON p.job_id=j.id
          WHERE j.revision_id=$1 AND j.kind='regenerate-scene'
          AND (j.status IN ('queued','running') OR (p.decision='pending' AND p.expected_version=$2))
          LIMIT 1`,
          [revisionId, expectedVersion],
        );
        if (blocked.rowCount)
          throw new WorkflowError(
            "Resolve active scene regeneration and current-version proposals before approval.",
          );
      },
    );
  }
  async context(job: QueueJob) {
    if (
      job.input.kind === "regenerate-scene" ||
      job.input.kind === "voice-preview" ||
      job.input.kind === "regenerate-media" ||
      job.input.kind === "render-brand"
    )
      throw new WorkflowError("Auxiliary jobs require separate context.");
    const r = await this.pool.query<Run>(
      "SELECT w.* FROM workflow_runs w JOIN workflow_jobs j ON j.revision_id=w.revision_id WHERE j.job_id=$1",
      [job.id],
    );
    const run = required(r.rows[0]);
    if (
      run.project_id !== job.input.projectId ||
      run.revision_id !== job.input.revisionId ||
      run[columns[job.input.kind]] !== job.id
    )
      throw new WorkflowError("Job is not current workflow stage.");
    return {
      run,
      theme: ThemeSchema.parse(run.theme),
      state: await this.lifecycle.getRevision(run.revision_id),
    };
  }
  // This is the application-owned execution fence for a modular scheduler.
  // It checks the actual leased row, immutable input and draft edit version
  // together. It does not hold a DB transaction open during network inference.
  async assertModularGenerationFence(job: QueueJob) {
    return this.withModularGenerationFence(
      job,
      async (_client, editVersion) => ({ editVersion }),
    );
  }

  private async withModularGenerationFence<T>(
    job: QueueJob,
    operation: (client: PoolClient, editVersion: number) => Promise<T>,
  ) {
    const input = JobInputSchema.parse(job.input);
    if (
      input.kind !== "generate-storyboard" ||
      input.generationSelection?.documentaryEngine !==
        MODULAR_DOCUMENTARY_ENGINE ||
      job.attempt !== 1 ||
      job.maxAttempts !== 1
    )
      throw new WorkflowError("Invalid modular generation job.");
    return this.queue.withLease(leaseFor(job), async (client) => {
      const row = required(
        (
          await client.query<{
            input: unknown;
            attempt: number;
            max_attempts: number;
          }>("SELECT input,attempt,max_attempts FROM jobs WHERE id=$1", [
            job.id,
          ])
        ).rows[0],
      );
      if (
        row.attempt !== job.attempt ||
        row.max_attempts !== job.maxAttempts ||
        !isDeepStrictEqual(JobInputSchema.parse(row.input), input)
      )
        throw new WorkflowError("Modular generation job binding changed.");
      const run = await locked(client, input.revisionId);
      const version = required(
        (
          await client.query<{ edit_version: number }>(
            "SELECT edit_version FROM revisions WHERE id=$1 FOR UPDATE",
            [input.revisionId],
          )
        ).rows[0],
      ).edit_version;
      const revision = required(
        await repositories(client).revisions.get(input.revisionId),
      );
      if (
        run.project_id !== input.projectId ||
        run.revision_id !== input.revisionId ||
        run.generation_job_id !== job.id ||
        run.generation_version !== version ||
        revision.projectId !== input.projectId ||
        revision.id !== input.revisionId ||
        revision.status !== "draft" ||
        revision.storyboard ||
        !isDeepStrictEqual(revision.brief, input.brief)
      )
        throw new WorkflowError("Modular generation source changed.");
      return operation(client, version);
    });
  }

  private async readModularRecord(
    client: PoolClient,
    job: QueueJob,
    version: number,
    index: number,
  ) {
    const row = (
      await client.query<{
        edit_version: number;
        stage: number;
        payload: unknown;
        sha256: string;
      }>(
        "SELECT edit_version,stage,payload,sha256 FROM modular_generation_records WHERE job_id=$1 AND episode_index=$2 ORDER BY stage DESC LIMIT 1",
        [job.id, index],
      )
    ).rows[0];
    if (
      row &&
      (row.edit_version !== version || artifactHash(row.payload) !== row.sha256)
    )
      throw new WorkflowError("Modular record identity or digest changed.");
    return row;
  }

  private async insertModularRecord(
    client: PoolClient,
    job: QueueJob,
    version: number,
    index: number,
    stage: number,
    value: unknown,
  ) {
    const payload = JSON.stringify(value);
    if (!payload || Buffer.byteLength(payload, "utf8") > 2 * 1024 * 1024)
      throw new WorkflowError("Modular record exceeds its limit.");
    await client.query(
      "INSERT INTO modular_generation_records(job_id,project_id,revision_id,edit_version,episode_index,stage,payload,sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        job.id,
        job.input.projectId,
        job.input.revisionId,
        version,
        index,
        stage,
        payload,
        artifactHash(JSON.parse(payload)),
      ],
    );
  }

  // Trusted Worker validates the full AI schema and semantic transitions.
  // Storage independently binds accepted JSON to the current job, edit
  // version and exact preceding record. Inserts cannot replace prior work.
  async saveModularPlan(job: QueueJob, value: unknown) {
    const plan = modularRecordObject(value);
    const identity = modularRecordObject(plan.identity);
    const input = job.input;
    if (
      input.kind !== "generate-storyboard" ||
      !input.generationSelection ||
      plan.policy !== MODULAR_DOCUMENTARY_ENGINE ||
      plan.runId !== job.id ||
      plan.outlineSourceRunId !== job.id ||
      !isDeepStrictEqual(plan.brief, modularRecordObject(input.brief)) ||
      plan.pacingProfileId !== input.pacingProfileId ||
      identity.provider !== input.generationSelection.provider ||
      (input.generationSelection.provider === "vercel-ai-gateway" &&
        (identity.model !== input.generationSelection.model ||
          identity.upstream !== input.generationSelection.upstream ||
          identity.modelRevision !== "unpinned-upstream"))
    )
      throw new WorkflowError("Modular plan does not match the job.");
    return this.withModularGenerationFence(job, async (client, version) => {
      const existing = await this.readModularRecord(client, job, version, -1);
      if (existing) {
        if (existing.stage !== 0 || !isDeepStrictEqual(existing.payload, plan))
          throw new WorkflowError(
            "Modular plan already belongs to different content.",
          );
        return;
      }
      await this.insertModularRecord(client, job, version, -1, 0, plan);
    });
  }

  async saveModularEpisodeCheckpoint(
    job: QueueJob,
    plan: unknown,
    index: number,
    previous: unknown,
    value: unknown,
  ) {
    const master = modularRecordObject(plan);
    const next = modularRecordObject(value);
    const binding = modularRecordObject(next.input);
    const stage = modularRecordStage(next);
    const brief = CreativeBriefSchema.parse(master.brief);
    const outline = modularRecordObject(master.outline);
    const count = Math.ceil(brief.targetDurationSec / 120);
    const duration =
      Math.floor(((index + 1) * brief.targetDurationSec) / count) -
      Math.floor((index * brief.targetDurationSec) / count);
    const earlier =
      previous === undefined ? undefined : modularRecordObject(previous);
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= count ||
      count > 10 ||
      binding.sectionIndex !== index ||
      binding.sectionCount !== count ||
      binding.sceneCount !== 8 ||
      !Array.isArray(outline.sections) ||
      outline.sections.length !== count ||
      !isDeepStrictEqual(binding.section, outline.sections[index]) ||
      !isDeepStrictEqual(
        binding.brief,
        modularRecordObject({ ...brief, targetDurationSec: duration }),
      ) ||
      !isDeepStrictEqual(binding.identity, master.identity) ||
      binding.pacingProfileId !== master.pacingProfileId ||
      stage < 1 ||
      stage > 24 ||
      (earlier === undefined
        ? stage !== 1
        : modularRecordStage(earlier) + 1 !== stage)
    )
      throw new WorkflowError("Invalid modular checkpoint sequence.");
    if (
      earlier &&
      (!isDeepStrictEqual(earlier.input, next.input) ||
        !(earlier.plan as unknown[]).every((item, i) =>
          isDeepStrictEqual(item, (next.plan as unknown[])[i]),
        ) ||
        !(earlier.scenes as unknown[]).every((item, i) => {
          const old = modularRecordObject(item);
          const current = (next.scenes as unknown[])[i];
          if (!current) return false;
          const entry = modularRecordObject(current);
          return (
            isDeepStrictEqual(old.narration, entry.narration) &&
            (old.visual === undefined ||
              isDeepStrictEqual(old.visual, entry.visual))
          );
        }))
    )
      throw new WorkflowError("Modular accepted prefix changed.");
    return this.withModularGenerationFence(job, async (client, version) => {
      const savedPlan = await this.readModularRecord(client, job, version, -1);
      if (
        !savedPlan ||
        savedPlan.stage !== 0 ||
        !isDeepStrictEqual(savedPlan.payload, master)
      )
        throw new WorkflowError(
          "Modular plan changed before checkpoint persistence.",
        );
      const prior = await this.readModularRecord(client, job, version, index);
      if (
        prior
          ? prior.stage !== stage - 1 ||
            previous === undefined ||
            !isDeepStrictEqual(prior.payload, modularRecordObject(previous))
          : previous !== undefined || stage !== 1
      )
        throw new WorkflowError(
          "Modular checkpoint changed before persistence.",
        );
      await this.insertModularRecord(client, job, version, index, stage, next);
    });
  }

  async readModularProgress(job: QueueJob) {
    return this.withModularGenerationFence(job, async (client, version) => {
      const plan = await this.readModularRecord(client, job, version, -1);
      const checkpoints: { index: number; stage: number; payload: unknown }[] =
        [];
      for (let index = 0; index < 10; index++) {
        const row = await this.readModularRecord(client, job, version, index);
        if (row) {
          const payload = modularRecordObject(row.payload);
          if (
            row.stage !== modularRecordStage(payload) ||
            modularRecordObject(payload.input).sectionIndex !== index
          )
            throw new WorkflowError(
              "Modular retained checkpoint sequence changed.",
            );
          checkpoints.push({ index, stage: row.stage, payload: row.payload });
        }
      }
      if (!plan && checkpoints.length)
        throw new WorkflowError("Modular checkpoints have no frozen plan.");
      return { plan: plan?.payload, checkpoints };
    });
  }

  // A checkpoint is not a storyboard or approval. Keep it private in the
  // existing generation_result field until the final atomic publication.
  async saveDocumentaryCheckpoint(
    job: QueueJob,
    checkpoint: unknown,
    expectedPrevious?: unknown,
  ) {
    if (
      job.input.kind !== "generate-storyboard" ||
      !isDocumentaryDuration(job.input.brief.targetDurationSec) ||
      !checkpoint ||
      typeof checkpoint !== "object" ||
      Array.isArray(checkpoint)
    )
      throw new WorkflowError("Invalid documentary checkpoint.");
    const input = job.input;
    const value = checkpoint as Record<string, unknown>;
    const engine = input.generationSelection?.documentaryEngine;
    if (engine === MODULAR_DOCUMENTARY_ENGINE)
      throw new WorkflowError(
        "Modular generation requires its own checkpoint contract.",
      );
    const micro = engine === MICRO_DOCUMENTARY_ENGINE;
    if (
      micro
        ? value.policy !== MICRO_DOCUMENTARY_ENGINE || value.runId !== job.id
        : value.policy === MICRO_DOCUMENTARY_ENGINE ||
          value.policy === MODULAR_DOCUMENTARY_ENGINE
    )
      throw new WorkflowError(
        "Documentary checkpoint engine or job binding changed.",
      );
    if (
      input.brief.documentaryVisualPolicy ===
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
      (value.visualPlanningVersion !== TECHNICAL_DOCUMENTARY_VISUAL_POLICY ||
        !isDeepStrictEqual(value.brief, input.brief))
    )
      throw new WorkflowError(
        "Technical documentary checkpoint policy or brief changed.",
      );
    const profileId = value.pacingProfileId;
    if (profileId !== input.pacingProfileId)
      throw new WorkflowError(
        "Documentary checkpoint pacing selection changed.",
      );
    const serialized = JSON.stringify(checkpoint);
    if (!serialized || Buffer.byteLength(serialized, "utf8") > 2 * 1024 * 1024)
      throw new WorkflowError("Documentary checkpoint exceeds its limit.");
    await this.queue.withLease(leaseFor(job), async (client) => {
      const run = await locked(client, input.revisionId);
      const revision = required(
        await repositories(client).revisions.get(run.revision_id),
      );
      const version = required(
        (
          await client.query<{ edit_version: number }>(
            "SELECT edit_version FROM revisions WHERE id=$1 FOR UPDATE",
            [run.revision_id],
          )
        ).rows[0],
      ).edit_version;
      if (
        run.project_id !== input.projectId ||
        run.generation_job_id !== job.id ||
        run.generation_version !== version ||
        revision.status !== "draft" ||
        revision.storyboard ||
        !isDeepStrictEqual(revision.brief, input.brief)
      )
        throw new WorkflowError("Documentary generation source changed.");
      if (micro) {
        const previous = run.generation_result;
        const current =
          previous &&
          typeof previous === "object" &&
          "kind" in previous &&
          previous.kind === "micro-documentary-checkpoint" &&
          "jobId" in previous &&
          previous.jobId === job.id
            ? previous
            : undefined;
        if (
          (current &&
            (!("editVersion" in current) ||
              current.editVersion !== version ||
              !("data" in current))) ||
          !isDeepStrictEqual(
            current && "data" in current ? current.data : undefined,
            expectedPrevious === undefined
              ? undefined
              : JSON.parse(JSON.stringify(expectedPrevious)),
          )
        )
          throw new WorkflowError(
            "Micro documentary checkpoint changed before persistence.",
          );
      }
      await client.query(
        "UPDATE workflow_runs SET generation_result=$2,updated_at=now() WHERE revision_id=$1",
        [
          run.revision_id,
          JSON.stringify({
            kind: micro
              ? "micro-documentary-checkpoint"
              : "documentary-checkpoint",
            ...(micro ? { jobId: job.id } : {}),
            editVersion: version,
            data: JSON.parse(serialized),
          }),
        ],
      );
    });
  }

  // Trusted deterministic compilation only. The callback runs inside the
  // queue completion transaction, using the immutable DB records re-read
  // under the current job and revision locks; no external calls are allowed.
  modularGenerationCompletion(
    job: QueueJob,
    compile: (
      plan: unknown,
      checkpoints: readonly unknown[],
    ) => {
      storyboard: Storyboard;
      provenance: { model: string; promptVersion: string };
      result: unknown;
    },
  ): QueueCompletion {
    const input = JobInputSchema.parse(job.input);
    if (
      input.kind !== "generate-storyboard" ||
      input.generationSelection?.documentaryEngine !==
        MODULAR_DOCUMENTARY_ENGINE ||
      job.attempt !== 1 ||
      job.maxAttempts !== 1
    )
      throw new WorkflowError("Invalid modular publication job.");
    return async (client, completed) => {
      if (
        completed.id !== job.id ||
        completed.status !== "completed" ||
        completed.attempt !== 1 ||
        completed.maxAttempts !== 1 ||
        !isDeepStrictEqual(JobInputSchema.parse(completed.input), input)
      )
        throw new WorkflowError("Modular publication job mismatch.");
      const run = await locked(client, input.revisionId);
      await client.query("SELECT id FROM projects WHERE id=$1 FOR UPDATE", [
        input.projectId,
      ]);
      const version = required(
        (
          await client.query<{ edit_version: number }>(
            "SELECT edit_version FROM revisions WHERE id=$1 FOR UPDATE",
            [input.revisionId],
          )
        ).rows[0],
      ).edit_version;
      const rev = required(
        await repositories(client).revisions.get(input.revisionId),
      );
      if (
        run.project_id !== input.projectId ||
        run.revision_id !== input.revisionId ||
        run.generation_job_id !== job.id ||
        run.generation_version !== version ||
        rev.projectId !== input.projectId ||
        rev.id !== input.revisionId ||
        rev.status !== "draft" ||
        rev.storyboard ||
        !isDeepStrictEqual(rev.brief, input.brief)
      )
        throw new WorkflowError("Modular publication source changed.");
      const count = Math.ceil(input.brief.targetDurationSec / 120);
      const master = await this.readModularRecord(client, job, version, -1);
      if (!master || master.stage !== 0)
        throw new WorkflowError("Missing modular master plan.");
      const plan = modularRecordObject(master.payload);
      const identity = modularRecordObject(plan.identity);
      if (
        plan.policy !== MODULAR_DOCUMENTARY_ENGINE ||
        plan.runId !== job.id ||
        plan.outlineSourceRunId !== job.id ||
        !isDeepStrictEqual(plan.brief, modularRecordObject(input.brief)) ||
        plan.pacingProfileId !== input.pacingProfileId ||
        identity.provider !== input.generationSelection?.provider
      )
        throw new WorkflowError("Modular publication plan binding changed.");
      const checkpoints: unknown[] = [];
      for (let index = 0; index < 10; index++) {
        const row = await this.readModularRecord(client, job, version, index);
        if (index >= count) {
          if (row) throw new WorkflowError("Unexpected modular episode.");
          continue;
        }
        if (
          !row ||
          row.stage !== 24 ||
          modularRecordStage(modularRecordObject(row.payload)) !== 24 ||
          modularRecordObject(modularRecordObject(row.payload).input)
            .sectionIndex !== index
        )
          throw new WorkflowError(
            "Modular publication requires all complete episodes.",
          );
        checkpoints.push(row.payload);
      }
      const publication = compile(master.payload, checkpoints);
      const board = StoryboardSchema.parse(publication.storyboard);
      const source = validateProvenance(publication.provenance);
      if (
        source.model !== identity.model ||
        !source.promptVersion?.startsWith(MODULAR_DOCUMENTARY_ENGINE + "/") ||
        board.scenes.length !== count * 8 ||
        Math.round(
          board.scenes.reduce(
            (sum, scene) => sum + scene.estimatedDurationSec,
            0,
          ) * 10,
        ) !==
          input.brief.targetDurationSec * 10
      )
        throw new WorkflowError(
          "Modular publication provenance or planned duration changed.",
        );
      ProjectRevisionSchema.parse({ ...rev, storyboard: board });
      const result = JSON.stringify(publication.result);
      if (!result || Buffer.byteLength(result, "utf8") > 2 * 1024 * 1024)
        throw new WorkflowError(
          "Modular publication result exceeds its limit.",
        );
      const updated = await client.query(
        "UPDATE revisions SET storyboard=$4,model=$5,prompt_version=$6 WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' AND storyboard IS NULL RETURNING id",
        [
          input.revisionId,
          input.projectId,
          version,
          JSON.stringify(board),
          source.model,
          source.promptVersion,
        ],
      );
      if (updated.rowCount !== 1)
        throw new WorkflowError("Draft changed during modular publication.");
      await client.query("UPDATE projects SET updated_at=now() WHERE id=$1", [
        input.projectId,
      ]);
      await client.query(
        "UPDATE workflow_runs SET generation_result=$2,updated_at=now() WHERE revision_id=$1",
        [input.revisionId, result],
      );
    };
  }

  generationCompletion(
    job: QueueJob,
    storyboardInput: Storyboard,
    provenance: { model?: string; promptVersion?: string },
    result: unknown,
    automaticPreparation?: AutomaticNarrationPreparation,
  ): QueueCompletion {
    if (
      job.input.kind === "generate-storyboard" &&
      job.input.generationSelection?.documentaryEngine ===
        MODULAR_DOCUMENTARY_ENGINE
    )
      throw new WorkflowError(
        "Modular generation requires its own completion contract.",
      );
    const board = StoryboardSchema.parse(storyboardInput),
      source = validateProvenance(provenance);
    if (
      job.input.kind === "generate-storyboard" &&
      job.input.brief.documentaryVisualPolicy ===
        TECHNICAL_DOCUMENTARY_VISUAL_POLICY
    ) {
      const issue = productionVisualIssue(
        job.input.brief,
        board.scenes.map((scene) => ({ scene })),
      );
      if (issue) throw new WorkflowError(issue);
      if (
        !source.promptVersion
          ?.split("/")
          .includes(TECHNICAL_DOCUMENTARY_VISUAL_POLICY)
      )
        throw new WorkflowError(
          "Technical documentary generation provenance is missing.",
        );
    }
    if (automaticPreparation) {
      if (
        job.input.kind !== "generate-storyboard" ||
        !job.input.automaticPrivateExport
      )
        throw new WorkflowError("Unexpected automatic speech preparation.");
      validateAutomaticPreparation(
        board,
        job.input.brief,
        automaticPreparation,
      );
    }
    return async (client, completed) => {
      if (completed.id !== job.id)
        throw new WorkflowError("Publication job mismatch.");
      const run = await locked(client, job.input.revisionId);
      if (
        run.generation_job_id !== job.id ||
        job.input.kind !== "generate-storyboard"
      )
        throw new WorkflowError("Generation no longer current.");
      await client.query("SELECT id FROM projects WHERE id=$1 FOR UPDATE", [
        run.project_id,
      ]);
      const rev = required(
        await repositories(client).revisions.get(run.revision_id),
      );
      ProjectRevisionSchema.parse({ ...rev, storyboard: board });
      const r = await client.query<{ edit_version: number }>(
        "UPDATE revisions SET storyboard=$4,model=$5,prompt_version=$6 WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' AND storyboard IS NULL RETURNING id,edit_version",
        [
          run.revision_id,
          run.project_id,
          run.generation_version,
          JSON.stringify(board),
          source.model ?? null,
          source.promptVersion ?? null,
        ],
      );
      if (r.rowCount !== 1)
        throw new WorkflowError("Draft changed during generation.");
      await client.query("UPDATE projects SET updated_at=now() WHERE id=$1", [
        run.project_id,
      ]);
      await client.query(
        "UPDATE workflow_runs SET generation_result=$2,updated_at=now() WHERE revision_id=$1",
        [run.revision_id, JSON.stringify(result)],
      );
      if (automaticPreparation) {
        validateAutomaticPreparation(
          board,
          job.input.brief,
          automaticPreparation,
        );
        await persistAutomaticPreparation(
          client,
          run.project_id,
          automaticPreparation,
        );
      }
      if (
        job.input.automaticPrivateExport &&
        (automaticPreparation === undefined ||
          automaticPreparation.withinTarget) &&
        automaticStoryboardIssues(board, job.input.brief).length === 0
      ) {
        // The owner opted into private rendering when creating this exact
        // draft. This is snapshot authorization, not editorial acceptance.
        if (
          run.source_revision_id ||
          run.media_job_id ||
          (await readBrandBinding(client, run.revision_id)) ||
          (await readChannelBinding(client, run.revision_id))
        )
          throw new WorkflowError("Automatic private export binding changed.");
        const pointer = await client.query(
          "UPDATE projects SET current_draft_revision_id=NULL,updated_at=now() WHERE id=$1 AND current_draft_revision_id=$2",
          [run.project_id, run.revision_id],
        );
        if (pointer.rowCount !== 1)
          throw new WorkflowError("Automatic private draft changed.");
        const approved = await client.query(
          "UPDATE revisions SET status='approved',approved_at=now() WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' RETURNING id",
          [run.revision_id, run.project_id, required(r.rows[0]).edit_version],
        );
        if (approved.rowCount !== 1)
          throw new WorkflowError("Automatic private draft version changed.");
        await enqueueAutomaticStage(client, {
          schemaVersion: 1,
          projectId: run.project_id,
          revisionId: run.revision_id,
          kind: "prepare-media",
          narrationSettings: DEFAULT_NARRATION_SETTINGS,
          automaticPrivateExport: true,
        });
      }
    };
  }
  async mediaRecord(
    revisionId: string,
    sceneId: string,
  ): Promise<MediaRow | undefined> {
    const r = await this.pool.query<MediaRow>(
      "SELECT speech,captions FROM workflow_scene_media WHERE revision_id=$1 AND scene_id=$2",
      [IdSchema.parse(revisionId), IdSchema.parse(sceneId)],
    );
    return r.rows[0];
  }
  async checkpoint(
    job: QueueJob,
    sceneId: string,
    speech: unknown,
    captions: unknown,
    assetInput: Asset,
    keys?: { speech: string; caption?: string },
  ) {
    const asset = AssetSchema.parse(assetInput);
    await this.queue.withLease(leaseFor(job), async (client) => {
      const run = await locked(client, job.input.revisionId);
      if (
        (job.input.kind !== "prepare-media" &&
          job.input.kind !== "prepare-brand-media") ||
        run.media_job_id !== job.id
      )
        throw new WorkflowError("Media job no longer current.");
      const rev = required(
        await repositories(client).revisions.get(run.revision_id),
      );
      if (
        rev.status !== "approved" ||
        !rev.storyboard?.scenes.some((scene) => scene.id === sceneId)
      )
        throw new WorkflowError("Unknown approved scene.");
      const existing = await repositories(client).assets.get(asset.id);
      if (existing && !isDeepStrictEqual(existing, asset))
        throw new WorkflowError("Asset metadata conflict.");
      if (!existing) await repositories(client).assets.create(asset);
      await client.query(
        "INSERT INTO workflow_scene_media(revision_id,scene_id,speech,captions) VALUES ($1,$2,$3,$4) ON CONFLICT(revision_id,scene_id) DO UPDATE SET speech=excluded.speech,captions=excluded.captions,updated_at=now()",
        [
          run.revision_id,
          IdSchema.parse(sceneId),
          JSON.stringify(speech),
          captions === null ? null : JSON.stringify(captions),
        ],
      );
      if (keys) {
        const entries: [CacheKind, string, unknown][] = [
          ["speech", keys.speech, speech],
        ];
        if (keys.caption && captions !== null)
          entries.push(["caption", keys.caption, captions]);
        for (const [kind, key, record] of entries) {
          await client.query(
            "INSERT INTO artifact_cache(project_id,kind,cache_key,record,record_sha256) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(project_id,kind,cache_key) DO UPDATE SET record=excluded.record,record_sha256=excluded.record_sha256,updated_at=now()",
            [
              run.project_id,
              kind,
              checkedCacheKey(key),
              JSON.stringify(record),
              artifactHash(record),
            ],
          );
        }
      }
    });
  }
  async getPreparedBrand(revisionId: string) {
    const result = await this.pool.query<{
      plan_id: string;
      sha256: string;
    }>(
      "SELECT b.plan_id,b.sha256 FROM brand_media_results b JOIN workflow_runs w ON w.media_job_id=b.job_id AND w.revision_id=b.revision_id WHERE b.revision_id=$1",
      [IdSchema.parse(revisionId)],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    const saved = await new FrozenBrandPlanRepository(this.pool).get(
      row.plan_id,
    );
    if (
      !saved ||
      saved.sha256 !== row.sha256 ||
      saved.plan.content.revisionId !== revisionId
    )
      throw new WorkflowError("Prepared brand snapshot mismatch.");
    return saved;
  }

  brandMediaCompletion(job: QueueJob, input: BrandRenderPlan): QueueCompletion {
    const plan = BrandRenderPlanSchema.parse(input);
    return async (client, completed) => {
      if (
        completed.id !== job.id ||
        completed.status !== "completed" ||
        completed.attempt !== job.attempt ||
        job.input.kind !== "prepare-brand-media" ||
        !isDeepStrictEqual(completed.input, job.input)
      )
        throw new WorkflowError("Brand media publication job mismatch.");
      const run = await locked(client, job.input.revisionId);
      const binding = await readBrandBinding(client, run.revision_id);
      if (
        run.media_job_id !== job.id ||
        run.manifest_id ||
        run.project_id !== job.input.projectId ||
        !binding ||
        binding.preset.theme.id !== job.input.presetId ||
        binding.preset.revision !== job.input.presetVersion ||
        binding.sha256 !== job.input.presetSha256
      )
        throw new WorkflowError("Brand media job or preset no longer current.");
      const revision = required(
        await repositories(client).revisions.get(run.revision_id),
      );
      const rows = await client.query<{
        scene_id: string;
        speech: unknown;
        captions: unknown;
      }>(
        "SELECT scene_id,speech,captions FROM workflow_scene_media WHERE revision_id=$1",
        [run.revision_id],
      );
      matchBrandMediaCheckpoints(plan, revision, job.input, rows.rows);
      const saved = await freezeBrandPlan(client, plan);
      await client.query(
        "INSERT INTO brand_media_results(job_id,project_id,revision_id,plan_id,sha256) VALUES ($1,$2,$3,$4,$5)",
        [
          job.id,
          run.project_id,
          run.revision_id,
          saved.plan.content.id,
          saved.sha256,
        ],
      );
      await client.query(
        "UPDATE workflow_runs SET updated_at=now() WHERE revision_id=$1",
        [run.revision_id],
      );
    };
  }

  mediaCompletion(job: QueueJob, input: VideoManifest): QueueCompletion {
    const manifest = VideoManifestSchema.parse(input);
    return async (client, completed) => {
      if (completed.id !== job.id)
        throw new WorkflowError("Publication job mismatch.");
      const run = await locked(client, job.input.revisionId);
      if (
        job.input.kind !== "prepare-media" ||
        run.media_job_id !== job.id ||
        run.manifest_id
      )
        throw new WorkflowError("Media job no longer current.");
      const repo = repositories(client);
      const approved = required(await repo.revisions.get(run.revision_id));
      matchApprovedManifest(manifest, approved);
      if (isMixedAuthoredVisualPolicy(approved.brief.documentaryVisualPolicy)) {
        const issue = productionVisualIssue(
          approved.brief,
          manifest.scenes,
          true,
        );
        if (issue) throw new WorkflowError(issue);
      }
      if (
        manifest.scenes.some(
          (entry) => !entry.audioAssetId || !entry.captions.length,
        )
      )
        throw new WorkflowError("Narrated manifest required.");
      for (const asset of manifest.assets)
        if (!isDeepStrictEqual(await repo.assets.get(asset.id), asset))
          throw new WorkflowError("Missing frozen asset metadata.");
      const count = await client.query<{ count: string }>(
        "SELECT count(*) FROM workflow_scene_media WHERE revision_id=$1 AND captions IS NOT NULL",
        [run.revision_id],
      );
      if (Number(count.rows[0]?.count) !== manifest.scenes.length)
        throw new WorkflowError("Missing scene checkpoints.");
      await client.query(
        "INSERT INTO frozen_manifests(id,project_id,revision_id,manifest,sha256) VALUES ($1,$2,$3,$4,$5)",
        [
          manifest.id,
          run.project_id,
          run.revision_id,
          JSON.stringify(manifest),
          manifestHash(manifest),
        ],
      );
      await client.query(
        "UPDATE workflow_runs SET manifest_id=$2,updated_at=now() WHERE revision_id=$1",
        [run.revision_id, manifest.id],
      );
      if (job.input.automaticPrivateExport) {
        const revision = required(await repo.revisions.get(run.revision_id));
        if (
          automaticDurationWithin(revision.brief.targetDurationSec, manifest) &&
          !productionVisualIssue(revision.brief, manifest.scenes, true)
        )
          await enqueueAutomaticStage(client, {
            schemaVersion: 1,
            projectId: run.project_id,
            revisionId: run.revision_id,
            kind: "render",
            manifestId: manifest.id,
            automaticPrivateExport: true,
          });
      }
    };
  }
  renderCompletion(
    job: QueueJob,
    manifest: VideoManifest,
    exportId: string,
  ): QueueCompletion {
    return async (client, completed) => {
      if (completed.id !== job.id)
        throw new WorkflowError("Publication job mismatch.");
      const run = await locked(client, job.input.revisionId);
      if (
        job.input.kind !== "render" ||
        run.render_job_id !== job.id ||
        run.manifest_id !== manifest.id ||
        run.export_id
      )
        throw new WorkflowError("Render job no longer current.");
      await repositories(client).exports.create(job.id, manifest, exportId);
      await client.query(
        "UPDATE workflow_runs SET export_id=$2,updated_at=now() WHERE revision_id=$1",
        [run.revision_id, exportId],
      );
    };
  }
}
