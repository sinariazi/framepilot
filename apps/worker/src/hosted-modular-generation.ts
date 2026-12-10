import { mkdir, realpath, open, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  documentarySectionDurations,
  loadGatewayApiKey,
  runFreshHostedModularDocumentary,
} from "@framepilot/ai";
import { findWorkspaceRoot, type RuntimeConfig } from "@framepilot/runtime";
import {
  HOSTED_MODEL_CATALOG,
  IdSchema,
  MODULAR_DOCUMENTARY_ENGINE,
  DOCUMENTARY_PACING_PROFILE_ID,
  isApprovedHostedModel,
  supportsCalibratedPacing,
} from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { preflightGenerationPacing } from "./documentary-pacing.ts";
import { modularGenerationPersistence } from "./modular-generation-persistence.ts";
import { modularGenerationCompletion } from "./modular-generation-completion.ts";
import { PermanentJobError } from "./worker.ts";

export async function hostedModularGeneration(
  service: WorkflowService,
  job: QueueJob,
  signal: AbortSignal,
  progress: (value: number) => Promise<void>,
  config: RuntimeConfig,
) {
  if (
    process.env.FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY !== "1" ||
    process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION !== "1" ||
    process.env.FRAMEPILOT_ENABLE_CALIBRATED_PACING !== "1" ||
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.documentaryEngine !==
      MODULAR_DOCUMENTARY_ENGINE ||
    job.input.generationSelection.provider !== "vercel-ai-gateway" ||
    !isApprovedHostedModel(job.input.generationSelection.model) ||
    job.input.generationSelection.upstream !==
      HOSTED_MODEL_CATALOG[job.input.generationSelection.model].upstream ||
    job.input.generationSelection.authorized !== true ||
    job.input.generationSelection.recoverSettledAttempts ||
    job.input.pacingProfileId !== DOCUMENTARY_PACING_PROFILE_ID ||
    !supportsCalibratedPacing(job.input.brief) ||
    job.attempt !== 1 ||
    job.maxAttempts !== 1
  )
    throw new PermanentJobError(
      "Hosted modular documentary generation is not enabled or authorized.",
    );
  const { brief, generationSelection: selection } = job.input;
  const workspace = findWorkspaceRoot();
  await preflightGenerationPacing(
    workspace,
    brief,
    job.input.pacingProfileId,
    signal,
  );
  const apiKey = loadGatewayApiKey(workspace);
  const fence = async () => {
    signal.throwIfAborted();
    await service.assertModularGenerationFence(job);
    signal.throwIfAborted();
  };
  await fence();
  const persistence = modularGenerationPersistence(service, job);
  await persistence.verifyPlan(undefined);
  const root = resolve(config.dataDir);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const data = await realpath(root);
  const parent = join(data, "hosted-modular-generation");
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (
    (await realpath(parent)) !== parent ||
    ((await stat(parent)).mode & 0o077) !== 0
  )
    throw new PermanentJobError(
      "Hosted modular journal directory is not private.",
    );
  const directory = join(parent, IdSchema.parse(job.id));
  // One queue attempt, one exclusive job directory. A crashed or interrupted
  // job is evidence only; do not renew its authorization by replaying it.
  await mkdir(directory, { mode: 0o700 });
  const handle = await open(parent, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  const total =
    1 + documentarySectionDurations(brief.targetDurationSec).length * 24;
  let accepted = 0;
  const run = await runFreshHostedModularDocumentary(
    directory,
    { brief, runId: job.id },
    {
      authorized: true,
      apiKey,
      model: selection.model,
      rates: selection.rates,
      budgetNanoUsd: selection.budgetNanoUsd,
      timeoutMs:
        process.env.FRAMEPILOT_ENABLE_ACTIVE_MODULAR_TIMEOUT_RECOVERY === "1"
          ? Math.max(config.inferenceTimeoutMs, 240000)
          : config.inferenceTimeoutMs,
      recoverRecordedTimeouts:
        process.env.FRAMEPILOT_ENABLE_ACTIVE_MODULAR_TIMEOUT_RECOVERY === "1",
      signal,
      executionFence: fence,
      persistence: {
        ...persistence,
        async plan(plan, resumed) {
          await persistence.plan(plan, resumed);
          accepted++;
          await progress(5 + Math.floor((80 * accepted) / total));
        },
        async checkpoint(plan, index, previous, next) {
          await persistence.checkpoint(plan, index, previous, next);
          accepted++;
          await progress(5 + Math.floor((80 * accepted) / total));
        },
      },
    },
  );
  signal.throwIfAborted();
  if (run.status !== "complete" || !run.result || accepted !== total)
    throw new PermanentJobError(
      "Modular documentary incomplete; retained episodes and usage require review.",
    );
  await fence();
  await progress(90);
  return modularGenerationCompletion(
    service,
    job,
    run.result,
    run.usage,
    run.timeoutRecoveryJournal,
  );
}
