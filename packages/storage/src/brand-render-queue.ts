import type { Pool, PoolClient } from "pg";
import {
  BrandRenderPlanSchema,
  ExportArtifactMetadataSchema,
  IdSchema,
  JobInputSchema,
  type BrandRenderPlan,
  type JobInput,
} from "@framepilot/schemas";
import { transaction } from "./database.ts";
import { artifactHash } from "./cache.ts";
import { FrozenBrandPlanRepository } from "./frozen-brand-plans.ts";
import { DurableJobQueue, leaseFor, type QueueJob } from "./queue.ts";
import {
  renderAttemptId,
  type ExportArtifactMetadata,
} from "./render-attempts.ts";

type BrandInput = Extract<JobInput, { kind: "render-brand" }>;
type CaptionMode = BrandInput["captionMode"];
export type BrandExportMetadata = Omit<
  ExportArtifactMetadata,
  "manifestSha256"
> & {
  brandPlanSha256: string;
  captionMode: CaptionMode;
};

export function brandJobInput(
  plan: BrandRenderPlan,
  sha256: string,
  captionMode: CaptionMode,
): BrandInput {
  return JobInputSchema.parse({
    schemaVersion: 1,
    kind: "render-brand",
    projectId: plan.content.projectId,
    revisionId: plan.content.revisionId,
    brandPlanId: plan.content.id,
    brandPlanSha256: sha256,
    captionMode,
  }) as BrandInput;
}

function inputFor(job: QueueJob): BrandInput {
  if (job.input.kind !== "render-brand")
    throw new Error("Brand render job required.");
  return job.input;
}

export function checkedBrandMetadata(
  input: unknown,
  plan: BrandRenderPlan,
  job: BrandInput,
): BrandExportMetadata {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Invalid brand export metadata.");
  const { brandPlanSha256, captionMode, ...rest } = input as Record<
    string,
    unknown
  >;
  if (
    brandPlanSha256 !== job.brandPlanSha256 ||
    captionMode !== job.captionMode ||
    Object.hasOwn(rest, "manifestSha256")
  )
    throw new Error("Brand export metadata binding mismatch.");
  const { manifestSha256, ...metadata } = ExportArtifactMetadataSchema.parse({
    ...rest,
    manifestSha256: brandPlanSha256,
  });
  const video = metadata.video;
  const { width, height, fps } = plan.content.format;
  const seconds = plan.durationInFrames / fps;
  if (
    video.codec !== "h264" ||
    video.audioCodec !== "aac" ||
    video.width !== width ||
    video.height !== height ||
    video.fps !== fps ||
    video.frames !== plan.durationInFrames ||
    metadata.decodedPeakDbfs <= -60 ||
    Math.abs(video.durationSec - seconds) > 0.12 ||
    Math.abs(video.audioDurationSec - seconds) > 0.12 ||
    Math.abs(video.containerDurationSec - seconds) > 0.12
  )
    throw new Error("Brand export media metadata mismatch.");
  return {
    ...metadata,
    brandPlanSha256: manifestSha256,
    captionMode: job.captionMode,
  };
}

export class BrandRenderQueue {
  readonly plans: FrozenBrandPlanRepository;
  readonly queue: DurableJobQueue;
  constructor(private readonly pool: Pool) {
    this.plans = new FrozenBrandPlanRepository(pool);
    this.queue = new DurableJobQueue(pool);
  }

  async submit(planId: string, hash: string, captionMode: CaptionMode) {
    const snapshot = await this.plans.get(planId);
    if (!snapshot || snapshot.sha256 !== hash)
      throw new Error("Frozen brand plan mismatch.");
    return this.queue.enqueue(
      brandJobInput(snapshot.plan, snapshot.sha256, captionMode),
    );
  }

  // Only workflow-prepared plans are exposed through Studio. Direct
  // renderer qualification snapshots are deliberately not Studio jobs.
  async getPreparedJob(jobId: string) {
    const row = await this.pool.query<{ id: string }>(
      `SELECT j.id FROM jobs j JOIN brand_media_results b
         ON b.project_id=j.project_id AND b.revision_id=j.revision_id
         AND b.plan_id=j.input->>'brandPlanId'
         AND b.sha256=j.input->>'brandPlanSha256'
       JOIN workflow_runs w ON w.revision_id=b.revision_id AND w.media_job_id=b.job_id
       WHERE j.id=$1 AND j.kind='render-brand' AND j.queue_managed`,
      [IdSchema.parse(jobId)],
    );
    if (!row.rows[0]) return undefined;
    const job = await this.queue.get(row.rows[0].id);
    if (!job || job.input.kind !== "render-brand")
      throw Error("Prepared brand job identity mismatch.");
    return job;
  }

  async latestPreparedJob(revisionId: string, planId: string, sha256: string) {
    const row = await this.pool.query<{ id: string }>(
      `SELECT id FROM jobs
       WHERE revision_id=$1 AND kind='render-brand' AND queue_managed
         AND input->>'brandPlanId'=$2 AND input->>'brandPlanSha256'=$3
       ORDER BY CASE WHEN status IN ('queued','running') THEN 0 ELSE 1 END,
         created_at DESC,id DESC LIMIT 1`,
      [IdSchema.parse(revisionId), IdSchema.parse(planId), sha256],
    );
    if (!row.rows[0]) return undefined;
    const job = await this.getPreparedJob(row.rows[0].id);
    if (!job) throw Error("Prepared brand render reference missing.");
    return job;
  }

  async snapshot(job: QueueJob) {
    const input = inputFor(job);
    const snapshot = await this.plans.get(input.brandPlanId);
    if (
      !snapshot ||
      snapshot.sha256 !== input.brandPlanSha256 ||
      snapshot.plan.content.projectId !== input.projectId ||
      snapshot.plan.content.revisionId !== input.revisionId
    )
      throw new Error("Frozen brand job mismatch.");
    return snapshot;
  }

  async register(job: QueueJob, attemptId: string) {
    inputFor(job);
    await this.queue.withLease(leaseFor(job), async (client) => {
      await client.query(
        "INSERT INTO brand_render_attempts(id,job_id,lease_token,attempt) VALUES ($1,$2,$3,$4)",
        [renderAttemptId(attemptId), job.id, leaseFor(job).token, job.attempt],
      );
    });
  }

  // Invoked only inside DurableJobQueue.complete's transaction, after
  // verified files have been moved into their attempt-specific destination.
  async recordExport(
    client: PoolClient,
    job: QueueJob,
    completed: QueueJob,
    attemptId: string,
    metadata: unknown,
  ) {
    const input = inputFor(job);
    if (
      completed.id !== job.id ||
      completed.status !== "completed" ||
      completed.attempt !== job.attempt ||
      artifactHash(completed.input) !== artifactHash(input)
    )
      throw new Error("Brand publication job mismatch.");
    const row = await client.query<{ plan: BrandRenderPlan }>(
      "SELECT plan FROM frozen_brand_plans WHERE id=$1 AND sha256=$2 AND project_id=$3 AND revision_id=$4",
      [
        input.brandPlanId,
        input.brandPlanSha256,
        input.projectId,
        input.revisionId,
      ],
    );
    const plan = BrandRenderPlanSchema.parse(row.rows[0]?.plan);
    if (artifactHash(plan) !== input.brandPlanSha256)
      throw new Error("Frozen brand publication digest mismatch.");
    const checked = checkedBrandMetadata(metadata, plan, input);
    const id = renderAttemptId(attemptId);
    const owned = await client.query(
      "SELECT id FROM brand_render_attempts WHERE id=$1 AND job_id=$2 AND lease_token=$3 AND retired_at IS NULL AND cleaned_at IS NULL FOR UPDATE",
      [id, job.id, leaseFor(job).token],
    );
    if (owned.rowCount !== 1)
      throw new Error("Brand export attempt binding failed.");
    const result = await client.query(
      `INSERT INTO brand_exports
       (id,project_id,revision_id,job_id,brand_plan_id,brand_plan_sha256,caption_mode,relative_path,metadata)
       SELECT a.id,$4,$5,a.job_id,$6,$7,$8,$9,$10
       FROM brand_render_attempts a
       WHERE a.id=$1 AND a.job_id=$2 AND a.lease_token=$3
       AND a.retired_at IS NULL AND a.cleaned_at IS NULL`,
      [
        id,
        job.id,
        leaseFor(job).token,
        input.projectId,
        input.revisionId,
        input.brandPlanId,
        input.brandPlanSha256,
        input.captionMode,
        "brand-exports/" + id + "/video.mp4",
        JSON.stringify(checked),
      ],
    );
    if (result.rowCount !== 1)
      throw new Error("Brand export attempt binding failed.");
  }

  async getExport(jobId: string) {
    const result = await this.pool.query<{
      id: string;
      brand_plan_id: string;
      brand_plan_sha256: string;
      caption_mode: CaptionMode;
      relative_path: string;
      metadata: unknown;
    }>("SELECT * FROM brand_exports WHERE job_id=$1", [IdSchema.parse(jobId)]);
    const row = result.rows[0];
    if (!row) return undefined;
    const job = await this.queue.get(jobId);
    if (!job || job.status !== "completed")
      throw new Error("Missing completed brand job.");
    const snapshot = await this.snapshot(job);
    const input = inputFor(job);
    if (
      row.brand_plan_id !== input.brandPlanId ||
      row.brand_plan_sha256 !== input.brandPlanSha256 ||
      row.caption_mode !== input.captionMode ||
      row.relative_path !==
        "brand-exports/" + renderAttemptId(row.id) + "/video.mp4"
    )
      throw new Error("Brand export identity mismatch.");
    return {
      id: row.id,
      jobId: job.id,
      relativePath: row.relative_path,
      metadata: checkedBrandMetadata(row.metadata, snapshot.plan, input),
    };
  }

  async getPreparedExport(exportId: string) {
    const result = await this.pool.query<{
      job_id: string;
      created_at: Date;
    }>(
      "SELECT job_id,created_at FROM brand_exports WHERE id=$1",
      [renderAttemptId(exportId)],
    );
    const row = result.rows[0];
    if (!row) return undefined;
    const job = await this.getPreparedJob(row.job_id);
    if (!job) return undefined;
    const input = inputFor(job);
    const record = await this.getExport(job.id);
    if (!record || record.id !== exportId)
      throw Error("Prepared brand export identity mismatch.");
    return {
      ...record,
      projectId: input.projectId,
      revisionId: input.revisionId,
      brandPlanId: input.brandPlanId,
      createdAt: row.created_at.toISOString(),
    };
  }

  async reconcile(remove: (id: string, published: boolean) => Promise<void>) {
    return transaction(this.pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(741056026)");
      await client.query(
        "UPDATE brand_render_attempts a SET retired_at=clock_timestamp() FROM jobs j WHERE a.job_id=j.id AND a.retired_at IS NULL AND NOT (j.status='running' AND j.lease_token=a.lease_token AND j.lease_expires_at>clock_timestamp())",
      );
      const due = await client.query<{ id: string; published: boolean }>(
        "SELECT a.id,EXISTS(SELECT 1 FROM brand_exports e WHERE e.id=a.id) AS published FROM brand_render_attempts a WHERE a.cleaned_at IS NULL AND a.retired_at<=clock_timestamp()-interval '60 seconds' ORDER BY a.retired_at,a.id LIMIT 10 FOR UPDATE OF a",
      );
      for (const entry of due.rows) {
        await remove(renderAttemptId(entry.id), entry.published);
        await client.query(
          "UPDATE brand_render_attempts SET cleaned_at=clock_timestamp() WHERE id=$1",
          [entry.id],
        );
      }
      return { cleaned: due.rows.length };
    });
  }
}
