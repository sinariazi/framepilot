import { QwenBatchFailure } from "@framepilot/media";
import { isQwenDeferCode } from "@framepilot/runtime";
import { setTimeout as sleep } from "node:timers/promises";
import {
  DurableJobQueue,
  leaseFor,
  validateClaim,
  type JobKind,
  type QueueJob,
  type QueueCompletion,
  LeaseLostError,
  WorkflowError,
} from "@framepilot/storage";

export interface HandlerContext {
  job: QueueJob;
  signal: AbortSignal;
  progress: (value: number) => Promise<void>;
  beforeInference?: () => Promise<void>;
}
export type JobHandler = (
  context: HandlerContext,
) => Promise<void | QueueCompletion>;
export type Handlers = Partial<Record<JobKind, JobHandler>>;
export class PermanentJobError extends Error {}
export interface WorkerOptions {
  workerId: string;
  leaseMs?: number;
  pollMs?: number;
  projectId?: string;
  once?: boolean;
  workflowOnly?: boolean;
  maintenance?: () => Promise<void>;
  signal: AbortSignal;
}

export async function runWorker(
  queue: DurableJobQueue,
  handlers: Handlers,
  options: WorkerOptions,
) {
  const kinds = Object.keys(handlers).filter(
    (key) => typeof handlers[key as JobKind] === "function",
  ) as JobKind[];
  const claim = validateClaim({
    workerId: options.workerId,
    kinds,
    leaseMs: options.leaseMs,
    projectId: options.projectId,
    workflowOnly: options.workflowOnly,
  });
  const pollMs = options.pollMs ?? 500;
  if (!Number.isSafeInteger(pollMs) || pollMs < 50 || pollMs > 60000)
    throw new Error("Invalid polling interval.");
  let nextMaintenance = 0;
  while (!options.signal.aborted) {
    if (options.maintenance && Date.now() >= nextMaintenance) {
      await options.maintenance();
      nextMaintenance = Date.now() + 10000;
    }
    const job = await queue.claim({
      ...claim,
      projectId: claim.projectId ?? undefined,
    });
    if (!job) {
      if (options.once) return;
      await sleep(pollMs, undefined, { signal: options.signal }).catch(
        (error) => {
          if (!options.signal.aborted) throw error;
        },
      );
      continue;
    }
    const lease = leaseFor(job),
      controller = new AbortController(),
      heartbeatStop = new AbortController();
    let lost = false;
    let cancelled = false;
    const stop = () => controller.abort();
    options.signal.addEventListener("abort", stop, { once: true });
    if (options.signal.aborted) stop();
    let lastRenewed = performance.now();
    const heartbeat = (async () => {
      while (!heartbeatStop.signal.aborted) {
        try {
          await sleep(
            Math.min(1000, Math.floor(claim.leaseMs / 3)),
            undefined,
            {
              signal: heartbeatStop.signal,
            },
          );
          if (heartbeatStop.signal.aborted) return;
          const current = await queue.heartbeat(lease, claim.leaseMs);
          lastRenewed = performance.now();
          if (current.cancelRequestedAt) {
            cancelled = true;
            controller.abort();
          }
        } catch (error) {
          if (heartbeatStop.signal.aborted) return;
          const retry =
            !(error instanceof LeaseLostError) &&
            performance.now() - lastRenewed < claim.leaseMs - 2000;
          const code = (error as { code?: unknown } | null)?.code;
          console.error(
            JSON.stringify({
              event: "worker.heartbeat.failed",
              jobId: job.id,
              errorType: error instanceof Error ? error.name : "Unknown",
              ...(typeof code === "string" && /^[A-Z0-9_]{1,32}$/.test(code)
                ? { code }
                : {}),
              retry,
            }),
          );
          if (retry) continue;
          lost = true;
          controller.abort();
          return;
        }
      }
    })();
    let publication: void | QueueCompletion = undefined;
    let failure: unknown;
    let failed = false;
    try {
      if (controller.signal.aborted) throw new Error("Interrupted");
      const handler = handlers[job.input.kind];
      if (!handler) throw new PermanentJobError("No handler");
      publication = await handler({
        job,
        signal: controller.signal,
        progress: async (value) => {
          await queue.progress(lease, value);
        },
      });
    } catch (error) {
      failed = true;
      failure = error;
    } finally {
      heartbeatStop.abort();
      await heartbeat;
      options.signal.removeEventListener("abort", stop);
    }
    if (!lost) {
      try {
        if (cancelled || (await queue.acknowledgeCancellation(lease))) {
          if (cancelled) await queue.acknowledgeCancellation(lease);
        } else if (options.signal.aborted)
          await queue.fail(lease, "INTERRUPTED", true);
        else if (failed) {
          if (failure instanceof QwenBatchFailure) {
            // Defer only ordinary authored prepare-media preflight failures.
            // Mid-synthesis stops and deterministic errors require operator
            // action; do not loop through the same failing generation.
            if (
              job.input.kind === "prepare-media" &&
              job.input.narrationSettings?.voiceId === "sina_clone_v1" &&
              isQwenDeferCode(failure.reason)
            ) {
              await queue.deferQwen(lease, failure.reason);
            } else {
              await queue.fail(lease, failure.reason, false);
            }
          } else {
            const permanent =
              failure instanceof PermanentJobError ||
              failure instanceof WorkflowError;
            if (!(failure instanceof LeaseLostError))
              await queue.fail(
                lease,
                permanent ? "PERMANENT_FAILURE" : "HANDLER_FAILED",
                !permanent,
              );
          }
        } else {
          try {
            await queue.complete(lease, publication || undefined);
          } catch (error) {
            if (!(error instanceof LeaseLostError)) {
              const permanent =
                error instanceof WorkflowError ||
                error instanceof PermanentJobError;
              await queue.fail(
                lease,
                permanent ? "PERMANENT_FAILURE" : "HANDLER_FAILED",
                !permanent,
              );
            }
          }
        }
      } catch (error) {
        if (!(error instanceof LeaseLostError)) throw error;
      } finally {
        // Covers requests racing the handler's final progress or completion.
        await queue.acknowledgeCancellation(lease);
      }
    }
    if (options.once) return;
  }
}
