import { isDeepStrictEqual } from "node:util";
import {
  validateModularDocumentaryPlan,
  validateModularEpisodeCheckpoint,
  validateModularEpisodeTransition,
  type ModularApplicationPersistence,
  type ModularDocumentaryPlan,
} from "@framepilot/ai";
import { MODULAR_DOCUMENTARY_ENGINE } from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { PermanentJobError } from "./worker.ts";

// JSONB changes object key order and omits undefined optional properties.
function same(left: unknown, right: unknown) {
  const json = (value: unknown) =>
    value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  return isDeepStrictEqual(json(left), json(right));
}

// The application is the authoritative store for accepted content. The
// scheduler's private files retain the independent paid-usage evidence.
// Neither store can silently reconstruct or replace the other on mismatch.
export function modularGenerationPersistence(
  service: WorkflowService,
  job: QueueJob,
): ModularApplicationPersistence {
  if (
    job.input.kind !== "generate-storyboard" ||
    job.input.generationSelection?.documentaryEngine !==
      MODULAR_DOCUMENTARY_ENGINE
  )
    throw new PermanentJobError("Invalid modular application job.");
  const input = job.input;
  const selection = input.generationSelection!;
  function checkedPlan(value: unknown): ModularDocumentaryPlan {
    const plan = validateModularDocumentaryPlan(value);
    if (
      plan.runId !== job.id ||
      plan.outlineSourceRunId !== job.id ||
      !same(plan.brief, input.brief) ||
      plan.identity.provider !== selection.provider ||
      plan.pacingProfileId !== input.pacingProfileId ||
      (selection.provider === "vercel-ai-gateway" &&
        (plan.identity.provider !== "vercel-ai-gateway" ||
          plan.identity.model !== selection.model ||
          plan.identity.upstream !== selection.upstream))
    )
      throw new PermanentJobError("Modular application plan binding changed.");
    return plan;
  }
  async function verifyPlan(plan: ModularDocumentaryPlan | undefined) {
    const saved = await service.readModularProgress(job);
    if (plan === undefined) {
      if (saved.plan !== undefined || saved.checkpoints.length)
        throw new PermanentJobError(
          "Existing application evidence has no matching filesystem plan.",
        );
    } else if (
      !same(checkedPlan(saved.plan), checkedPlan(plan)) ||
      saved.checkpoints.some(
        (entry) => entry.index >= plan.outline.sections.length,
      )
    ) {
      throw new PermanentJobError(
        "Filesystem plan differs from application plan.",
      );
    }
  }
  return {
    verifyPlan,
    async plan(value, resumed) {
      const plan = checkedPlan(value);
      if (resumed) await verifyPlan(plan);
      else await service.saveModularPlan(job, plan);
    },
    async verifyEpisode(value, index, checkpoint) {
      const plan = checkedPlan(value);
      const saved = await service.readModularProgress(job);
      if (!same(checkedPlan(saved.plan), plan))
        throw new PermanentJobError("Application plan changed.");
      const prior = saved.checkpoints.find((entry) => entry.index === index);
      const retained = prior
        ? validateModularEpisodeCheckpoint(plan, index, prior.payload)
        : undefined;
      if (!same(retained, checkpoint))
        throw new PermanentJobError(
          "Filesystem episode differs from application checkpoint.",
        );
    },
    async checkpoint(value, index, previous, next) {
      const plan = checkedPlan(value);
      const accepted = validateModularEpisodeTransition(
        plan,
        index,
        previous,
        next,
      );
      await service.saveModularEpisodeCheckpoint(
        job,
        plan,
        index,
        previous,
        accepted,
      );
    },
  };
}
