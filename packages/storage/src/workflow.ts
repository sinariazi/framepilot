import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "pg";
import {
  CreativeBriefSchema,
  ThemeSchema,
  StoryboardSchema,
  ProjectRevisionSchema,
  VideoManifestSchema,
  AssetSchema,
  IdSchema,
  JobInputSchema,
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
  leaseFor,
  boundedInt,
  type QueueJob,
  type QueueCompletion,
  type JobKind,
} from "./queue.ts";

import { artifactHash, checkedCacheKey, type CacheKind } from "./cache.ts";
import { RenderAttemptRegistry } from "./render-attempts.ts";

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
const columns = {
  "generate-storyboard": "generation_job_id",
  "prepare-media": "media_job_id",
  render: "render_job_id",
} as const;
export function canRetry(status: string | null) {
  return status === null || status === "failed" || status === "cancelled";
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
  async create(title: string, briefInput: CreativeBrief, themeInput: Theme) {
    const brief = CreativeBriefSchema.parse(briefInput),
      theme = ThemeSchema.parse(themeInput);
    if (
      brief.themeId !== theme.id ||
      !["en", "en-us"].includes(brief.language.toLowerCase()) ||
      brief.targetDurationSec > 120 ||
      !brief.topic.trim() ||
      !brief.audience.trim()
    )
      throw new WorkflowError(
        "Workflow requires matching theme, English and a valid brief up to 120 seconds.",
      );
    return transaction(this.pool, async (client) => {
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
    });
  }
  async fork(approvedRevisionId: string, themeInput?: Theme) {
    return transaction(this.pool, async (client) => {
      const source = await locked(client, approvedRevisionId);
      const theme = ThemeSchema.parse(themeInput ?? source.theme);
      const draft = await forkDraftInTransaction(
        client,
        source.project_id,
        source.revision_id,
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
      return {
        projectId: source.project_id,
        revisionId: draft.revision.id,
        sourceRevisionId: source.revision_id,
        editVersion: draft.editVersion,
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
    const count = await this.pool.query<{ count: string }>(
      "SELECT count(*) FROM workflow_scene_media WHERE revision_id=$1 AND captions IS NOT NULL",
      [revisionId],
    );
    return {
      projectId: run.project_id,
      revisionId,
      theme: ThemeSchema.parse(run.theme),
      ...state,
      sourceRevisionId: run.source_revision_id,
      generation: safe[0],
      media: safe[1],
      render: safe[2],
      generationResult: run.generation_result,
      manifestId: run.manifest_id,
      exportId: run.export_id,
      preparedScenes: Number(count.rows[0]?.count ?? 0),
    };
  }
  // The application API only exposes jobs belonging to a persisted workflow.
  async getWorkflowJob(id: string) {
    const checked = IdSchema.parse(id);
    const linked = await this.pool.query(
      "SELECT 1 FROM workflow_jobs WHERE job_id=$1",
      [checked],
    );
    return linked.rowCount ? this.queue.get(checked) : undefined;
  }
  async submit(revisionId: string, kind: JobKind, maxAttempts = 3) {
    if (!Object.hasOwn(columns, kind))
      throw new WorkflowError("Unknown workflow stage.");
    boundedInt(maxAttempts, 1, 5, "max attempts");
    return transaction(this.pool, async (client) => {
      const run = await locked(client, revisionId),
        repo = repositories(client);
      const v = await client.query<{ edit_version: number }>(
        "SELECT edit_version FROM revisions WHERE id=$1 FOR UPDATE",
        [revisionId],
      );
      const revision = required(await repo.revisions.get(revisionId));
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
        if (revision.status !== "draft" || revision.storyboard)
          throw new WorkflowError("Generation requires an empty draft.");
        await client.query(
          "UPDATE workflow_runs SET generation_version=$2 WHERE revision_id=$1",
          [revisionId, required(v.rows[0]).edit_version],
        );
        input = { ...base, kind, brief: revision.brief };
      } else {
        const generated = run.generation_job_id
          ? await repo.jobs.get(run.generation_job_id)
          : undefined;
        if (
          revision.status !== "approved" ||
          !revision.storyboard ||
          (generated?.status !== "completed" && !run.source_revision_id)
        )
          throw new WorkflowError(
            "Stage requires generated and approved storyboard.",
          );
        if (kind === "prepare-media") input = { ...base, kind };
        else {
          const media = run.media_job_id
            ? await repo.jobs.get(run.media_job_id)
            : undefined;
          if (media?.status !== "completed" || !run.manifest_id)
            throw new WorkflowError(
              "Render requires completed media and frozen manifest.",
            );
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
  async approve(revisionId: string, expectedVersion: number) {
    const run = await this.get(revisionId);
    if (run.editVersion !== expectedVersion)
      throw new WorkflowError("Draft version conflict.");
    if (
      (run.generation?.status !== "completed" && !run.sourceRevisionId) ||
      !run.revision.storyboard ||
      run.revision.storyboard.scenes.some((scene) => !scene.narration.trim())
    )
      throw new WorkflowError(
        "Review a completed narrated storyboard before approval.",
      );
    return this.lifecycle.approve(run.projectId, revisionId, expectedVersion);
  }
  async context(job: QueueJob) {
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
  generationCompletion(
    job: QueueJob,
    storyboardInput: Storyboard,
    provenance: { model?: string; promptVersion?: string },
    result: unknown,
  ): QueueCompletion {
    const board = StoryboardSchema.parse(storyboardInput),
      source = validateProvenance(provenance);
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
      const r = await client.query(
        "UPDATE revisions SET storyboard=$4,model=$5,prompt_version=$6 WHERE id=$1 AND project_id=$2 AND edit_version=$3 AND status='draft' AND storyboard IS NULL RETURNING id",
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
      if (job.input.kind !== "prepare-media" || run.media_job_id !== job.id)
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
      matchApprovedManifest(
        manifest,
        required(await repo.revisions.get(run.revision_id)),
      );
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
