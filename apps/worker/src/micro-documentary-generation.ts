import {
  DOCUMENTARY_PACING_MARKER,
  DOCUMENTARY_PACING_PROFILE,
  MICRO_DOCUMENTARY_POLICY,
  MicroDocumentaryCheckpointSchema,
  documentarySectionDurations,
  generateMicroDocumentaryDraft,
  inspectMicroDocumentaryCheckpoint,
  segmentCount,
  validateMicroDocumentaryTransition,
  type AiProvider,
  type MicroDocumentaryCheckpoint,
} from "@framepilot/ai";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  MICRO_DOCUMENTARY_ENGINE,
  supportsCalibratedPacing,
} from "@framepilot/schemas";
import {
  leaseFor,
  type QueueJob,
  type WorkflowService,
} from "@framepilot/storage";
import { PermanentJobError } from "./worker.ts";

type Identity = MicroDocumentaryCheckpoint["identity"];

export function preflightMicroDocumentary(job: QueueJob) {
  if (
    process.env.FRAMEPILOT_ENABLE_MICRO_DOCUMENTARY !== "1" ||
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.documentaryEngine !==
      MICRO_DOCUMENTARY_ENGINE ||
    job.input.pacingProfileId !== DOCUMENTARY_PACING_PROFILE_ID ||
    !supportsCalibratedPacing(job.input.brief)
  )
    throw new PermanentJobError(
      "Micro documentary generation is disabled or incompatible with this job.",
    );
}

function retainedCheckpoint(
  job: QueueJob,
  generationResult: unknown,
  version: number | null,
) {
  if (
    !generationResult ||
    typeof generationResult !== "object" ||
    !("kind" in generationResult) ||
    generationResult.kind !== "micro-documentary-checkpoint" ||
    !("jobId" in generationResult) ||
    generationResult.jobId !== job.id
  )
    return undefined;
  if (
    !("editVersion" in generationResult) ||
    version === null ||
    generationResult.editVersion !== version ||
    !("data" in generationResult)
  )
    throw new PermanentJobError(
      "Micro documentary checkpoint revision changed.",
    );
  return MicroDocumentaryCheckpointSchema.parse(generationResult.data);
}

// Local automatic retries may resume only this exact job and model digest.
// Hosted jobs remain one-use and are never resumed here. The existing
// Gateway adapter reserves and journals each request before transmission.
export async function runMicroDocumentary(
  service: WorkflowService,
  job: QueueJob,
  provider: AiProvider,
  identity: Identity,
  signal: AbortSignal,
  progress: (value: number) => Promise<void>,
  retained?: { generationResult: unknown; version: number | null },
  journal?: (event: unknown) => void,
) {
  preflightMicroDocumentary(job);
  if (job.input.kind !== "generate-storyboard")
    throw new PermanentJobError("Invalid micro generation job.");
  const brief = job.input.brief;
  const selection = job.input.generationSelection!;
  if (
    selection.provider !== identity.provider ||
    (selection.provider === "vercel-ai-gateway" &&
      (identity.model !== selection.model ||
        (selection.recoverSettledAttempts
          ? job.maxAttempts !== 3 ||
            job.attempt < 1 ||
            job.attempt > 3 ||
            retained === undefined
          : job.attempt !== 1 ||
            job.maxAttempts !== 1 ||
            retained !== undefined) ||
        !journal))
  )
    throw new PermanentJobError(
      "Micro documentary provider or authorization changed.",
    );
  const binding = { brief, identity, runId: job.id };
  let previous = retained
    ? retainedCheckpoint(job, retained.generationResult, retained.version)
    : undefined;
  const total =
    1 +
    documentarySectionDurations(brief.targetDurationSec).reduce(
      (sum, duration) => sum + segmentCount(duration) * 3,
      0,
    );
  // Check the existing checkpoint's binding and exact continuity before any
  // request. The engine additionally replays all accepted semantic validators.
  const resume = previous;
  if (resume) {
    const stage = inspectMicroDocumentaryCheckpoint(binding, resume);
    await progress(5 + Math.floor((stage / total) * 80));
  }
  await service.queue.withLease(leaseFor(job), async () => {
    signal.throwIfAborted();
  });
  const result = await generateMicroDocumentaryDraft(provider, brief, {
    identity,
    runId: job.id,
    signal,
    resume,
    onAttemptRejected: (rejection) =>
      journal?.({ event: "attempt-rejected", rejection }),
    onMicroRejected: (section, rejection) => {
      journal?.({ event: "micro-attempt-rejected", section, rejection });
      console.error(
        JSON.stringify({
          event: "micro-documentary.attempt.rejected",
          jobId: job.id,
          section,
          ...rejection,
        }),
      );
    },
    onCheckpoint: async (checkpoint) => {
      signal.throwIfAborted();
      const stage = validateMicroDocumentaryTransition(
        binding,
        previous,
        checkpoint,
      );
      journal?.({
        event: "micro-documentary-checkpoint",
        stage,
        ...(stage === 1
          ? { outline: checkpoint }
          : { section: checkpoint.sections.at(-1) }),
      });
      // The workflow service checks the previous snapshot, edit version and
      // current job lease atomically before replacing its durable latest value.
      await service.saveDocumentaryCheckpoint(job, checkpoint, previous);
      previous = structuredClone(checkpoint);
      signal.throwIfAborted();
      await progress(5 + Math.floor((stage / total) * 80));
    },
  });
  signal.throwIfAborted();
  if (inspectMicroDocumentaryCheckpoint(binding, result.checkpoint) !== total)
    throw new PermanentJobError("Micro documentary is incomplete.");
  const promptVersion =
    MICRO_DOCUMENTARY_POLICY + "/" + DOCUMENTARY_PACING_MARKER;
  return {
    ...result,
    promptVersion,
    status: "review" as const,
    brief,
    documentary: {
      pacingProfile: DOCUMENTARY_PACING_PROFILE,
      metricsScope: "accepted-micro-stage-responses",
      outline: result.checkpoint.outline,
      outlineGeneration: result.checkpoint.outlineGeneration,
      identity,
    },
  };
}
