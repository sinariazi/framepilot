import {
  ApiErrorSchema,
  ExportDetailResponseSchema,
  RenderHistoryResponseSchema,
  ExportFileNameSchema,
  type ExportFileName,
  SubmitJobRequestSchema,
  type ActiveGenerationSelection,
  type PacingProfileId,
  type NarrationSettings,
  FrozenManifestResponseSchema,
  IllustrationEditRequestSchema,
  IllustrationEditCapabilitySchema,
  IllustrationAssetListResponseSchema,
  AssetDetailResponseSchema,
  type IllustrationEditRequest,
  ApproveRevisionRequestSchema,
  ForkRevisionRequestSchema,
  ForkRevisionResponseSchema,
  SceneProposalRequestSchema,
  SceneProposalRecordSchema,
  SceneProposalListResponseSchema,
  SceneProposalDecisionRequestSchema,
  type SceneProposalRequest,
  type SceneProposalDecision,
  EditStoryboardRequestSchema,
  RevisionStateResponseSchema,
  type EditStoryboardRequest,
  SubmitJobResponseSchema,
  JobDetailResponseSchema,
  CreateProjectRequestSchema,
  CreateProjectResponseSchema,
  IdSchema,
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
  RevisionDetailResponseSchema,
  CaptionRecoveryRequestSchema,
  CaptionRecoveryResponseSchema,
  type CaptionRecoveryRequest,
  type CreateProjectRequest,
  type Project,
} from "@framepilot/schemas";

export class StudioApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
type Parser<T> = { parse(value: unknown): T };
export async function apiRequest<T>(
  route: string,
  schema: Parser<T>,
  options: RequestInit = {},
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)])
    : AbortSignal.timeout(20000);
  const response = await fetcher("/api/v1/" + route, {
    ...options,
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    signal,
  });
  const data: unknown = await response.json();
  if (!response.ok) {
    const error = ApiErrorSchema.safeParse(data);
    throw new StudioApiError(
      response.status,
      error.success ? error.data.error.message : "Local API request failed.",
    );
  }
  return schema.parse(data);
}
export const listProjects = (after?: string, signal?: AbortSignal) =>
  apiRequest(
    "projects?limit=50" +
      (after ? "&after=" + encodeURIComponent(IdSchema.parse(after)) : ""),
    ProjectListResponseSchema,
    { signal },
  );
export const listTrash = (after?: string, signal?: AbortSignal) =>
  apiRequest("project-trash?limit=50" + (after ? "&after=" + encodeURIComponent(IdSchema.parse(after)) : ""), ProjectListResponseSchema, { signal });
export const renameVideo = (id: string, title: string, expectedTitle: string) =>
  apiRequest("projects/" + encodeURIComponent(IdSchema.parse(id)), ProjectSchema, {
    method: "PATCH", headers: {"Content-Type":"application/json"},
    body: JSON.stringify(RenameVideoRequestSchema.parse({title,expectedTitle})),
  });
export const deleteVideo = (id: string, expectedTitle: string) =>
  apiRequest("projects/" + encodeURIComponent(IdSchema.parse(id)) + "/trash", VideoTrashResponseSchema, {
    method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify(DeleteVideoRequestSchema.parse({expectedTitle})),
  });
export const restoreVideo = (id: string) =>
  apiRequest("project-trash/" + encodeURIComponent(IdSchema.parse(id)), VideoTrashResponseSchema, {method:"POST"});
export const previewVideoPurge = (id: string) =>
  apiRequest("project-trash/" + encodeURIComponent(IdSchema.parse(id)) + "/purge", ProjectPurgePlanSchema);
export const permanentlyDeleteVideo = (id: string, digest: string) =>
  apiRequest("project-trash/" + encodeURIComponent(IdSchema.parse(id)) + "/purge", ProjectPurgeResultSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ProjectPurgeRequestSchema.parse({ digest, confirmation: "DELETE PERMANENTLY" })),
  });
export const previewEmptyTrash = () =>
  apiRequest("project-trash/actions/purge-all", ProjectPurgeBatchPlanSchema);
export const emptyTrash = (digest: string) =>
  apiRequest("project-trash/actions/purge-all", ProjectPurgeBatchResultSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ProjectPurgeRequestSchema.parse({ digest, confirmation: "DELETE PERMANENTLY" })),
  });
export const listPendingVideoCleanup = (signal?: AbortSignal) =>
  apiRequest("project-purge-receipts", ProjectPurgePendingSchema, { signal });
export const retryVideoCleanup = (id: string) =>
  apiRequest("project-purge-receipts/" + encodeURIComponent(IdSchema.parse(id)), ProjectPurgeResultSchema, { method: "POST" });
export const getProject = (id: string, after?: string, signal?: AbortSignal) =>
  apiRequest(
    "projects/" +
      encodeURIComponent(IdSchema.parse(id)) +
      "?limit=50" +
      (after ? "&after=" + encodeURIComponent(IdSchema.parse(after)) : ""),
    ProjectDetailResponseSchema,
    { signal },
  );
export const getRevision = (id: string, signal?: AbortSignal) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(id)),
    RevisionDetailResponseSchema,
    { signal },
  );
export const saveCaptionRecovery = (
  id: string,
  input: CaptionRecoveryRequest,
) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(id)) + "/caption-recovery",
    CaptionRecoveryResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(CaptionRecoveryRequestSchema.parse(input)),
    },
  );
export const createProject = (input: CreateProjectRequest) =>
  apiRequest("projects", CreateProjectResponseSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(CreateProjectRequestSchema.parse(input)),
  });
export function mergeProjects(previous: Project[], incoming: Project[]) {
  return [
    ...new Map(
      [...previous, ...incoming].map((project) => [project.id, project]),
    ).values(),
  ].sort(
    (a, b) =>
      b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
  );
}
export function errorMessage(error: unknown) {
  return error instanceof StudioApiError
    ? error.message
    : "Unable to reach the local service or read its response. Check diagnostics and try again.";
}

export const submitGeneration = (
  revisionId: string,
  generationSelection?: ActiveGenerationSelection,
  pacingProfileId?: PacingProfileId,
) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)) + "/jobs",
    SubmitJobResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        SubmitJobRequestSchema.parse({
          kind: "generate-storyboard",
          generationSelection,
          pacingProfileId,
        }),
      ),
    },
  );
export const cancelGeneration = (jobId: string) =>
  apiRequest(
    "jobs/" + encodeURIComponent(IdSchema.parse(jobId)) + "/cancel",
    JobDetailResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    },
  );

export const saveStoryboard = (
  revisionId: string,
  input: EditStoryboardRequest,
) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)),
    RevisionStateResponseSchema,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(EditStoryboardRequestSchema.parse(input)),
    },
  );

export const listSceneProposals = (revisionId: string, signal?: AbortSignal) =>
  apiRequest(
    "revisions/" +
      encodeURIComponent(IdSchema.parse(revisionId)) +
      "/scene-proposals",
    SceneProposalListResponseSchema,
    { signal },
  );
export const submitSceneProposal = (
  revisionId: string,
  input: SceneProposalRequest,
) =>
  apiRequest(
    "revisions/" +
      encodeURIComponent(IdSchema.parse(revisionId)) +
      "/scene-proposals",
    SubmitJobResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SceneProposalRequestSchema.parse(input)),
    },
  );
export const decideSceneProposal = (
  jobId: string,
  decision: SceneProposalDecision,
) =>
  apiRequest(
    "jobs/" + encodeURIComponent(IdSchema.parse(jobId)) + "/proposal-decision",
    SceneProposalRecordSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        SceneProposalDecisionRequestSchema.parse({ decision }),
      ),
    },
  );

export const approveRevision = (revisionId: string, expectedVersion: number) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)) + "/approve",
    RevisionStateResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        ApproveRevisionRequestSchema.parse({ expectedVersion }),
      ),
    },
  );
export const forkRevision = (
  revisionId: string,
  reformulation?: import("@framepilot/schemas").NarrationReformulationRequest,
) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)) + "/fork",
    ForkRevisionResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ForkRevisionRequestSchema.parse({ reformulation })),
    },
  );

export const submitMediaPreparation = (
  revisionId: string,
  narrationSettings: NarrationSettings,
) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)) + "/jobs",
    SubmitJobResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        SubmitJobRequestSchema.parse({
          kind: "prepare-media",
          narrationSettings,
        }),
      ),
    },
  );
export const getFrozenManifest = (revisionId: string, signal?: AbortSignal) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)) + "/manifest",
    FrozenManifestResponseSchema,
    { signal },
  );
export const getIllustrationCapability = (signal?: AbortSignal) =>
  apiRequest(
    "capabilities/illustration-edit",
    IllustrationEditCapabilitySchema,
    {
      signal,
    },
  );
export const listIllustrations = (after?: string, signal?: AbortSignal) =>
  apiRequest(
    "illustrations?limit=50" +
      (after ? "&after=" + encodeURIComponent(IdSchema.parse(after)) : ""),
    IllustrationAssetListResponseSchema,
    { signal },
  );
export const getIllustrationAsset = (assetId: string, signal?: AbortSignal) =>
  apiRequest(
    "assets/" + encodeURIComponent(IdSchema.parse(assetId)),
    AssetDetailResponseSchema,
    { signal },
  );
export const editIllustration = (
  revisionId: string,
  input: IllustrationEditRequest,
) =>
  apiRequest(
    "revisions/" +
      encodeURIComponent(IdSchema.parse(revisionId)) +
      "/illustration",
    FrozenManifestResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(IllustrationEditRequestSchema.parse(input)),
    },
  );
export const assetContentUrl = (assetId: string) =>
  "/api/v1/assets/" + encodeURIComponent(IdSchema.parse(assetId)) + "/content";

export const submitRender = (revisionId: string, expectedManifestId: string) =>
  apiRequest(
    "revisions/" + encodeURIComponent(IdSchema.parse(revisionId)) + "/jobs",
    SubmitJobResponseSchema,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        SubmitJobRequestSchema.parse({ kind: "render", expectedManifestId }),
      ),
    },
  );
export const getExport = (id: string, signal?: AbortSignal) =>
  apiRequest(
    "exports/" + encodeURIComponent(IdSchema.parse(id)),
    ExportDetailResponseSchema,
    { signal },
  );
export const exportFileUrl = (id: string, name: ExportFileName) =>
  "/api/v1/exports/" +
  encodeURIComponent(IdSchema.parse(id)) +
  "/files/" +
  ExportFileNameSchema.parse(name);

export const getRenderHistory = (
  projectId: string,
  after?: string,
  signal?: AbortSignal,
) =>
  apiRequest(
    "projects/" +
      encodeURIComponent(IdSchema.parse(projectId)) +
      "/render-history?limit=20" +
      (after ? "&after=" + encodeURIComponent(IdSchema.parse(after)) : ""),
    RenderHistoryResponseSchema,
    { signal },
  );
