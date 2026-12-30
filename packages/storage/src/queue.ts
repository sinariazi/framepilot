import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { IdSchema, JobInputSchema, type JobInput } from "@framepilot/schemas";
import {
  QWEN_FAILURES,
  isQwenDeferCode,
  type QwenFailureCode,
  type QwenDeferCode,
} from "@framepilot/runtime";
import { transaction } from "./database.ts";
import {
  lockWorkloadDecision,
  nativeWorkloadReserved,
} from "./native-workload.ts";

export const JOB_KINDS = [
  "generate-storyboard",
  "regenerate-scene",
  "voice-preview",
  "regenerate-media",
  "prepare-media",
  "prepare-brand-media",
  "render",
  "render-brand",
] as const;
export type JobKind = JobInput["kind"];
export type QueueStatus =
  "queued" | "running" | "completed" | "failed" | "cancelled";
export type FailureCode =
  "HANDLER_FAILED" | "INTERRUPTED" | "PERMANENT_FAILURE" | QwenFailureCode;
type ErrorCode = FailureCode | "LEASE_EXPIRED";
export type QueueJobRow = {
  id: string;
  input: unknown;
  status: QueueStatus;
  attempt: number;
  max_attempts: number;
  progress: number;
  available_at: Date;
  lease_token: string | null;
  worker_id: string | null;
  lease_expires_at: Date | null;
  heartbeat_at: Date | null;
  error_code: ErrorCode | null;
  finished_at: Date | null;
  cancel_requested_at: Date | null;
  created_at: Date;
  updated_at: Date;
};
export type QueueJob = {
  id: string;
  input: JobInput;
  status: QueueStatus;
  attempt: number;
  maxAttempts: number;
  progress: number;
  availableAt: string;
  leaseToken?: string;
  workerId?: string;
  leaseExpiresAt?: string;
  heartbeatAt?: string;
  errorCode?: ErrorCode;
  finishedAt?: string;
  cancelRequestedAt?: string;
  createdAt: string;
  updatedAt: string;
};
export type QueueCompletion = (
  client: PoolClient,
  job: QueueJob,
) => Promise<void>;
export type Lease = { id: string; token: string };
export interface ClaimOptions {
  workflowOnly?: boolean;
  workerId: string;
  kinds: readonly JobKind[];
  leaseMs?: number;
  projectId?: string;
}
export class LeaseLostError extends Error {
  constructor() {
    super("Job lease expired or ownership changed.");
    this.name = "LeaseLostError";
  }
}
export function boundedInt(
  value: number,
  min: number,
  max: number,
  label: string,
): number {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new Error("Invalid " + label + ".");
  return value;
}
export function retryDelayMs(attempt: number): number {
  return Math.min(
    60000,
    1000 * 2 ** (boundedInt(attempt, 1, 5, "attempt") - 1),
  );
}
export function validateClaim(options: ClaimOptions) {
  const workerId = IdSchema.parse(options.workerId);
  if (
    !options.kinds.length ||
    new Set(options.kinds).size !== options.kinds.length ||
    options.kinds.some((kind) => !JOB_KINDS.includes(kind))
  )
    throw new Error("Invalid supported job kinds.");
  return {
    workerId,
    kinds: [...options.kinds],
    leaseMs: boundedInt(
      options.leaseMs ?? 30000,
      1000,
      300000,
      "lease duration",
    ),
    workflowOnly: options.workflowOnly === true,
    projectId:
      options.projectId === undefined
        ? null
        : IdSchema.parse(options.projectId),
  };
}
export function decodeQueueJob(row: QueueJobRow): QueueJob {
  return {
    id: IdSchema.parse(row.id),
    input: JobInputSchema.parse(row.input),
    status: row.status,
    attempt: row.attempt,
    maxAttempts: row.max_attempts,
    progress: row.progress,
    availableAt: row.available_at.toISOString(),
    leaseToken: row.lease_token ?? undefined,
    workerId: row.worker_id ?? undefined,
    leaseExpiresAt: row.lease_expires_at?.toISOString(),
    heartbeatAt: row.heartbeat_at?.toISOString(),
    errorCode: row.error_code ?? undefined,
    finishedAt: row.finished_at?.toISOString(),
    cancelRequestedAt: row.cancel_requested_at?.toISOString(),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
function owned(row: QueueJobRow | undefined): QueueJob {
  if (!row) throw new LeaseLostError();
  return decodeQueueJob(row);
}
function leaseValues(lease: Lease) {
  return [IdSchema.parse(lease.id), IdSchema.parse(lease.token)] as const;
}
export function leaseFor(job: QueueJob): Lease {
  if (job.status !== "running" || !job.leaseToken)
    throw new Error("Job has no active lease.");
  return { id: job.id, token: job.leaseToken };
}
const ownedLease =
  "id=$1 AND lease_token=$2 AND queue_managed AND status='running' AND lease_expires_at>clock_timestamp()";
const validLease = ownedLease + " AND cancel_requested_at IS NULL";
const clearLease =
  "lease_token=NULL,worker_id=NULL,lease_expires_at=NULL,heartbeat_at=NULL";
export class DurableJobQueue {
  constructor(private readonly pool: Pool) {}
  async enqueue(input: JobInput, maxAttempts = 3, id = randomUUID() as string) {
    const value = JobInputSchema.parse(input);
    const r = await this.pool.query<QueueJobRow>(
      "INSERT INTO jobs(id,project_id,revision_id,kind,input,queue_managed,max_attempts) VALUES ($1,$2,$3,$4,$5,true,$6) RETURNING *",
      [
        IdSchema.parse(id),
        value.projectId,
        value.revisionId,
        value.kind,
        JSON.stringify(value),
        boundedInt(maxAttempts, 1, 5, "max attempts"),
      ],
    );
    return decodeQueueJob(r.rows[0]!);
  }
  async get(id: string) {
    const r = await this.pool.query<QueueJobRow>(
      "SELECT * FROM jobs WHERE id=$1 AND queue_managed",
      [IdSchema.parse(id)],
    );
    return r.rows[0] ? decodeQueueJob(r.rows[0]) : undefined;
  }
  async claim(options: ClaimOptions): Promise<QueueJob | undefined> {
    const config = validateClaim(options);
    return transaction(this.pool, async (client) => {
      // Serialize the global slot check with claims across every worker/process.
      await lockWorkloadDecision(client);
      if (await nativeWorkloadReserved(client)) return undefined;
      await client.query(
        "UPDATE jobs SET status=CASE WHEN cancel_requested_at IS NOT NULL THEN 'cancelled' WHEN attempt>=max_attempts THEN 'failed' ELSE 'queued' END,progress=CASE WHEN cancel_requested_at IS NOT NULL OR attempt>=max_attempts THEN progress ELSE 0 END,available_at=clock_timestamp(),finished_at=CASE WHEN cancel_requested_at IS NOT NULL OR attempt>=max_attempts THEN clock_timestamp() ELSE NULL END,error_code=CASE WHEN cancel_requested_at IS NOT NULL THEN NULL ELSE 'LEASE_EXPIRED' END," +
          clearLease +
          ",updated_at=clock_timestamp() WHERE queue_managed AND status='running' AND lease_expires_at<=clock_timestamp()",
      );
      const running = await client.query(
        "SELECT 1 FROM jobs WHERE queue_managed AND status='running' LIMIT 1",
      );
      if (running.rowCount) return undefined;
      const r = await client.query<QueueJobRow>(
        "WITH candidate AS (SELECT id FROM jobs WHERE queue_managed AND status='queued' AND attempt<max_attempts AND available_at<=clock_timestamp() AND kind=ANY($1::text[]) AND ($2::text IS NULL OR project_id=$2) AND (NOT $6::boolean OR kind='render-brand' OR EXISTS (SELECT 1 FROM workflow_jobs w WHERE w.job_id=jobs.id)) ORDER BY available_at,created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) UPDATE jobs j SET status='running',attempt=j.attempt+1,progress=0,worker_id=$3,lease_token=$4,lease_expires_at=clock_timestamp()+$5::int*interval '1 millisecond',heartbeat_at=clock_timestamp(),error_code=NULL,updated_at=clock_timestamp() FROM candidate WHERE j.id=candidate.id RETURNING j.*",
        [
          config.kinds,
          config.projectId,
          config.workerId,
          randomUUID(),
          config.leaseMs,
          config.workflowOnly,
        ],
      );
      return r.rows[0] ? decodeQueueJob(r.rows[0]) : undefined;
    });
  }
  async heartbeat(lease: Lease, leaseMs = 30000) {
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET heartbeat_at=clock_timestamp(),lease_expires_at=clock_timestamp()+$3::int*interval '1 millisecond',updated_at=clock_timestamp() WHERE " +
        ownedLease +
        " RETURNING *",
      [
        ...leaseValues(lease),
        boundedInt(leaseMs, 1000, 300000, "lease duration"),
      ],
    );
    return owned(r.rows[0]);
  }
  async progress(lease: Lease, value: number) {
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET progress=$3,updated_at=clock_timestamp() WHERE " +
        validLease +
        " AND progress<=$3 RETURNING *",
      [...leaseValues(lease), boundedInt(value, 0, 99, "progress")],
    );
    return owned(r.rows[0]);
  }
  async complete(lease: Lease, publish?: QueueCompletion) {
    return transaction(this.pool, async (client) => {
      const r = await client.query<QueueJobRow>(
        "UPDATE jobs SET status='completed',progress=100,finished_at=clock_timestamp(),error_code=NULL," +
          clearLease +
          ",updated_at=clock_timestamp() WHERE " +
          validLease +
          " RETURNING *",
        leaseValues(lease).slice(),
      );
      const job = owned(r.rows[0]);
      if (publish) await publish(client, job);
      return job;
    });
  }
  async withLease<T>(
    lease: Lease,
    write: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    return transaction(this.pool, async (client) => {
      const row = await client.query(
        "SELECT id FROM jobs WHERE " + validLease + " FOR UPDATE",
        leaseValues(lease).slice(),
      );
      if (row.rowCount !== 1) throw new LeaseLostError();
      return write(client);
    });
  }
  async fail(lease: Lease, code: FailureCode, retryable: boolean) {
    if (
      !["HANDLER_FAILED", "INTERRUPTED", "PERMANENT_FAILURE"].includes(code) &&
      !Object.hasOwn(QWEN_FAILURES, code)
    )
      throw new Error("Invalid failure code.");
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET status=CASE WHEN cancel_requested_at IS NOT NULL THEN 'cancelled' WHEN $3::boolean AND attempt<max_attempts THEN 'queued' ELSE 'failed' END,progress=CASE WHEN cancel_requested_at IS NULL AND $3 AND attempt<max_attempts THEN 0 ELSE progress END,available_at=clock_timestamp()+LEAST(60000,1000*power(2,attempt-1)) * interval '1 millisecond',finished_at=CASE WHEN cancel_requested_at IS NULL AND $3 AND attempt<max_attempts THEN NULL ELSE clock_timestamp() END,error_code=CASE WHEN cancel_requested_at IS NOT NULL THEN NULL ELSE $4 END," +
        clearLease +
        ",updated_at=clock_timestamp() WHERE " +
        ownedLease +
        " RETURNING *",
      [...leaseValues(lease), retryable, code],
    );
    return owned(r.rows[0]);
  }
  // Temporary Qwen preflight failures do not spend a synthesis attempt.
  // Release the global slot; another job can run and cancellation stays fenced.
  // Only the four lightweight starting-resource failures may use this path.
  async deferQwen(lease: Lease, code: QwenDeferCode) {
    if (!isQwenDeferCode(code)) throw new Error("Invalid Qwen defer code.");
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET status='queued',attempt=attempt-1,available_at=clock_timestamp()+interval '60 seconds',finished_at=NULL,error_code=$3," +
        clearLease +
        ",updated_at=clock_timestamp() WHERE " +
        validLease +
        " AND kind='prepare-media' AND input->'narrationSettings'->>'voiceId'='sina_clone_v1' RETURNING *",
      [...leaseValues(lease), code],
    );
    return owned(r.rows[0]);
  }
  // Keep running jobs in the global slot until the worker acknowledges the
  // request, or the lease expires. Cancellation fences all publication.
  async requestCancel(id: string) {
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET cancel_requested_at=COALESCE(cancel_requested_at,clock_timestamp()),status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END,finished_at=CASE WHEN status='queued' THEN clock_timestamp() ELSE NULL END,error_code=NULL,updated_at=clock_timestamp() WHERE id=$1 AND queue_managed AND status IN ('queued','running') RETURNING *",
      [IdSchema.parse(id)],
    );
    if (!r.rows[0]) throw new Error("Only active jobs can be cancelled.");
    return decodeQueueJob(r.rows[0]);
  }
  async acknowledgeCancellation(lease: Lease) {
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET status='cancelled',finished_at=clock_timestamp(),error_code=NULL," +
        clearLease +
        ",updated_at=clock_timestamp() WHERE " +
        ownedLease +
        " AND cancel_requested_at IS NOT NULL RETURNING *",
      leaseValues(lease).slice(),
    );
    return r.rows[0] ? decodeQueueJob(r.rows[0]) : undefined;
  }
  async events(id: string) {
    const r = await this.pool.query<{
      attempt: number;
      event: string;
      status: QueueStatus;
      progress: number;
      errorCode: ErrorCode | null;
      createdAt: Date;
    }>(
      'SELECT attempt,event,status,progress,error_code AS "errorCode",created_at AS "createdAt" FROM job_events WHERE job_id=$1 ORDER BY id',
      [IdSchema.parse(id)],
    );
    return r.rows;
  }
  async cancelQueued(id: string) {
    const r = await this.pool.query<QueueJobRow>(
      "UPDATE jobs SET status='cancelled',finished_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=$1 AND queue_managed AND status='queued' RETURNING *",
      [IdSchema.parse(id)],
    );
    if (!r.rows[0]) throw new Error("Only queued jobs can be cancelled here.");
    return decodeQueueJob(r.rows[0]);
  }
}
