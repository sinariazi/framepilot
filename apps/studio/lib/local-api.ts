import {
  ApiErrorSchema,
  StoredChannelProfileSchema,
  StoredCreatorChannelV1Schema,
  ChannelEditorialStyleViewSchema,
  editorialStyleMatchesChannel,
  StoredNativeThemeV1Schema,
  NativeThemeListResponseSchema,
  CreateNativeThemeRequestSchema,
  AppendNativeThemeRequestSchema,
  CreateNativeVideoRequestSchema,
  isMixedAuthoredVisualPolicy,
  CreateNativeVideoResponseSchema,
  CreatorChannelListResponseSchema,
  CreateCreatorChannelRequestSchema,
  ReplaceCreatorChannelRequestSchema,
  ChannelProfileListResponseSchema,
  ChannelProfileHistoryResponseSchema,
  CreateChannelProfileRequestSchema,
  AppendChannelProfileRequestSchema,
  CreateChannelDraftRequestSchema,
  CreateChannelDraftResponseSchema,
  StoredBrandPresetSchema,
  BrandPresetListResponseSchema,
  BrandPresetHistoryResponseSchema,
  CreateBrandPresetRequestSchema,
  AppendBrandPresetRequestSchema,
  ApplyBrandPresetRequestSchema,
  ApplyBrandPresetResponseSchema,
  PrepareBrandMediaRequestSchema,
  SubmitBrandRenderRequestSchema,
  BrandProductionResponseSchema,
  BrandExportDetailResponseSchema,
  CaptionEditRequestSchema,
  CaptionRecoveryRequestSchema,
  CaptionRecoveryResponseSchema,
  IllustrationEditRequestSchema,
  IllustrationEditCapabilitySchema,
  IllustrationAssetListResponseSchema,
  RegenerateMediaRequestSchema,
  MediaRegenerationResponseSchema,
  NarrationSettingsSchema,
  VoicePreviewResponseSchema,
  SceneProposalRequestSchema,
  SceneProposalRecordSchema,
  SceneProposalListResponseSchema,
  SceneProposalDecisionRequestSchema,
  AssetDetailResponseSchema,
  ExportArtifactMetadataSchema,
  ExportDetailResponseSchema,
  RenderHistoryResponseSchema,
  ExportFileNameSchema,
  SubmitJobRequestSchema,
  SubmitJobResponseSchema,
  CancelJobRequestSchema,
  JobDetailResponseSchema,
  JobEventsResponseSchema,
  EditStoryboardRequestSchema,
  ApproveRevisionRequestSchema,
  ForkRevisionRequestSchema,
  confirmedNarrationReformulation,
  QWEN_AUTHORED_PACING_PROFILE_ID,
  ForkRevisionResponseSchema,
  RevisionStateResponseSchema,
  RevisionDetailResponseSchema,
  FrozenManifestResponseSchema,
  ProjectRevisionSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  IdSchema,
  ListRequestSchema,
  ProjectDetailResponseSchema,
  ProjectListResponseSchema,
  ProjectSchema,
  RenameVideoRequestSchema,
  DeleteVideoRequestSchema,
  VideoTrashResponseSchema,
  ProjectPurgePlanSchema,
  ProjectPurgeRequestSchema,
  ProjectPurgeResultSchema,
  ProjectPurgePendingSchema,
  ProjectPurgeBatchPlanSchema,
  ProjectPurgeBatchResultSchema,
  type ApiErrorCode,
} from "@framepilot/schemas";
import {
  repositories,
  ProjectLibraryConflict,
  ProjectPurgeService,
  BrandPresetRepository,
  ChannelProfileRepository,
  CreatorChannelRepository,
  readEditorialStyle,
  NativeThemeRepository,
  readNativeProjectTheme,
  CreatorChannelConflict,
  BrandPresetConflict,
  BrandRenderQueue,
  WorkflowService,
  WorkflowError,
  type QueueJob,
} from "@framepilot/storage";

import { loadRuntimeConfig } from "@framepilot/runtime";
import { isLocalRequest } from "./local-origin.ts";
import {
  AssetError,
  LocalAssetStore,
  verifyStoredIllustration,
  loadCaptionSource,
  validateCaptionRecord,
  shouldReconcileSceneCaptions,
  reviewMeasuredCaption,
  captionRecoveryEvidence,
  makeCaptionRecovery,
  readCaptionRecovery,
  saveCaptionRecovery,
  CaptionError,
} from "@framepilot/media";
import { isDeepStrictEqual } from "node:util";
import { illustrationResponse } from "./illustration-response.ts";
import {
  assetResponse,
  brandExportResponse,
  exportResponse,
  MediaIntegrityError,
} from "./media-response.ts";

type Database = ConstructorParameters<typeof WorkflowService>[0];
const maxJsonBytes = 64 * 1024;
const maxStoryboardBytes = 2 * 1024 * 1024;
const jsonReadTimeoutMs = 10000;
const maxJsonChunks = 16384;
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}
const invalid = () => new HttpError(400, "INVALID_REQUEST", "Invalid request.");
const missing = () => new HttpError(404, "NOT_FOUND", "Resource not found.");
const forbidden = () =>
  new HttpError(
    403,
    "FORBIDDEN",
    "Only same-origin local requests are allowed.",
  );
const method = () =>
  new HttpError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
const conflict = () =>
  new HttpError(409, "CONFLICT", "Resource state or version conflict.");
const lifecycleConflicts = new Set([
  "Draft version conflict.",
  "Channel drafts require the profile-aware generation workflow.",
  "Channel draft identity is immutable.",
  "Reviewed channel profile version or digest mismatch.",
  "Creator theme version or digest mismatch.",
  "Requested theme does not belong to this channel.",
  "Requested channel theme version or digest changed.",
  "Creator channel not found.",
  "Reviewed native theme version or digest mismatch.",
  "Brand presentation requires a saved native theme.",
  "Native brand presentation currently supports short videos only.",
  "Draft style must match saved theme.",
  "Review a storyboard matching the saved cartoon style before approval.",
  "Brand application requires the current reviewed draft version.",
  "Resolve active jobs and current proposals.",
  "Revision is not the current draft.",
  "Approval requires current reviewed storyboard and version.",
  "Review a completed narrated storyboard before approval.",
  "Project already has a draft.",
  "Source must be an approved project revision.",
  "Stage is already active or completed.",
  "Approved brand media binding required.",
  "Branded media preparation requires renderer integration.",
  "Generation requires an empty draft.",
  "Authored video requires an imported storyboard.",
  "Authored native video requires an ordinary native theme.",
  "Authored native video requires the exact compatible native theme.",
  "Edit the authored storyboard directly; AI scene proposals are not enabled for this policy.",
  "Imported calibrated documentary requires Kokoro af_sarah at speed 1.",
  "Imported calibrated documentary requires Kokoro am_michael at speed 1.",
  "Michael requires a bound authored narration profile.",
  "Michael authored narration is not enabled.",
  "Qwen authored narration is not enabled.",
  "Qwen requires a bound authored narration profile.",
  "Imported calibrated documentary requires Qwen sina_clone_v1 at speed 1.",
  "Missing or invalid authored storyboard pacing receipt.",
  "Authored storyboard pacing provenance changed.",
  "Modular documentary generation is not enabled.",
  "Documentary engine requires calibrated English documentary pacing.",
  "Stage requires generated and approved storyboard.",
  "Render requires completed media and frozen manifest.",
  "Render snapshot changed.",
  "Only active jobs can be cancelled.",
  "Scene proposal is already active.",
  "Voice preview is already active.",
  "Voice preview requires approved revision.",
  "Caption edit requires current unrendered media.",
  "Illustration edit requires current unrendered media.",
  "Invalid illustration edit.",
  "Missing frozen asset metadata.",
  "Media regeneration is already active.",
  "Regeneration requires current unrendered media.",
  "Resolve active scene regeneration and current-version proposals before approval.",
  "Scene proposal already decided.",
  "Scene proposal source changed.",
  "Narration correction source changed.",
  "Selected scene is not in the saved storyboard.",
]);
async function revisionAction<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && lifecycleConflicts.has(error.message))
      throw conflict();
    throw error;
  }
}
function jobDetail(job: QueueJob) {
  return JobDetailResponseSchema.parse({
    id: job.id,
    projectId: job.input.projectId,
    revisionId: job.input.revisionId,
    kind: job.input.kind,
    status: job.status,
    attempt: job.attempt,
    maxAttempts: job.maxAttempts,
    progress: job.progress,
    errorCode: job.errorCode,
    cancelRequestedAt: job.cancelRequestedAt,
    finishedAt: job.finishedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    availableAt: job.availableAt,
  });
}
function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function id(value: unknown) {
  const result = IdSchema.safeParse(value);
  if (!result.success) throw invalid();
  return result.data;
}
function page(request: Request) {
  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) {
    if (!["limit", "after"].includes(key) || params.getAll(key).length !== 1)
      throw invalid();
  }
  const raw = params.get("limit") ?? "50";
  if (!/^[1-9][0-9]{0,2}$/.test(raw)) throw invalid();
  const result = ListRequestSchema.safeParse({
    limit: Number(raw),
    after: params.get("after") ?? undefined,
  });
  if (!result.success) throw invalid();
  return result.data;
}
function presetVersion(raw: unknown) {
  if (
    typeof raw !== "string" ||
    !/^[1-9][0-9]{0,9}$/.test(raw) ||
    Number(raw) > 2147483647
  )
    throw invalid();
  return Number(raw);
}
function presetHistoryPage(request: Request) {
  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) {
    if (!["limit", "before"].includes(key) || params.getAll(key).length !== 1)
      throw invalid();
  }
  const raw = params.get("limit") ?? "50";
  if (!/^[1-9][0-9]{0,2}$/.test(raw) || Number(raw) > 100) throw invalid();
  return {
    limit: Number(raw),
    before: params.has("before")
      ? presetVersion(params.get("before"))
      : undefined,
  };
}
function noQuery(request: Request) {
  if (new URL(request.url).search) throw invalid();
}
async function readJson(
  request: Request,
  maxBytes = maxJsonBytes,
): Promise<unknown> {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  )
    throw new HttpError(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Expected application/json.",
    );
  const tooLarge = () =>
    new HttpError(
      413,
      "PAYLOAD_TOO_LARGE",
      "Request body exceeds the allowed size.",
    );
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))
    throw tooLarge();
  if (!request.body) throw invalid();
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0,
    chunks = 0,
    content = "";
  const deadline = performance.now() + jsonReadTimeoutMs;
  const timeout = () =>
    new HttpError(408, "REQUEST_TIMEOUT", "Request body read timed out.");
  let stopped: HttpError | undefined;
  // Cancellation resolves pending reads without waiting for an untrusted
  // underlying source's cancel callback to finish.
  function stop(error: HttpError) {
    if (stopped) return;
    stopped = error;
    void reader.cancel().catch(() => {});
  }
  const abort = () => stop(invalid());
  const timer = setTimeout(() => stop(timeout()), jsonReadTimeoutMs);
  request.signal.addEventListener("abort", abort, { once: true });
  function check() {
    if (request.signal.aborted) abort();
    if (performance.now() >= deadline) stop(timeout());
    if (stopped) throw stopped;
  }
  try {
    for (;;) {
      check();
      const { done, value } = await reader.read();
      check();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes || ++chunks > maxJsonChunks) throw tooLarge();
      content += decoder.decode(value, { stream: true });
    }
    content += decoder.decode();
    return JSON.parse(content) as unknown;
  } catch (error) {
    const failure = stopped ?? (error instanceof HttpError ? error : invalid());
    stop(failure);
    throw failure;
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}

// Only recognized routes may reach the Trash lookup. Preserve existing
// method, query and feature-gate validation before service access.
async function requireActiveProject(
  db: Database,
  table: "revisions" | "jobs",
  resourceId: string,
) {
  const hidden = await db.query(
    "SELECT 1 FROM " + table + " r JOIN project_trash t ON t.project_id=r.project_id WHERE r.id=$1",
    [resourceId],
  );
  if (hidden.rowCount) throw missing();
}

export function createLocalApi(
  getDatabase: () => Database,
  getDataDir = () => loadRuntimeConfig().dataDir,
) {
  return async (
    request: Request,
    segments: readonly string[],
  ): Promise<Response> => {
    try {
      if (!isLocalRequest(request)) throw forbidden();
      if (
        segments.length === 2 &&
        segments[0] === "capabilities" &&
        segments[1] === "illustration-edit"
      ) {
        if (request.method !== "GET") throw method();
        noQuery(request);
        return json(
          IllustrationEditCapabilitySchema.parse({
            enabled: process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT === "1",
          }),
        );
      }
      if (segments.length === 1 && segments[0] === "illustrations") {
        if (request.method !== "GET") throw method();
        if (process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT !== "1")
          throw missing();
        const { limit, after } = page(request);
        return json(
          IllustrationAssetListResponseSchema.parse(
            await repositories(getDatabase()).assets.listIllustrations(
              limit,
              after,
            ),
          ),
        );
      }
      const [resource, rawId, action, filename] = segments;
      if (resource === "project-trash" && segments.length === 1) {
        if (request.method !== "GET") throw method();
        const { limit, after } = page(request);
        return json(ProjectListResponseSchema.parse(await repositories(getDatabase()).projects.listTrash(limit, after)));
      }
      if (resource === "project-trash" && segments.length === 3 &&
          ((rawId === "actions" && action === "purge-all") || action === "purge")) {
        noQuery(request);
        if (request.method !== "GET" && request.method !== "POST") throw method();
        const all = action === "purge-all";
        const projectId = all ? null : id(rawId);
        const parsed = request.method === "POST"
          ? ProjectPurgeRequestSchema.safeParse(await readJson(request)) : null;
        if (parsed && !parsed.success) throw invalid();
        const service = new ProjectPurgeService(getDatabase(), getDataDir());
        if (!parsed) return projectId === null
          ? json(ProjectPurgeBatchPlanSchema.parse(await service.previewAll()))
          : json(ProjectPurgePlanSchema.parse(await service.preview(projectId)));
        if (!parsed.success) throw invalid();
        return projectId === null
          ? json(ProjectPurgeBatchResultSchema.parse(await service.purgeAll(parsed.data.digest)))
          : json(ProjectPurgeResultSchema.parse(await service.purge(projectId, parsed.data.digest)));
      }
      if (resource === "project-purge-receipts") {
        noQuery(request);
        if (segments.length === 1 && request.method === "GET")
          return json(ProjectPurgePendingSchema.parse(await new ProjectPurgeService(getDatabase(), getDataDir()).pending()));
        if (segments.length === 2 && request.method === "POST") {
          const projectId = id(rawId);
          return json(ProjectPurgeResultSchema.parse(await new ProjectPurgeService(getDatabase(), getDataDir()).cleanup(projectId)));
        }
        throw method();
      }
      if (resource === "project-trash" && segments.length === 2) {
        if (request.method !== "POST") throw method();
        noQuery(request);
        return json(VideoTrashResponseSchema.parse(await repositories(getDatabase()).projects.restoreVideo(id(rawId))));
      }
      if (resource === "projects" && segments.length === 2 && request.method === "PATCH") {
        noQuery(request);
        const parsed = RenameVideoRequestSchema.safeParse(await readJson(request));
        if (!parsed.success) throw invalid();
        return json(ProjectSchema.parse(await repositories(getDatabase()).projects.renameVideo(id(rawId), parsed.data)));
      }
      if (resource === "projects" && segments.length === 3 && action === "trash") {
        if (request.method !== "POST") throw method();
        noQuery(request);
        const parsed = DeleteVideoRequestSchema.safeParse(await readJson(request));
        if (!parsed.success) throw invalid();
        return json(VideoTrashResponseSchema.parse(await repositories(getDatabase()).projects.trashVideo(id(rawId), parsed.data)));
      }
      // Separate opt-in until migration 024 and the new UI are qualified.
      // No legacy project list, creation or job route changes.
      if (resource === "creator-native-themes") {
        if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1")
          throw missing();
        if (segments.length === 1) {
          if (request.method === "GET") {
            const { limit, after } = page(request);
            return json(
              NativeThemeListResponseSchema.parse(
                await new NativeThemeRepository(getDatabase()).list(
                  limit,
                  after,
                ),
              ),
            );
          }
          if (request.method !== "POST") throw method();
          noQuery(request);
          const parsed = CreateNativeThemeRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            StoredNativeThemeV1Schema.parse(
              await new NativeThemeRepository(getDatabase()).create(
                parsed.data.preset,
              ),
            ),
            201,
          );
        }
        const presetId = id(rawId);
        if (action !== "versions") throw missing();
        if (segments.length === 3 && request.method === "POST") {
          noQuery(request);
          const parsed = AppendNativeThemeRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success || parsed.data.preset.theme.id !== presetId)
            throw invalid();
          return json(
            StoredNativeThemeV1Schema.parse(
              await new NativeThemeRepository(getDatabase()).append(
                parsed.data.preset,
                parsed.data.expectedVersion,
              ),
            ),
            201,
          );
        }
        if (segments.length !== 4) throw missing();
        if (request.method !== "GET") throw method();
        noQuery(request);
        const version = presetVersion(filename);
        const saved = await new NativeThemeRepository(getDatabase()).get(
          presetId,
          version,
        );
        if (!saved) throw missing();
        return json(StoredNativeThemeV1Schema.parse(saved));
      }
      if (resource === "creator-native-editorial-plan") {
        if (
          process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1" ||
          process.env.FRAMEPILOT_ENABLE_EDITORIAL_PLANNING !== "1" ||
          segments.length !== 1
        ) throw missing();
        if (request.method !== "POST") throw method();
        noQuery(request);
        const parsed = CreateNativeVideoRequestSchema.safeParse(
          await readJson(request, maxStoryboardBytes),
        );
        if (!parsed.success) throw invalid();
        const { planEditorialDraft, canPlanEditorialDraft } = await import("./editorial-draft.ts");
        if (!canPlanEditorialDraft(parsed.data)) throw invalid();
        return json(await planEditorialDraft(parsed.data));
      }
      if (resource === "creator-native-videos") {
        if (
          process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1" ||
          segments.length !== 1
        )
          throw missing();
        if (request.method !== "POST") throw method();
        noQuery(request);
        const parsed = CreateNativeVideoRequestSchema.safeParse(
          await readJson(request, maxStoryboardBytes),
        );
        if (!parsed.success) throw invalid();
        return json(
          CreateNativeVideoResponseSchema.parse(
            await revisionAction(() =>
              new WorkflowService(getDatabase()).createNativeVideo(parsed.data),
            ),
          ),
          201,
        );
      }
      if (
        resource === "projects" &&
        segments.length === 3 &&
        action === "native-theme"
      ) {
        if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1")
          throw missing();
        if (request.method !== "GET") throw method();
        noQuery(request);
        const projectId = id(rawId),
          db = getDatabase();
        if (!(await repositories(db).projects.get(projectId))) throw missing();
        const saved = await readNativeProjectTheme(db, projectId);
        return json(saved ? StoredNativeThemeV1Schema.parse(saved) : null);
      }
      if (resource === "creator-standalone-projects") {
        if (
          process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1" ||
          segments.length !== 1
        )
          throw missing();
        if (request.method !== "GET") throw method();
        const { limit, after } = page(request);
        return json(
          ProjectListResponseSchema.parse(
            await repositories(getDatabase()).projects.listByCreatorChannel(
              null,
              limit,
              after,
            ),
          ),
        );
      }
      if (resource === "creator-channels") {
        if (process.env.FRAMEPILOT_ENABLE_CREATOR_WORKFLOW !== "1")
          throw missing();
        if (segments.length === 1) {
          if (request.method === "GET") {
            const { limit, after } = page(request);
            return json(
              CreatorChannelListResponseSchema.parse(
                await new CreatorChannelRepository(getDatabase()).list(
                  limit,
                  after,
                ),
              ),
            );
          }
          if (request.method !== "POST") throw method();
          noQuery(request);
          const parsed = CreateCreatorChannelRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            StoredCreatorChannelV1Schema.parse(
              await revisionAction(() =>
                new CreatorChannelRepository(getDatabase()).create(
                  parsed.data.channel,
                ),
              ),
            ),
            201,
          );
        }
        const channelId = id(rawId);
        if (segments.length === 2) {
          if (request.method === "GET") {
            noQuery(request);
            const saved = await new CreatorChannelRepository(getDatabase()).get(
              channelId,
            );
            if (!saved) throw missing();
            return json(StoredCreatorChannelV1Schema.parse(saved));
          }
          if (request.method !== "PATCH") throw method();
          noQuery(request);
          const parsed = ReplaceCreatorChannelRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success || parsed.data.channel.id !== channelId)
            throw invalid();
          const repo = new CreatorChannelRepository(getDatabase());
          if (!(await repo.get(channelId))) throw missing();
          return json(
            StoredCreatorChannelV1Schema.parse(
              await revisionAction(() =>
                repo.replace(
                  parsed.data.channel,
                  parsed.data.expectedEditVersion,
                ),
              ),
            ),
          );
        }
        if (segments.length !== 3) throw missing();
        if (action === "editorial-style") {
          if (request.method !== "GET") throw method();
          noQuery(request);
          const db = getDatabase();
          const channel = await new CreatorChannelRepository(db).get(channelId);
          if (!channel) throw missing();
          const installed = (await db.query("SELECT 1 FROM framepilot_migrations WHERE version=26")).rowCount === 1;
          const style = installed ? await readEditorialStyle(db, channelId) : undefined;
          const status = !installed ? "migration-pending" : !style ? "missing" :
            !editorialStyleMatchesChannel(style.style, channel) ? "stale" : style.style.reviewStatus;
          return json(ChannelEditorialStyleViewSchema.parse({ status, editorialStyle: style ?? null }));
        }
        if (action === "projects") {
          if (request.method !== "GET") throw method();
          const { limit, after } = page(request);
          const db = getDatabase();
          if (!(await new CreatorChannelRepository(db).get(channelId)))
            throw missing();
          return json(
            ProjectListResponseSchema.parse(
              await repositories(db).projects.listByCreatorChannel(
                channelId,
                limit,
                after,
              ),
            ),
          );
        }
        if (action === "drafts") {
          if (process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING !== "1")
            throw missing();
          if (request.method !== "POST") throw method();
          noQuery(request);
          const parsed = CreateChannelDraftRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          const { title, request: video, expectedSha256 } = parsed.data;
          if (
            !video.topic.trim() ||
            (video.targetDurationSec !== undefined &&
              (video.kind === "short"
                ? video.targetDurationSec < 5 || video.targetDurationSec > 120
                : video.targetDurationSec < 900 ||
                  video.targetDurationSec > 1200))
          )
            throw invalid();
          const db = getDatabase();
          if (!(await new CreatorChannelRepository(db).get(channelId)))
            throw missing();
          // Authoring-only: preserve the exact profile lock. No job insertion.
          return json(
            CreateChannelDraftResponseSchema.parse(
              await revisionAction(() =>
                new WorkflowService(db).createChannelDraft(
                  title,
                  video,
                  expectedSha256,
                  channelId,
                ),
              ),
            ),
            201,
          );
        }
        throw missing();
      }
      if (resource === "channel-profiles") {
        if (process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING !== "1")
          throw missing();
        if (segments.length === 1) {
          if (request.method === "GET") {
            const { limit, after } = page(request);
            return json(
              ChannelProfileListResponseSchema.parse(
                await new ChannelProfileRepository(getDatabase()).list(
                  limit,
                  after,
                ),
              ),
            );
          }
          if (request.method !== "POST") throw method();
          noQuery(request);
          const parsed = CreateChannelProfileRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            StoredChannelProfileSchema.parse(
              await new ChannelProfileRepository(getDatabase()).create(
                parsed.data.profile,
              ),
            ),
            201,
          );
        }
        const presetId = id(rawId);
        if (segments.length === 2) {
          if (request.method !== "GET") throw method();
          noQuery(request);
          const latest = await new ChannelProfileRepository(
            getDatabase(),
          ).latest(presetId);
          if (!latest) throw missing();
          return json(StoredChannelProfileSchema.parse(latest));
        }
        if (action !== "versions") throw missing();
        if (segments.length === 3 && request.method === "POST") {
          noQuery(request);
          const parsed = AppendChannelProfileRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success || parsed.data.profile.theme.id !== presetId)
            throw invalid();
          return json(
            StoredChannelProfileSchema.parse(
              await new ChannelProfileRepository(getDatabase()).append(
                parsed.data.profile,
                parsed.data.expectedVersion,
              ),
            ),
            201,
          );
        }
        if (segments.length !== 3 && segments.length !== 4) throw missing();
        if (request.method !== "GET") throw method();
        if (segments.length === 4) {
          noQuery(request);
          const version = presetVersion(filename);
          const saved = await new ChannelProfileRepository(getDatabase()).get(
            presetId,
            version,
          );
          if (!saved) throw missing();
          return json(StoredChannelProfileSchema.parse(saved));
        }
        const { limit, before } = presetHistoryPage(request);
        const repo = new ChannelProfileRepository(getDatabase());
        if (!(await repo.latest(presetId))) throw missing();
        const versions = await repo.versions(presetId, limit, before);
        return json(
          ChannelProfileHistoryResponseSchema.parse({
            versions,
            nextBefore:
              versions.length === limit && versions.at(-1)!.profile.revision > 1
                ? versions.at(-1)!.profile.revision
                : null,
          }),
        );
      }
      if (resource === "channel-drafts") {
        if (process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING !== "1")
          throw missing();
        if (segments.length !== 1) throw missing();
        if (request.method !== "POST") throw method();
        noQuery(request);
        const parsed = CreateChannelDraftRequestSchema.safeParse(
          await readJson(request),
        );
        if (!parsed.success) throw invalid();
        const { title, request: video, expectedSha256 } = parsed.data;
        if (
          !video.topic.trim() ||
          (video.targetDurationSec !== undefined &&
            (video.kind === "short"
              ? video.targetDurationSec < 5 || video.targetDurationSec > 120
              : video.targetDurationSec < 900 ||
                video.targetDurationSec > 1200))
        )
          throw invalid();
        return json(
          CreateChannelDraftResponseSchema.parse(
            await revisionAction(() =>
              new WorkflowService(getDatabase()).createChannelDraft(
                title,
                video,
                expectedSha256,
              ),
            ),
          ),
          201,
        );
      }
      if (
        resource === "revisions" &&
        segments.length === 3 &&
        action === "channel-profile"
      ) {
        if (process.env.FRAMEPILOT_ENABLE_CHANNEL_AUTHORING !== "1")
          throw missing();
        if (request.method !== "GET") throw method();
        noQuery(request);
        const revisionId = id(rawId);
        const db = getDatabase();
        await requireActiveProject(db, "revisions", revisionId);
        if (!(await repositories(db).revisions.get(revisionId)))
          throw missing();
        const binding = await new WorkflowService(db).getChannelProfile(
          revisionId,
        );
        return json(binding ? StoredChannelProfileSchema.parse(binding) : null);
      }
      if (resource === "brand-presets") {
        if (segments.length === 1) {
          if (request.method === "GET") {
            const { limit, after } = page(request);
            return json(
              BrandPresetListResponseSchema.parse(
                await new BrandPresetRepository(getDatabase()).list(
                  limit,
                  after,
                ),
              ),
            );
          }
          if (request.method !== "POST") throw method();
          noQuery(request);
          const parsed = CreateBrandPresetRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            StoredBrandPresetSchema.parse(
              await new BrandPresetRepository(getDatabase()).create(
                parsed.data.preset,
              ),
            ),
            201,
          );
        }
        const presetId = id(rawId);
        if (segments.length === 2) {
          if (request.method !== "GET") throw method();
          noQuery(request);
          const latest = await new BrandPresetRepository(getDatabase()).latest(
            presetId,
          );
          if (!latest) throw missing();
          return json(StoredBrandPresetSchema.parse(latest));
        }
        if (action !== "versions") throw missing();
        if (segments.length === 3 && request.method === "POST") {
          noQuery(request);
          const parsed = AppendBrandPresetRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success || parsed.data.preset.theme.id !== presetId)
            throw invalid();
          return json(
            StoredBrandPresetSchema.parse(
              await new BrandPresetRepository(getDatabase()).append(
                parsed.data.preset,
                parsed.data.expectedVersion,
              ),
            ),
            201,
          );
        }
        if (segments.length !== 3 && segments.length !== 4) throw missing();
        if (request.method !== "GET") throw method();
        if (segments.length === 4) {
          noQuery(request);
          const version = presetVersion(filename);
          const saved = await new BrandPresetRepository(getDatabase()).get(
            presetId,
            version,
          );
          if (!saved) throw missing();
          return json(StoredBrandPresetSchema.parse(saved));
        }
        const { limit, before } = presetHistoryPage(request);
        const repo = new BrandPresetRepository(getDatabase());
        if (!(await repo.latest(presetId))) throw missing();
        const versions = await repo.versions(presetId, limit, before);
        return json(
          BrandPresetHistoryResponseSchema.parse({
            versions,
            nextBefore:
              versions.length === limit && versions.at(-1)!.preset.revision > 1
                ? versions.at(-1)!.preset.revision
                : null,
          }),
        );
      }
      if (
        resource === "revisions" &&
        segments.length === 3 &&
        action === "brand-preset"
      ) {
        if (!["GET", "POST"].includes(request.method)) throw method();
        noQuery(request);
        const revisionId = id(rawId);
        if (request.method === "GET") {
          const db = getDatabase();
          await requireActiveProject(db, "revisions", revisionId);
          if (!(await repositories(db).revisions.get(revisionId)))
            throw missing();
          const binding = await new WorkflowService(db).getBrandPreset(
            revisionId,
          );
          return json(binding ? StoredBrandPresetSchema.parse(binding) : null);
        }
        const parsed = ApplyBrandPresetRequestSchema.safeParse(
          await readJson(request),
        );
        if (!parsed.success) throw invalid();
        const { expectedVersion, presetId, presetVersion } = parsed.data;
        const db = getDatabase();
        await requireActiveProject(db, "revisions", revisionId);
        try {
          return json(
            ApplyBrandPresetResponseSchema.parse(
              await revisionAction(() =>
                new WorkflowService(db).applyBrandPreset(
                  revisionId,
                  expectedVersion,
                  presetId,
                  presetVersion,
                ),
              ),
            ),
          );
        } catch (error) {
          if (
            error instanceof WorkflowError &&
            (error.message === "Brand preset version not found." ||
              error.message === "Required workflow record is missing.")
          )
            throw missing();
          throw error;
        }
      }
      if (
        resource === "revisions" &&
        segments.length === 3 &&
        (action === "brand-production" ||
          action === "brand-media" ||
          action === "brand-render")
      ) {
        if (request.method !== (action === "brand-production" ? "GET" : "POST"))
          throw method();
        noQuery(request);
        const revisionId = id(rawId);
        const body =
          action === "brand-production" ? undefined : await readJson(request);
        const media =
          action === "brand-media"
            ? PrepareBrandMediaRequestSchema.safeParse(body)
            : undefined;
        const render =
          action === "brand-render"
            ? SubmitBrandRenderRequestSchema.safeParse(body)
            : undefined;
        if (media?.success === false || render?.success === false)
          throw invalid();
        const db = getDatabase();
        await requireActiveProject(db, "revisions", revisionId);
        const service = new WorkflowService(db);
        const revision = await repositories(db).revisions.get(revisionId);
        if (!revision) throw missing();
        const binding = await service.getBrandPreset(revisionId);
        if (!binding || revision.status !== "approved") throw conflict();
        if (media?.success) {
          if (media.data.expectedPresetSha256 !== binding.sha256)
            throw conflict();
          return json(
            SubmitJobResponseSchema.parse(
              await revisionAction(() =>
                service.submit(
                  revisionId,
                  "prepare-brand-media",
                  3,
                  media.data.narrationSettings,
                ),
              ),
            ),
            202,
          );
        }
        const prepared = await service.getPreparedBrand(revisionId);
        if (
          prepared &&
          (prepared.plan.content.projectId !== revision.projectId ||
            !isDeepStrictEqual(prepared.plan.preset, binding.preset))
        )
          throw new MediaIntegrityError();
        const queue = new BrandRenderQueue(db);
        if (render?.success) {
          if (
            !prepared ||
            prepared.plan.content.id !== render.data.brandPlanId ||
            prepared.sha256 !== render.data.brandPlanSha256
          )
            throw conflict();
          try {
            const job = await queue.submit(
              prepared.plan.content.id,
              prepared.sha256,
              render.data.captionMode,
            );
            return json(
              SubmitJobResponseSchema.parse({
                jobId: job.id,
                revisionId,
                kind: job.input.kind,
              }),
              202,
            );
          } catch (error) {
            if (
              typeof error === "object" &&
              error !== null &&
              "code" in error &&
              error.code === "23505" &&
              "constraint" in error &&
              error.constraint === "one_active_brand_render_per_revision"
            )
              throw conflict();
            throw error;
          }
        }
        const job = prepared
          ? await queue.latestPreparedJob(
              revisionId,
              prepared.plan.content.id,
              prepared.sha256,
            )
          : undefined;
        let status = null;
        if (job) {
          if (job.input.kind !== "render-brand")
            throw Error("Brand render identity mismatch.");
          const published =
            job.status === "completed"
              ? await queue.getExport(job.id)
              : undefined;
          if (job.status === "completed" && !published)
            throw new MediaIntegrityError();
          status = {
            job: jobDetail(job),
            request: {
              brandPlanId: job.input.brandPlanId,
              brandPlanSha256: job.input.brandPlanSha256,
              captionMode: job.input.captionMode,
            },
            exportId: published?.id ?? null,
          };
        }
        return json(
          BrandProductionResponseSchema.parse({
            projectId: revision.projectId,
            revisionId,
            prepared: prepared ?? null,
            render: status,
          }),
        );
      }
      if (resource === "brand-exports") {
        if (
          segments.length !== 2 &&
          !(segments.length === 4 && action === "files")
        )
          throw missing();
        if (request.method !== "GET") throw method();
        noQuery(request);
        const exportId = id(rawId);
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(exportId))
          throw missing();
        const file =
          action === "files"
            ? ExportFileNameSchema.safeParse(filename)
            : undefined;
        if (file && !file.success) throw missing();
        const record = await new BrandRenderQueue(
          getDatabase(),
        ).getPreparedExport(exportId);
        if (!record) throw missing();
        const detail = BrandExportDetailResponseSchema.parse({
          id: record.id,
          jobId: record.jobId,
          projectId: record.projectId,
          revisionId: record.revisionId,
          brandPlanId: record.brandPlanId,
          createdAt: record.createdAt,
          artifacts: record.metadata,
        });
        if (!file) return json(detail);
        if (record.relativePath !== "brand-exports/" + exportId + "/video.mp4")
          throw new MediaIntegrityError();
        return await brandExportResponse(
          request,
          getDataDir(),
          exportId,
          file.data,
          detail.artifacts.files[file.data],
        );
      }
      const list = resource === "projects" && segments.length === 1;
      const detail = resource === "projects" && segments.length === 2;
      const renderHistory =
        resource === "projects" &&
        segments.length === 3 &&
        action === "render-history";
      const revision = resource === "revisions" && segments.length === 2;
      const revisionActionRoute =
        resource === "revisions" &&
        segments.length === 3 &&
        (action === "approve" ||
          action === "fork" ||
          action === "manifest" ||
          action === "captions" ||
          action === "caption-recovery" ||
          action === "illustration" ||
          action === "media-regeneration" ||
          action === "jobs" ||
          action === "scene-proposals" ||
          action === "voice-preview");
      const jobRoute = resource === "jobs" && segments.length === 2;
      const jobActionRoute =
        resource === "jobs" &&
        segments.length === 3 &&
        (action === "cancel" ||
          action === "events" ||
          action === "proposal" ||
          action === "proposal-decision" ||
          action === "voice-preview");
      const illustrationRoute =
        resource === "assets" &&
        segments.length === 4 &&
        action === "illustration";
      const assetRoute =
        resource === "assets" &&
        (segments.length === 2 ||
          (segments.length === 3 && action === "content") ||
          illustrationRoute);
      const exportRoute =
        resource === "exports" &&
        (segments.length === 2 ||
          (segments.length === 4 && action === "files"));
      if (
        !assetRoute &&
        !exportRoute &&
        !list &&
        !detail &&
        !renderHistory &&
        !revision &&
        !revisionActionRoute &&
        !jobRoute &&
        !jobActionRoute
      )
        throw missing();
      const allowed =
        list ||
        (revisionActionRoute &&
          (action === "scene-proposals" ||
            action === "voice-preview" ||
            action === "media-regeneration"))
          ? ["GET", "POST"]
          : revision
            ? ["GET", "PATCH"]
            : (revisionActionRoute && action !== "manifest") ||
                (jobActionRoute &&
                  (action === "cancel" || action === "proposal-decision"))
              ? ["POST"]
              : ["GET"];
      if (!allowed.includes(request.method)) throw method();
      if (list && request.method === "POST") {
        noQuery(request);
        const parsed = CreateProjectRequestSchema.safeParse(
          await readJson(request),
        );
        if (!parsed.success) throw invalid();
        const input = parsed.data;
        if (input.theme.brandPresentation || isMixedAuthoredVisualPolicy(input.brief.documentaryVisualPolicy)) throw invalid();
        const service = new WorkflowService(getDatabase());
        return json(
          CreateProjectResponseSchema.parse(
            await service.create(
              input.title,
              input.brief,
              input.theme,
              input.automaticPrivateExport,
            ),
          ),
          201,
        );
      }
      if (list) {
        const { limit, after } = page(request);
        return json(
          ProjectListResponseSchema.parse(
            await repositories(getDatabase()).projects.list(limit, after),
          ),
        );
      }
      const resourceId = id(rawId);
      if (renderHistory) {
        const { limit, after } = page(request);
        const db = getDatabase();
        if (!(await repositories(db).projects.get(resourceId))) throw missing();
        const history = await new WorkflowService(db).listRenderHistory(
          resourceId,
          limit,
          after,
        );
        return json(
          RenderHistoryResponseSchema.parse({
            nextCursor: history.nextCursor,
            entries: history.entries.map((row) => {
              if (
                row.job.input.kind !== "render" ||
                row.job.input.projectId !== resourceId
              )
                throw Error("Render history identity mismatch.");
              const metadata = row.metadata
                ? ExportArtifactMetadataSchema.parse(row.metadata)
                : null;
              if (metadata && metadata.manifestSha256 !== row.manifest_sha256)
                throw new MediaIntegrityError();
              return {
                job: jobDetail(row.job),
                revisionNumber: row.revision_number,
                manifestId: row.job.input.manifestId,
                exportId: row.export_id,
                output: metadata
                  ? {
                      width: metadata.video.width,
                      height: metadata.video.height,
                      durationSec: metadata.video.durationSec,
                      sizeBytes: metadata.files["video.mp4"].sizeBytes,
                    }
                  : null,
              };
            }),
          }),
        );
      }
      if (detail) {
        const { limit, after } = page(request);
        const repo = repositories(getDatabase());
        const project = await repo.projects.get(resourceId);
        if (!project) throw missing();
        return json(
          ProjectDetailResponseSchema.parse({
            project,
            ...(await repo.revisions.listForProject(resourceId, limit, after)),
          }),
        );
      }
      noQuery(request);
      if (
        illustrationRoute &&
        (typeof filename !== "string" || !/^[a-f0-9]{64}$/.test(filename))
      )
        throw invalid();
      if (revisionActionRoute && action === "illustration") {
        // Explicit server-side opt-in; never accept enablement in request data.
        if (process.env.FRAMEPILOT_ENABLE_ILLUSTRATION_EDIT !== "1")
          throw missing();
        const parsed = IllustrationEditRequestSchema.safeParse(
          await readJson(request),
        );
        if (!parsed.success) throw invalid();
        const db = getDatabase();
        await requireActiveProject(db, "revisions", resourceId);
        const service = new WorkflowService(db);
        try {
          const result = await revisionAction(() =>
            service.editIllustration(resourceId, parsed.data, async (asset) => {
              const store = await LocalAssetStore.create(getDataDir());
              const { ffmpegPath } = loadRuntimeConfig();
              try {
                await verifyStoredIllustration(
                  store,
                  asset,
                  ffmpegPath,
                  request.signal,
                );
                request.signal.throwIfAborted();
              } catch {
                throw new MediaIntegrityError();
              }
            }),
          );
          return json(FrozenManifestResponseSchema.parse(result), 201);
        } catch (error) {
          if (
            error instanceof WorkflowError &&
            error.message === "Required workflow record is missing."
          )
            throw missing();
          throw error;
        }
      }
      const db = getDatabase();
      if (revision || revisionActionRoute)
        await requireActiveProject(db, "revisions", resourceId);
      if (jobRoute || jobActionRoute)
        await requireActiveProject(db, "jobs", resourceId);
      const service = new WorkflowService(db);
      if (assetRoute) {
        const asset = await repositories(db).assets.get(resourceId);
        if (!asset || asset.id !== resourceId) throw missing();
        if (action !== "content" && !illustrationRoute)
          return json(AssetDetailResponseSchema.parse(asset));
        const store = await LocalAssetStore.create(getDataDir());
        if (illustrationRoute)
          return await illustrationResponse(request, store, asset, filename!);
        const stored = await store.read(resourceId);
        if (!isDeepStrictEqual(asset, stored.asset))
          throw new MediaIntegrityError();
        return assetResponse(
          request,
          stored.bytes,
          asset.mimeType,
          asset.sha256,
        );
      }
      if (exportRoute) {
        const file =
          action === "files"
            ? ExportFileNameSchema.safeParse(filename)
            : undefined;
        if (file && !file.success) throw missing();
        const record = await repositories(db).exports.get(resourceId);
        if (!record) throw missing();
        const metadata = await service.renderAttempts.metadata(resourceId);
        const artifacts = metadata
          ? ExportArtifactMetadataSchema.parse(metadata)
          : null;
        if (artifacts && artifacts.manifestSha256 !== record.manifestSha256)
          throw new MediaIntegrityError();
        if (!file)
          return json(
            ExportDetailResponseSchema.parse({
              id: record.id,
              jobId: record.jobId,
              manifest: record.manifest,
              manifestSha256: record.manifestSha256,
              createdAt: record.createdAt,
              artifacts,
            }),
          );
        if (!artifacts)
          throw new HttpError(
            409,
            "CONFLICT",
            "Verified export metadata is unavailable.",
          );
        if (record.relativePath !== "exports/" + resourceId + "/video.mp4")
          throw new MediaIntegrityError();
        return await exportResponse(
          request,
          getDataDir(),
          resourceId,
          file.data,
          artifacts.files[file.data],
        );
      }
      if (jobRoute || jobActionRoute) {
        const job =
          (await service.getWorkflowJob(resourceId)) ??
          (await new BrandRenderQueue(db).getPreparedJob(resourceId));
        if (!job) throw missing();
        if (action === "voice-preview") {
          if (job.input.kind !== "voice-preview") throw missing();
          return json(
            VoicePreviewResponseSchema.parse({
              job: jobDetail(job),
              narrationSettings: job.input.narrationSettings,
              assetId:
                job.status === "completed"
                  ? await service.voicePreviewAsset(job.id)
                  : null,
            }),
          );
        }
        if (action === "proposal" || action === "proposal-decision") {
          if (job.input.kind !== "regenerate-scene") throw missing();
          const proposal = await service.getSceneProposal(resourceId);
          if (!proposal) throw missing();
          if (action === "proposal")
            return json(SceneProposalRecordSchema.parse(proposal));
          const parsed = SceneProposalDecisionRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            SceneProposalRecordSchema.parse(
              await revisionAction(() =>
                service.decideSceneProposal(resourceId, parsed.data.decision),
              ),
            ),
          );
        }
        if (action === "cancel") {
          if (
            !CancelJobRequestSchema.safeParse(await readJson(request)).success
          )
            throw invalid();
          const cancelled = await revisionAction(() =>
            service.queue.requestCancel(resourceId),
          );
          return json(
            jobDetail(cancelled),
            cancelled.status === "running" ? 202 : 200,
          );
        }
        if (action === "events") {
          const events = await service.queue.events(resourceId);
          return json(
            JobEventsResponseSchema.parse({
              jobId: resourceId,
              events: events.map((event) => ({
                ...event,
                createdAt: event.createdAt.toISOString(),
              })),
            }),
          );
        }
        return json(jobDetail(job));
      }
      const repo = repositories(db);
      if (!(await repo.revisions.get(resourceId))) throw missing();
      // Return only lifecycle and safe workflow fields; omit raw generation results.
      try {
        const state = await service.get(resourceId);
        if (revision && request.method === "PATCH") {
          const parsed = EditStoryboardRequestSchema.safeParse(
            await readJson(request, maxStoryboardBytes),
          );
          if (!parsed.success) throw invalid();
          const { expectedVersion, storyboard } = parsed.data;
          if (
            state.revision.status !== "draft" ||
            state.editVersion !== expectedVersion ||
            (state.generation?.status !== "completed" &&
              !state.sourceRevisionId &&
              !state.authoredStoryboard)
          )
            throw conflict();
          if (
            !ProjectRevisionSchema.safeParse({ ...state.revision, storyboard })
              .success
          )
            throw invalid();
          return json(
            RevisionStateResponseSchema.parse(
              await revisionAction(() =>
                service.lifecycle.editDraft(
                  state.projectId,
                  resourceId,
                  expectedVersion,
                  state.revision.brief,
                  storyboard,
                ),
              ),
            ),
          );
        }
        if (action === "approve") {
          const parsed = ApproveRevisionRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          if (
            state.revision.status !== "draft" ||
            state.editVersion !== parsed.data.expectedVersion
          )
            throw conflict();
          return json(
            RevisionStateResponseSchema.parse(
              await revisionAction(() =>
                service.approve(resourceId, parsed.data.expectedVersion),
              ),
            ),
          );
        }
        if (action === "fork") {
          const parsed = ForkRevisionRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          if (state.revision.status !== "approved") throw conflict();
          if (
            parsed.data.theme &&
            parsed.data.theme.id !== state.revision.brief.themeId
          )
            throw invalid();
          if (parsed.data.reformulation) {
            const scene = state.revision.storyboard?.scenes.find(
              (item) => item.id === parsed.data.reformulation?.sceneId,
            );
            if (
              !scene ||
              !confirmedNarrationReformulation(
                scene,
                parsed.data.reformulation,
              ) ||
              state.authoredPacingProfileId !==
                QWEN_AUTHORED_PACING_PROFILE_ID ||
              state.media?.status !== "failed" ||
              state.manifestId ||
              state.preparedScenes !== state.revision.storyboard?.scenes.length
            )
              throw conflict();
            const row = await service.mediaRecord(resourceId, scene.id);
            if (!row?.captions) throw conflict();
            const store = await LocalAssetStore.openExisting(getDataDir());
            const source = await loadCaptionSource(
              scene,
              row.speech,
              state.revision.brief.language,
              store,
            );
            const record = validateCaptionRecord(row.captions, source);
            if (
              !(await service.matchesRegisteredAsset(source.asset)) ||
              (await readCaptionRecovery(
                getDataDir(),
                resourceId,
                record,
                source,
              ))
            )
              throw conflict();
            const review = reviewMeasuredCaption(
              { scene, sceneIndex: 1, source, record },
              process.env.FRAMEPILOT_MECHANISM_FIRST_REVIEW === "1" ||
                isMixedAuthoredVisualPolicy(
                  state.revision.brief.documentaryVisualPolicy,
                ),
            );
            if (
              review.status !== "held" ||
              review.issue.phase !== "caption-reconciliation"
            )
              throw conflict();
          }
          return json(
            ForkRevisionResponseSchema.parse(
              await revisionAction(() =>
                service.fork(
                  resourceId,
                  parsed.data.theme,
                  parsed.data.reformulation,
                ),
              ),
            ),
            201,
          );
        }
        if (action === "scene-proposals") {
          if (request.method === "GET")
            return json(
              SceneProposalListResponseSchema.parse(
                await service.listSceneProposals(resourceId),
              ),
            );
          const parsed = SceneProposalRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            SubmitJobResponseSchema.parse(
              await revisionAction(() =>
                service.submitSceneProposal(resourceId, parsed.data),
              ),
            ),
            202,
          );
        }
        if (action === "voice-preview") {
          if (request.method === "GET") {
            const job = await service.latestVoicePreview(resourceId);
            if (!job) return json(null);
            if (job.input.kind !== "voice-preview")
              throw Error("Preview identity mismatch.");
            return json(
              VoicePreviewResponseSchema.parse({
                job: jobDetail(job),
                narrationSettings: job.input.narrationSettings,
                assetId:
                  job.status === "completed"
                    ? await service.voicePreviewAsset(job.id)
                    : null,
              }),
            );
          }
          const parsed = NarrationSettingsSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            SubmitJobResponseSchema.parse(
              await revisionAction(() =>
                service.submitVoicePreview(resourceId, parsed.data),
              ),
            ),
            202,
          );
        }
        if (action === "jobs") {
          const parsed = SubmitJobRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            SubmitJobResponseSchema.parse(
              await revisionAction(() =>
                service.submit(
                  resourceId,
                  parsed.data.kind,
                  3,
                  parsed.data.kind === "prepare-media"
                    ? parsed.data.narrationSettings
                    : undefined,
                  parsed.data.kind === "render"
                    ? parsed.data.expectedManifestId
                    : undefined,
                  parsed.data.kind === "generate-storyboard"
                    ? parsed.data.generationSelection
                    : undefined,
                  parsed.data.kind === "generate-storyboard"
                    ? parsed.data.pacingProfileId
                    : undefined,
                ),
              ),
            ),
            202,
          );
        }
        if (action === "media-regeneration") {
          if (request.method === "GET") {
            const job = await service.latestMediaRegeneration(resourceId);
            if (!job) return json(null);
            if (job.input.kind !== "regenerate-media")
              throw Error("Regeneration identity mismatch.");
            const { expectedManifestId, sceneId, mode } = job.input;
            return json(
              MediaRegenerationResponseSchema.parse({
                job: jobDetail(job),
                request: { expectedManifestId, sceneId, mode },
              }),
            );
          }
          const parsed = RegenerateMediaRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          return json(
            SubmitJobResponseSchema.parse(
              await revisionAction(() =>
                service.submitMediaRegeneration(resourceId, parsed.data),
              ),
            ),
            202,
          );
        }
        if (action === "caption-recovery") {
          const parsed = CaptionRecoveryRequestSchema.safeParse(
            await readJson(request),
          );
          if (!parsed.success) throw invalid();
          if (
            state.revision.status !== "approved" ||
            state.media?.status !== "failed" ||
            state.manifestId ||
            !state.revision.storyboard ||
            state.preparedScenes !== state.revision.storyboard.scenes.length
          )
            throw conflict();
          const sceneIndex = state.revision.storyboard.scenes.findIndex(
            (scene) => scene.id === parsed.data.sceneId,
          );
          const scene = state.revision.storyboard.scenes[sceneIndex];
          const review =
            process.env.FRAMEPILOT_MECHANISM_FIRST_REVIEW === "1" ||
            isMixedAuthoredVisualPolicy(
              state.revision.brief.documentaryVisualPolicy,
            );
          if (!scene || !shouldReconcileSceneCaptions(scene, review))
            throw conflict();
          const row = await service.mediaRecord(resourceId, scene.id);
          if (!row?.captions) throw conflict();
          try {
            const store = await LocalAssetStore.openExisting(getDataDir());
            const source = await loadCaptionSource(
              scene,
              row.speech,
              state.revision.brief.language,
              store,
            );
            if (!(await service.matchesRegisteredAsset(source.asset)))
              throw conflict();
            const record = validateCaptionRecord(row.captions, source);
            const input = { scene, sceneIndex: sceneIndex + 1, source, record };
            if (reviewMeasuredCaption(input, review).status !== "held")
              throw conflict();
            const receipt = makeCaptionRecovery(
              resourceId,
              record,
              source,
              parsed.data,
            );
            if (
              reviewMeasuredCaption(
                {
                  ...input,
                  recovery: { revisionId: resourceId, receipt },
                },
                review,
              ).status !== "ready"
            )
              throw invalid();
            // The immutable receipt cannot affect any completed manifest, even
            // if another tab concurrently submits a new preparation job.
            const current = await service.get(resourceId);
            if (
              current.media?.id !== state.media.id ||
              current.media?.status !== "failed" ||
              current.manifestId
            )
              throw conflict();
            await saveCaptionRecovery(
              getDataDir(),
              resourceId,
              record,
              source,
              receipt,
            );
            return json(
              CaptionRecoveryResponseSchema.parse({ saved: true }),
              201,
            );
          } catch (error) {
            if (error instanceof CaptionError) {
              if (error.code === "STALE") throw conflict();
              throw invalid();
            }
            throw error;
          }
        }
        if (action === "captions") {
          const parsed = CaptionEditRequestSchema.safeParse(
            await readJson(request, maxStoryboardBytes),
          );
          if (!parsed.success) throw invalid();
          try {
            return json(
              FrozenManifestResponseSchema.parse(
                await revisionAction(() =>
                  service.editCaptions(resourceId, parsed.data),
                ),
              ),
              201,
            );
          } catch (error) {
            if (
              error instanceof WorkflowError &&
              error.message === "Invalid caption cues."
            )
              throw invalid();
            throw error;
          }
        }
        if (action === "manifest") {
          if (!state.manifestId) throw missing();
          const frozen = await service.lifecycle.getFrozen(state.manifestId);
          if (
            !frozen ||
            frozen.manifest.revisionId !== resourceId ||
            frozen.manifest.projectId !== state.projectId
          )
            throw new Error("Frozen manifest reference inconsistent.");
          return json(FrozenManifestResponseSchema.parse(frozen));
        }
        // A failed job's review is derived from its persisted raw records.
        // No provider call, narration rewrite, or checkpoint mutation.
        const captionIssues: NonNullable<
          import("@framepilot/schemas").RevisionDetailResponse["captionIssues"]
        > = [];
        const captionRecoveredScenes: string[] = [];
        if (
          state.media?.status === "failed" &&
          !state.manifestId &&
          state.revision.storyboard &&
          state.preparedScenes > 0
        ) {
          const review =
            process.env.FRAMEPILOT_MECHANISM_FIRST_REVIEW === "1" ||
            isMixedAuthoredVisualPolicy(
              state.revision.brief.documentaryVisualPolicy,
            );
          const store = await LocalAssetStore.openExisting(getDataDir()).catch(
            () => undefined,
          );
          for (const [i, scene] of state.revision.storyboard.scenes.entries()) {
            if (!shouldReconcileSceneCaptions(scene, review)) continue;
            const row = await service.mediaRecord(resourceId, scene.id);
            if (!row?.captions) continue;
            try {
              if (!store) throw new Error("Stored media unavailable.");
              const source = await loadCaptionSource(
                scene,
                row.speech,
                state.revision.brief.language,
                store,
              );
              const record = validateCaptionRecord(row.captions, source);
              const receipt = await readCaptionRecovery(
                getDataDir(),
                resourceId,
                record,
                source,
              );
              const result = reviewMeasuredCaption(
                {
                  scene,
                  sceneIndex: i + 1,
                  source,
                  record,
                  ...(receipt
                    ? { recovery: { revisionId: resourceId, receipt } }
                    : {}),
                },
                review,
              );
              if (result.status === "held") {
                let recovery;
                if (
                  !receipt &&
                  state.preparedScenes ===
                    state.revision.storyboard.scenes.length &&
                  (await service.matchesRegisteredAsset(source.asset))
                ) {
                  try {
                    recovery = captionRecoveryEvidence(record, source);
                  } catch (error) {
                    if (
                      !(error instanceof CaptionError) ||
                      error.code !== "INVALID_INPUT"
                    )
                      throw error;
                  }
                }
                captionIssues.push({
                  ...result.issue,
                  audioAssetId: source.asset.id,
                  ...(recovery ? { recovery } : {}),
                });
              } else if (receipt) captionRecoveredScenes.push(scene.id);
            } catch {
              captionIssues.push({
                sceneId: scene.id,
                sceneIndex: i + 1,
                phase: "caption-checkpoint",
                reason: "Stored media could not be verified.",
                script: scene.narration,
                rawTranscript: "",
              });
            }
          }
        }
        return json(
          RevisionDetailResponseSchema.parse({
            revision: state.revision,
            editVersion: state.editVersion,
            provenance: state.provenance,
            theme: state.theme,
            sourceRevisionId: state.sourceRevisionId,
            authoredStoryboard: state.authoredStoryboard,
            authoredPacingProfileId: state.authoredPacingProfileId,
            generation: state.generation,
            generationSelection: state.generationSelection,
            technicalHostedRecoveryRequired:
              state.technicalHostedRecoveryRequired,
            automaticPrivateExport: state.automaticPrivateExport,
            pacingProfileId: state.pacingProfileId,
            media: state.media,
            narrationSettings: state.narrationSettings,
            render: state.render,
            manifestId: state.manifestId,
            exportId: state.exportId,
            preparedScenes: state.preparedScenes,
            ...(captionIssues.length ? { captionIssues } : {}),
            ...(captionRecoveredScenes.length
              ? { captionRecoveredScenes }
              : {}),
          }),
        );
      } catch (error) {
        if (
          error instanceof WorkflowError &&
          error.message === "Required workflow record is missing."
        )
          throw missing();
        throw error;
      }
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "23514" &&
        [
          "Native project theme cannot drift",
          "Native project theme is immutable",
          "Native theme does not match creator channel selection",
        ].includes(error.message)
      )
        return json(
          ApiErrorSchema.parse({
            error: {
              code: "CONFLICT",
              message: "Native theme selection is immutable.",
            },
          }),
          409,
        );
      if (error instanceof ProjectLibraryConflict ||
          (error instanceof Error && "code" in error && error.code === "23514" &&
            ["Cancel or finish active video jobs before deleting", "Restore deleted video before starting work"].includes(error.message)))
        return json(ApiErrorSchema.parse({error:{code:"CONFLICT",message:error.message}}),409);
      if (error instanceof CreatorChannelConflict)
        return json(
          ApiErrorSchema.parse({
            error: {
              code: "CONFLICT",
              message: "Creator channel edit version conflict.",
            },
          }),
          409,
        );
      if (error instanceof BrandPresetConflict)
        return json(
          ApiErrorSchema.parse({
            error: {
              code: "CONFLICT",
              message: "Brand preset version conflict.",
            },
          }),
          409,
        );
      if (error instanceof MediaIntegrityError || error instanceof AssetError)
        return json(
          ApiErrorSchema.parse({
            error: {
              code: "CONFLICT",
              message: "Media bytes are missing, unsafe or inconsistent.",
            },
          }),
          409,
        );
      if (error instanceof HttpError)
        return json(
          ApiErrorSchema.parse({
            error: { code: error.code, message: error.message },
          }),
          error.status,
        );
      console.error("Local API operation failed.");
      return json(
        ApiErrorSchema.parse({
          error: {
            code: "INTERNAL_ERROR",
            message: "Local API operation failed.",
          },
        }),
        500,
      );
    }
  };
}
