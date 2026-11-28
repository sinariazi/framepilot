import type { Pool, PoolClient } from "pg";
import { IdSchema } from "@framepilot/schemas";
import { transaction } from "./database.ts";
import { DurableJobQueue, leaseFor, type QueueJob } from "./queue.ts";

export function renderAttemptId(id: string) {
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)
  )
    throw new Error("Invalid render attempt ID.");
  return id;
}
export type ExportArtifactMetadata = {
  schemaVersion: 1;
  manifestSha256: string;
  files: Record<string, { sizeBytes: number; sha256: string }>;
  video: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    frames: number;
    durationSec: number;
    audioCodec: string;
    audioSampleRate: number;
    audioChannels: number;
    audioDurationSec: number;
    containerDurationSec: number;
  };
  renderElapsedMs: number;
  decodedPeakDbfs: number;
  modelRelease?: "not-loaded" | "released" | "unconfirmed" | "unavailable";
};
export class RenderAttemptRegistry {
  constructor(
    private readonly pool: Pool,
    private readonly queue: DurableJobQueue,
  ) {}
  async register(job: QueueJob, id: string) {
    if (job.input.kind !== "render") throw new Error("Render job required.");
    await this.queue.withLease(leaseFor(job), async (client) => {
      await client.query(
        "INSERT INTO render_attempts(id,job_id,lease_token,attempt) VALUES ($1,$2,$3,$4)",
        [renderAttemptId(id), job.id, leaseFor(job).token, job.attempt],
      );
    });
  }
  async recordExport(
    client: PoolClient,
    job: QueueJob,
    id: string,
    metadata: ExportArtifactMetadata,
  ) {
    const r = await client.query(
      "INSERT INTO export_artifacts(export_id,metadata) SELECT a.id,$4 FROM render_attempts a JOIN exports e ON e.id=a.id AND e.job_id=a.job_id WHERE a.id=$1 AND a.job_id=$2 AND a.lease_token=$3 AND a.retired_at IS NULL AND e.manifest_sha256=$5",
      [
        renderAttemptId(id),
        job.id,
        leaseFor(job).token,
        JSON.stringify(metadata),
        metadata.manifestSha256,
      ],
    );
    if (r.rowCount !== 1) throw new Error("Export attempt binding failed.");
  }
  async list(jobId: string) {
    return (
      await this.pool.query(
        'SELECT id,job_id AS "jobId",attempt,created_at AS "createdAt",retired_at AS "retiredAt",cleaned_at AS "cleanedAt" FROM render_attempts WHERE job_id=$1 ORDER BY attempt',
        [IdSchema.parse(jobId)],
      )
    ).rows;
  }
  async metadata(id: string): Promise<ExportArtifactMetadata | undefined> {
    const r = await this.pool.query<{ metadata: ExportArtifactMetadata }>(
      "SELECT metadata FROM export_artifacts WHERE export_id=$1",
      [IdSchema.parse(id)],
    );
    return r.rows[0]?.metadata;
  }
  async reconcile(remove: (id: string, published: boolean) => Promise<void>) {
    return transaction(this.pool, async (client) => {
      // Serialize cleanup across workers. Once a lease is stale it cannot be
      // revived. Never retire a still-owned attempt, even when cancel requested.
      await client.query("SELECT pg_advisory_xact_lock(741056021)");
      await client.query(
        "UPDATE render_attempts a SET retired_at=clock_timestamp() FROM jobs j WHERE a.job_id=j.id AND a.retired_at IS NULL AND NOT (j.status='running' AND j.lease_token=a.lease_token AND j.lease_expires_at>clock_timestamp())",
      );
      const due = await client.query<{ id: string; published: boolean }>(
        "SELECT a.id,EXISTS(SELECT 1 FROM exports e WHERE e.id=a.id) AS published FROM render_attempts a WHERE a.cleaned_at IS NULL AND a.retired_at<=clock_timestamp()-interval '60 seconds' ORDER BY a.retired_at,a.id LIMIT 10 FOR UPDATE OF a",
      );
      for (const entry of due.rows) {
        await remove(renderAttemptId(entry.id), entry.published);
        await client.query(
          "UPDATE render_attempts SET cleaned_at=clock_timestamp() WHERE id=$1",
          [entry.id],
        );
      }
      return { cleaned: due.rows.length };
    });
  }
}
