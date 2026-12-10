import { isDeepStrictEqual } from "node:util";
import {
  assembleModularDocumentary,
  validateModularDocumentaryPlan,
  DOCUMENTARY_PACING_MARKER,
  DOCUMENTARY_PACING_PROFILE,
  type GatewayProvider,
  reconcileTimeoutUsage,
} from "@framepilot/ai";
import {
  MODULAR_DOCUMENTARY_ENGINE,
  type HostedGenerationIdentitySchema,
} from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { PermanentJobError } from "./worker.ts";

type Assembly = ReturnType<typeof assembleModularDocumentary>;
type Usage = Omit<
  ReturnType<GatewayProvider["summary"]>,
  "model" | "upstream"
> &
  ReturnType<typeof HostedGenerationIdentitySchema.parse>;

function same(left: unknown, right: unknown) {
  const json = (value: unknown) =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  return isDeepStrictEqual(json(left), json(right));
}

// Called by the trusted generation handler only after the scheduler has
// reconciled and sealed its hosted ledger. The scheduler assembly is an
// independent comparison, not the publication source of truth.
export function modularGenerationCompletion(
  service: WorkflowService,
  job: QueueJob,
  expected: Assembly,
  usage?: Usage,
  timeoutRecoveryJournal?: string,
) {
  if (
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.documentaryEngine !==
      MODULAR_DOCUMENTARY_ENGINE
  )
    throw new PermanentJobError("Invalid modular publication job.");
  const selection = job.input.generationSelection;
  // Capture evidence now so callers cannot mutate the authorization summary
  // or expected assembly between validation and transactional publication.
  expected = structuredClone(expected);
  usage = usage === undefined ? undefined : structuredClone(usage);
  const timeoutTotals =
    timeoutRecoveryJournal !== undefined &&
    selection.provider === "vercel-ai-gateway" &&
    process.env.FRAMEPILOT_ENABLE_ACTIVE_MODULAR_TIMEOUT_RECOVERY === "1"
      ? reconcileTimeoutUsage(
          timeoutRecoveryJournal,
          selection.rates,
          selection.budgetNanoUsd,
        )
      : undefined;
  if (
    timeoutRecoveryJournal !== undefined &&
    (!timeoutTotals || !timeoutTotals.unknownRequests)
  )
    throw new PermanentJobError(
      "Recorded timeout publication requires enabled reconciled evidence.",
    );
  if (selection.provider === "vercel-ai-gateway") {
    if (
      !usage ||
      usage.blocked ||
      usage.unknownRequests !== (timeoutTotals?.unknownRequests ?? 0) ||
      (timeoutTotals &&
        (timeoutTotals.requests !== usage.requests ||
          timeoutTotals.reservedNanoUsd !== usage.reservedNanoUsd ||
          timeoutTotals.estimatedNanoUsd !==
            usage.estimatedReportedUsageNanoUsd)) ||
      usage.provider !== selection.provider ||
      usage.model !== selection.model ||
      usage.upstream !== selection.upstream ||
      usage.modelRevision !== "unpinned-upstream" ||
      !same(usage.rates, selection.rates) ||
      usage.budgetNanoUsd !== selection.budgetNanoUsd ||
      !Number.isSafeInteger(usage.requests) ||
      !Number.isSafeInteger(usage.reservedNanoUsd) ||
      !Number.isSafeInteger(usage.estimatedReportedUsageNanoUsd) ||
      usage.estimatedReportedUsageNanoUsd < 0 ||
      usage.reservedNanoUsd <= 0 ||
      usage.estimatedReportedUsageNanoUsd > usage.reservedNanoUsd ||
      usage.reservedNanoUsd > usage.budgetNanoUsd
    )
      throw new PermanentJobError(
        "Modular hosted publication requires reconciled usage.",
      );
  } else if (usage !== undefined) {
    throw new PermanentJobError(
      "Local modular publication cannot contain hosted usage.",
    );
  }

  return service.modularGenerationCompletion(job, (master, episodes) => {
    const plan = validateModularDocumentaryPlan(master);
    if (plan.pacingProfileId !== DOCUMENTARY_PACING_PROFILE.id)
      throw new PermanentJobError("Modular publication pacing changed.");
    const assembled = assembleModularDocumentary(plan, episodes);
    if (!same(assembled, expected))
      throw new PermanentJobError(
        "Database assembly differs from scheduler assembly.",
      );
    if (
      usage &&
      usage.requests - usage.unknownRequests <
        1 + assembled.storyboard.scenes.length * 3
    )
      throw new PermanentJobError("Modular hosted usage is incomplete.");
    const promptVersion =
      MODULAR_DOCUMENTARY_ENGINE + "/" + DOCUMENTARY_PACING_MARKER;
    return {
      storyboard: assembled.storyboard,
      provenance: { model: plan.identity.model, promptVersion },
      result: {
        ...assembled,
        status: "review",
        persistedToProduction: true,
        promptVersion,
        brief: plan.brief,
        generationSelection: selection,
        documentary: {
          pacingProfile: DOCUMENTARY_PACING_PROFILE,
          metricsScope: "accepted-modular-stage-responses",
          outline: plan.outline,
          outlineGeneration: plan.outlineGeneration,
          identity: plan.identity,
        },
        ...(usage ? { hostedUsage: usage } : {}),
        ...(timeoutTotals
          ? {
              activeTimeoutRecovery: {
                policy: "active-job-recorded-timeouts-v1",
                unknownReservedNanoUsd: timeoutTotals.unknownReservedNanoUsd,
                billingReconciled: false,
              },
            }
          : {}),
      },
    };
  });
}
