import { fsyncSync, writeFileSync } from "node:fs";
import { mkdir, open, realpath, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  GatewayProvider,
  OllamaProvider,
  TECHNICAL_HYBRID_MODEL,
  generateDocumentaryDraft,
  generatePropertiesDraft,
  loadGatewayApiKey,
  type DraftOptions,
  type GenerationRequest,
} from "@framepilot/ai";
import { findWorkspaceRoot, type RuntimeConfig } from "@framepilot/runtime";
import {
  HOSTED_MODEL_CATALOG,
  APPROVED_LOCAL_MODEL,
  GPT5_DIRECTOR_MODEL,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  IdSchema,
  isApprovedHostedModel,
  isDocumentaryDuration,
} from "@framepilot/schemas";
import {
  leaseFor,
  type QueueJob,
  type WorkflowService,
} from "@framepilot/storage";
import { PermanentJobError } from "./worker.ts";
import { recoverableHostedMicro } from "./hosted-micro-resumable.ts";
import { recoverHostedHybrid } from "./hosted-hybrid-recovery.ts";
import { preflightGenerationPacing } from "./documentary-pacing.ts";
import {
  preflightMicroDocumentary,
  runMicroDocumentary,
} from "./micro-documentary-generation.ts";

// Exclusive durable journal per job. A replay cannot create another budget.
export async function hostedGeneration(
  service: WorkflowService,
  job: QueueJob,
  signal: AbortSignal,
  progress: (value: number) => Promise<void>,
  config: RuntimeConfig,
  beforeInference?: () => Promise<void>,
) {
  if (
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.provider !== "vercel-ai-gateway" ||
    !isApprovedHostedModel(job.input.generationSelection.model) ||
    job.input.generationSelection.upstream !==
      HOSTED_MODEL_CATALOG[job.input.generationSelection.model].upstream ||
    job.input.generationSelection.authorized !== true ||
    process.env.FRAMEPILOT_ENABLE_HOSTED_GENERATION !== "1" ||
    (job.input.generationSelection.recoverSettledAttempts
      ? !job.input.generationSelection.documentaryEngine ||
        process.env.FRAMEPILOT_ENABLE_HOSTED_RECOVERY !== "1" ||
        job.maxAttempts !== 3 ||
        job.attempt < 1 ||
        job.attempt > 3
      : job.maxAttempts !== 1 || job.attempt !== 1)
  )
    throw new PermanentJobError(
      "Hosted generation is disabled or not authorized.",
    );
  const selection = job.input.generationSelection;
  const brief = job.input.brief;
  const hybrid =
    brief.documentaryVisualPolicy === TECHNICAL_DOCUMENTARY_VISUAL_POLICY &&
    selection.model === GPT5_DIRECTOR_MODEL &&
    !selection.documentaryEngine;
  if (
    hybrid &&
    (config.ollamaModel !== APPROVED_LOCAL_MODEL ||
      config.ollamaAccess.allowRemote)
  )
    throw new PermanentJobError(
      "Hybrid technical authoring requires the approved local Ollama model.",
    );
  // Subclasses retain the exact Gateway identity and budget journal. Wait
  // before generate(), not inside fetchImpl after a paid reservation.
  class ResourceAwareOllama extends OllamaProvider {
    override async generate<T>(request: GenerationRequest<T>) {
      await beforeInference?.();
      request.signal?.throwIfAborted();
      return super.generate(request);
    }
  }
  class ResourceAwareGateway extends GatewayProvider {
    override async generate<T>(request: GenerationRequest<T>) {
      if (hybrid) await beforeInference?.();
      request.signal?.throwIfAborted();
      return super.generate(request);
    }
  }
  const local = hybrid
    ? new ResourceAwareOllama({
        baseUrl: config.ollamaBaseUrl,
        access: config.ollamaAccess,
        model: APPROVED_LOCAL_MODEL,
        timeoutMs: config.inferenceTimeoutMs,
        discoveryTimeoutMs: config.diagnosticTimeoutMs,
      })
    : undefined;
  if (selection.documentaryEngine) preflightMicroDocumentary(job);
  const workspace = findWorkspaceRoot();
  await preflightGenerationPacing(
    workspace,
    brief,
    job.input.pacingProfileId,
    signal,
  );
  const apiKey = loadGatewayApiKey(workspace);
  signal.throwIfAborted();
  const root = resolve(config.dataDir);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const data = await realpath(root);
  const dir = join(data, "hosted-generation");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if ((await realpath(dir)) !== dir || ((await stat(dir)).mode & 0o077) !== 0)
    throw new PermanentJobError("Hosted journal directory is not private.");
  if (selection.recoverSettledAttempts)
    return recoverableHostedMicro(
      service,
      job,
      signal,
      progress,
      config,
      dir,
      apiKey,
    );
  const recovered = job.input.technicalRecoverySourceJobId
    ? await recoverHostedHybrid(service, job, dir, signal)
    : undefined;
  signal.throwIfAborted();
  const path = join(dir, IdSchema.parse(job.id) + ".jsonl");
  const journal = await open(path, "wx", 0o600);
  // Synchronous persistence is required before GatewayProvider transmits data.
  const append = (value: unknown) => {
    writeFileSync(journal.fd, JSON.stringify(value) + "\n");
    fsyncSync(journal.fd);
  };
  try {
    append({
      event: "authorized",
      jobId: job.id,
      revisionId: job.input.revisionId,
      selection,
      ...(job.input.pacingProfileId
        ? { pacingProfileId: job.input.pacingProfileId }
        : {}),
    });
    if (recovered) append(recovered.receipt);
    const directory = await open(dir, "r");
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
    let previousCall: number | undefined;
    const provider = new ResourceAwareGateway({
      authorized: true,
      apiKey,
      model: selection.model,
      rates: selection.rates,
      budgetNanoUsd: selection.budgetNanoUsd,
      timeoutMs: config.inferenceTimeoutMs,
      recordUsage: append,
      fetchImpl: async (url, init) => {
        if (previousCall !== undefined)
          await sleep(
            Math.max(0, 15000 - (performance.now() - previousCall)),
            undefined,
            { signal: init?.signal ?? undefined },
          );
        // A reservation exists; check the current DB lease before transmission.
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
    let sectionIndex = 0;
    const options: DraftOptions & { model: string } = {
      model: selection.model,
      signal,
      onScriptAccepted: (stage) => append({ event: "script-accepted", stage }),
      onTechnicalVisualAccepted: (index, stage) =>
        append({
          event: "visual-accepted",
          index,
          stage,
          ...(hybrid ? { sectionIndex } : {}),
        }),
      onAttemptRejected: (rejection) =>
        append({ event: "attempt-rejected", rejection }),
    };
    if (selection.documentaryEngine) {
      const draft = await runMicroDocumentary(
        service,
        job,
        provider,
        {
          provider: "vercel-ai-gateway",
          model: selection.model,
          upstream: selection.upstream,
          modelRevision: "unpinned-upstream",
        },
        signal,
        progress,
        undefined,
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
    }
    const draft = isDocumentaryDuration(brief.targetDurationSec)
      ? await generateDocumentaryDraft(provider, brief, {
          ...options,
          hosted: true,
          ...(recovered ? { hostedRecovery: recovered.recovery } : {}),
          ...(local
            ? {
                hybridLocal: local,
                onHybridStage: (event) =>
                  append({ event: "hybrid-stage-accepted", ...event }),
              }
            : {}),
          pacingProfileId: job.input.pacingProfileId,
          onCheckpoint: async (checkpoint) => {
            append({ event: "documentary-checkpoint", checkpoint });
            await service.saveDocumentaryCheckpoint(job, checkpoint);
            sectionIndex = checkpoint.sections.length;
            await progress(
              5 +
                Math.floor(
                  (checkpoint.sections.length /
                    checkpoint.outline.sections.length) *
                    80,
                ),
            );
          },
        })
      : await generatePropertiesDraft(provider, brief, options);
    signal.throwIfAborted();
    const usage = provider.summary();
    append({ event: "generation-ready", usage });
    await progress(90);
    return service.generationCompletion(
      job,
      draft.storyboard,
      {
        model: hybrid
          ? TECHNICAL_HYBRID_MODEL
          : draft.generation.storyboard.model,
        promptVersion: draft.promptVersion,
      },
      {
        ...draft,
        hostedUsage: usage,
        generationSelection: selection,
        ...(recovered ? { technicalRecoverySource: recovered.receipt } : {}),
      },
    );
  } finally {
    await journal.close();
  }
}
