import { constants, fsyncSync, writeFileSync } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  AiError,
  GatewayProvider,
  MicroDocumentaryCheckpointSchema,
} from "@framepilot/ai";
import {
  HOSTED_MODEL_CATALOG,
  IdSchema,
  isApprovedHostedModel,
  MICRO_DOCUMENTARY_ENGINE,
} from "@framepilot/schemas";
import {
  leaseFor,
  type QueueJob,
  type WorkflowService,
} from "@framepilot/storage";
import { type RuntimeConfig } from "@framepilot/runtime";
import { PermanentJobError } from "./worker.ts";
import { runMicroDocumentary } from "./micro-documentary-generation.ts";
import {
  attemptHeader,
  canRecoverCode,
  reconcileHostedMicroAttempts,
  type RecoveryBinding,
} from "./hosted-micro-recovery.ts";

const MAX_ATTEMPT_BYTES = 32 * 1024 * 1024;

async function absent(path: string) {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return true;
    throw error;
  }
}

async function readPrivateJournal(path: string) {
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.mode & 0o077 || info.size > MAX_ATTEMPT_BYTES)
      throw new PermanentJobError("Unsafe hosted recovery journal.");
    const raw = await handle.readFile("utf8");
    if (Buffer.byteLength(raw, "utf8") !== info.size)
      throw new PermanentJobError("Hosted recovery journal changed.");
    return raw;
  } finally {
    await handle.close();
  }
}

// Called only after hosted authorization, pacing and private directory preflight.
// An attempt file is never reopened for writing. The previous attempt must
// have finished with a durable, settled retryable-failure seal. A crash or
// uncertain write without a seal requires operator review; never infer safety.
export async function recoverableHostedMicro(
  service: WorkflowService,
  job: QueueJob,
  signal: AbortSignal,
  progress: (value: number) => Promise<void>,
  config: RuntimeConfig,
  directory: string,
  apiKey: string,
) {
  if (
    process.env.FRAMEPILOT_ENABLE_HOSTED_RECOVERY !== "1" ||
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.provider !== "vercel-ai-gateway" ||
    !isApprovedHostedModel(job.input.generationSelection.model) ||
    job.input.generationSelection.upstream !==
      HOSTED_MODEL_CATALOG[job.input.generationSelection.model].upstream ||
    job.input.generationSelection.authorized !== true ||
    job.input.generationSelection.documentaryEngine !==
      MICRO_DOCUMENTARY_ENGINE ||
    !job.input.generationSelection.recoverSettledAttempts ||
    job.maxAttempts !== 3 ||
    job.attempt < 1 ||
    job.attempt > 3
  )
    throw new PermanentJobError(
      "Hosted micro recovery is disabled or not authorized.",
    );
  const selection = job.input.generationSelection;
  const { state, run } = await service.context(job);
  if (
    state.revision.status !== "draft" ||
    state.revision.storyboard ||
    run.generation_version === null ||
    state.editVersion !== run.generation_version
  )
    throw new PermanentJobError("Hosted recovery source revision changed.");
  const id = IdSchema.parse(job.id);
  const identity = {
    provider: "vercel-ai-gateway",
    model: selection.model,
    upstream: selection.upstream,
    modelRevision: "unpinned-upstream",
  } as const;
  const binding: RecoveryBinding = {
    jobId: id,
    revisionId: job.input.revisionId,
    editVersion: run.generation_version,
    brief: job.input.brief,
    identity,
    selection: {
      budgetNanoUsd: selection.budgetNanoUsd,
      rates: selection.rates,
    },
  };
  const path = (attempt: number) =>
    join(
      directory,
      id + ".attempt-" + String(attempt).padStart(3, "0") + ".jsonl",
    );
  let recovered: ReturnType<typeof reconcileHostedMicroAttempts>;
  try {
    if (!(await absent(join(directory, id + ".jsonl"))))
      throw new PermanentJobError(
        "Legacy hosted job history cannot be converted to recovery.",
      );
    const record = run.generation_result;
    const sameJob =
      record &&
      typeof record === "object" &&
      "jobId" in record &&
      record.jobId === id;
    let checkpoint: unknown;
    if (sameJob) {
      if (
        !("kind" in record) ||
        record.kind !== "micro-documentary-checkpoint" ||
        !("editVersion" in record) ||
        record.editVersion !== binding.editVersion ||
        !("data" in record)
      )
        throw new PermanentJobError(
          "Hosted recovery checkpoint binding changed.",
        );
      checkpoint = MicroDocumentaryCheckpointSchema.parse(record.data);
    }
    const journals: string[] = [];
    for (let attempt = 1; attempt < job.attempt; attempt++)
      journals.push(await readPrivateJournal(path(attempt)));
    // No future or duplicate attempt files may already exist.
    for (let attempt = job.attempt; attempt <= job.maxAttempts; attempt++)
      if (!(await absent(path(attempt))))
        throw new PermanentJobError("Hosted recovery attempt already exists.");
    recovered = reconcileHostedMicroAttempts(binding, journals, checkpoint);
  } catch {
    throw new PermanentJobError(
      "Hosted recovery could not reconcile its original job, usage and checkpoint.",
    );
  }
  signal.throwIfAborted();
  // Reserve the attempt exclusively after verifying the current DB lease.
  await service.queue.withLease(leaseFor(job), async () => {
    signal.throwIfAborted();
  });
  const journal = await open(path(job.attempt), "wx", 0o600);
  let poisoned = false;
  let bytes = 0;
  let provider: GatewayProvider | undefined;
  const append = (value: unknown) => {
    if (poisoned)
      throw new PermanentJobError(
        "Hosted recovery journal requires inspection.",
      );
    try {
      const line = JSON.stringify(value) + "\n";
      bytes += Buffer.byteLength(line, "utf8");
      if (bytes > MAX_ATTEMPT_BYTES)
        throw new Error("Hosted journal limit exceeded.");
      writeFileSync(journal.fd, line);
      fsyncSync(journal.fd);
    } catch (error) {
      poisoned = true;
      throw error;
    }
  };
  try {
    append(attemptHeader(binding, job.attempt, recovered.previousSha256));
    const dir = await open(directory, "r");
    try {
      await dir.sync();
    } finally {
      await dir.close();
    }
    let previousCall = job.attempt > 1 ? performance.now() : undefined;
    provider = new GatewayProvider({
      authorized: true,
      apiKey,
      model: selection.model,
      rates: selection.rates,
      budgetNanoUsd: selection.budgetNanoUsd,
      retainedUsageJournal: recovered.retainedUsageJournal,
      timeoutMs: config.inferenceTimeoutMs,
      recordUsage: append,
      fetchImpl: async (url, init) => {
        if (previousCall !== undefined)
          await sleep(
            Math.max(0, 15000 - (performance.now() - previousCall)),
            undefined,
            { signal: init?.signal ?? undefined },
          );
        await service.queue.withLease(leaseFor(job), async () => {
          signal.throwIfAborted();
        });
        signal.throwIfAborted();
        init?.signal?.throwIfAborted();
        try {
          return await fetch(url, init);
        } finally {
          previousCall = performance.now();
        }
      },
    });
    const draft = await runMicroDocumentary(
      service,
      job,
      provider,
      identity,
      signal,
      progress,
      {
        generationResult: run.generation_result,
        version: run.generation_version,
      },
      append,
    );
    signal.throwIfAborted();
    const usage = provider.summary();
    append({ event: "generation-ready", usage });
    await progress(90);
    return service.generationCompletion(
      job,
      draft.storyboard,
      {
        model: selection.model,
        promptVersion: draft.promptVersion,
      },
      { ...draft, hostedUsage: usage, generationSelection: selection },
    );
  } catch (error) {
    const usage = provider?.summary();
    if (
      !poisoned &&
      !signal.aborted &&
      job.attempt < job.maxAttempts &&
      error instanceof AiError &&
      canRecoverCode(error.code) &&
      usage &&
      !usage.blocked &&
      usage.unknownRequests === 0 &&
      usage.requests > recovered.requests
    ) {
      // Only normal, explicitly settled domain failures can seal a retry.
      // The next attempt independently replays all journal records and must
      // match the persisted DB snapshot exactly, including revision identity.
      await service.queue.withLease(leaseFor(job), async () => {
        signal.throwIfAborted();
      });
      append({ event: "retryable-failure", code: error.code });
      throw error;
    }
    throw new PermanentJobError(
      "Hosted micro recovery stopped; inspect retained usage and checkpoints before new authorization.",
    );
  } finally {
    await journal.close();
  }
}
