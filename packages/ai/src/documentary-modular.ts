import { createHash } from "node:crypto";
import { z } from "zod";
import {
  MODULAR_DOCUMENTARY_ENGINE,
  ScriptSchema,
  StoryboardSchema,
} from "@framepilot/schemas";
import {
  documentarySectionDurations,
  generateMicroDocumentaryOutline,
  MicroDocumentaryCheckpointSchema,
} from "./documentary.ts";
import {
  compileCompletedMicroSection,
  generateMicroSection,
  MicroSectionCheckpointSchema,
  MicroSectionInputSchema,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import { requireExtension, sequence } from "./documentary-micro-store.ts";
import { validateDocumentaryVisuals } from "./documentary-visual-policy.ts";
import { segmentCount } from "./generation.ts";
import { AiError, type AiProvider } from "./types.ts";

export const MODULAR_DOCUMENTARY_POLICY = MODULAR_DOCUMENTARY_ENGINE;
export const ModularDocumentaryPlanSchema =
  MicroDocumentaryCheckpointSchema.pick({
    brief: true,
    identity: true,
    runId: true,
    outline: true,
    outlineGeneration: true,
    pacingProfileId: true,
  }).extend({
    policy: z.literal(MODULAR_DOCUMENTARY_POLICY),
    outlineSourceRunId: MicroSectionInputSchema.shape.runId,
  });
export type ModularDocumentaryPlan = z.infer<
  typeof ModularDocumentaryPlanSchema
>;

const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);
const normalize = (value: string) =>
  value.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new AiError("INVALID_REQUEST", message);
}
export function validateModularDocumentaryPlan(
  value: unknown,
): ModularDocumentaryPlan {
  const plan = ModularDocumentaryPlanSchema.parse(value);
  const count = documentarySectionDurations(
    plan.brief.targetDurationSec,
  ).length;
  requireValid(
    plan.outline.sections.length === count &&
      new Set(
        plan.outline.sections.map((section) => normalize(section.heading)),
      ).size === count &&
      new Set(
        plan.outline.sections.map((section) => normalize(section.objective)),
      ).size === count &&
      plan.outlineGeneration.model === plan.identity.model &&
      plan.brief.topic.trim() &&
      plan.brief.audience.trim() &&
      ["en", "en-us"].includes(plan.brief.language.toLowerCase()),
    "Invalid modular documentary plan.",
  );
  return plan;
}

// Explicitly reuse an accepted outline, never silently migrate its scene
// checkpoints. Old run and new production identity remain distinguishable.
export function modularPlanFromOutline(
  value: unknown,
  runId: string,
): ModularDocumentaryPlan {
  const source = MicroDocumentaryCheckpointSchema.parse(value);
  return validateModularDocumentaryPlan({
    policy: MODULAR_DOCUMENTARY_POLICY,
    brief: source.brief,
    identity: source.identity,
    runId,
    outlineSourceRunId: source.runId,
    outline: source.outline,
    outlineGeneration: source.outlineGeneration,
    pacingProfileId: source.pacingProfileId,
  });
}
export async function planModularDocumentary(
  provider: AiProvider,
  brief: unknown,
  options: Parameters<typeof generateMicroDocumentaryOutline>[2],
) {
  return modularPlanFromOutline(
    await generateMicroDocumentaryOutline(provider, brief, options),
    options.runId,
  );
}

export function modularPlanDigest(value: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(validateModularDocumentaryPlan(value)))
    .digest("hex");
}

// Position is zero-based. Inputs depend only on the frozen plan, not on
// other episodes' success, failure, narration, completion order or timing.
export function modularEpisodeInput(value: unknown, index: number) {
  const plan = validateModularDocumentaryPlan(value);
  const durations = documentarySectionDurations(plan.brief.targetDurationSec);
  requireValid(
    Number.isInteger(index) && index >= 0 && index < durations.length,
    "Invalid episode position.",
  );
  const targetDurationSec = durations[index]!;
  return MicroSectionInputSchema.parse({
    brief: { ...plan.brief, targetDurationSec },
    sectionIndex: index,
    sectionCount: durations.length,
    section: plan.outline.sections[index]!,
    thesis: plan.outline.thesis,
    nextSection: plan.outline.sections[index + 1],
    episodeContinuity: {
      position:
        index === 0
          ? "opening"
          : index === durations.length - 1
            ? "closing"
            : "continuation",
      terminology: plan.outline.terminology,
      previousObjective: plan.outline.sections[index - 1]?.objective,
    },
    priorHeadings: [],
    priorNarrations: [],
    sceneCount: segmentCount(targetDurationSec),
    pacingProfileId: plan.pacingProfileId,
    identity: plan.identity,
    runId:
      "episode-" +
      modularPlanDigest(plan) +
      "-" +
      String(index + 1).padStart(2, "0"),
  });
}

export function validateModularEpisodeCheckpoint(
  plan: unknown,
  index: number,
  value: unknown,
) {
  const input = modularEpisodeInput(plan, index);
  const checkpoint = MicroSectionCheckpointSchema.parse(value);
  requireValid(
    same(input, checkpoint.input) &&
      checkpoint.plan.every(
        (item) =>
          item.model === input.identity.model &&
          item.planningSource === "role-guided-v1" &&
          item.headingSource === "objective-derived",
      ) &&
      checkpoint.scenes.every(
        (scene) =>
          scene.narration.model === input.identity.model &&
          scene.narration.pacingPolicy === "adaptive-section-v1" &&
          (!scene.visual || scene.visual.model === input.identity.model),
      ),
    "Episode checkpoint binding or generation policy changed.",
  );
  sequence(checkpoint);
  return checkpoint;
}
export function validateModularEpisodeTransition(
  plan: unknown,
  index: number,
  previous: unknown,
  next: unknown,
) {
  const checkpoint = validateModularEpisodeCheckpoint(plan, index, next);
  if (previous === undefined)
    requireValid(
      sequence(checkpoint) === 1,
      "First episode checkpoint must contain one accepted objective.",
    );
  else
    requireExtension(
      validateModularEpisodeCheckpoint(plan, index, previous),
      checkpoint,
    );
  return checkpoint;
}

// A single episode operation, not a payment authorization or queue lease.
// The caller owns durable attempt accounting and the shared hosted cap.
// No fallback, cross-model resume or implicit extra job attempts.
export async function generateModularEpisode(
  provider: AiProvider,
  plan: unknown,
  index: number,
  options: {
    signal?: AbortSignal;
    resume?: unknown;
    onCheckpoint: (checkpoint: MicroSectionCheckpoint) => Promise<void>;
    onRejected?: Parameters<typeof generateMicroSection>[2]["onRejected"];
  },
) {
  const input = modularEpisodeInput(plan, index);
  let previous =
    options.resume === undefined
      ? undefined
      : validateModularEpisodeCheckpoint(plan, index, options.resume);
  const result = await generateMicroSection(provider, input, {
    signal: options.signal,
    resume: previous,
    guidedPlanning: true,
    adaptiveNarration: true,
    repairHeadingCollisions: true,
    onRejected: options.onRejected,
    onCheckpoint: async (checkpoint) => {
      const next = validateModularEpisodeTransition(
        plan,
        index,
        previous,
        checkpoint,
      );
      await options.onCheckpoint(structuredClone(next));
      previous = structuredClone(next);
    },
  });
  const compiled = compileCompletedMicroSection(result.checkpoint);
  requireValid(
    same(compiled.script, result.script) &&
      same(compiled.storyboard, result.storyboard),
    "Deterministic episode replay differs.",
  );
  validateDocumentaryVisuals(compiled.storyboard);
  return {
    ...result,
    ...compiled,
    episodeIndex: index,
    planDigest: modularPlanDigest(plan),
  };
}

// Recompile only immutable, complete episode checkpoints. No AI, no
// additional narration, no guessed timing and no dependency on finish order.
// Rendering uses the existing media/timeline pipeline after assembly.
export function assembleModularDocumentary(
  value: unknown,
  episodes: readonly unknown[],
) {
  const plan = validateModularDocumentaryPlan(value);
  const durations = documentarySectionDurations(plan.brief.targetDurationSec);
  requireValid(
    episodes.length === durations.length,
    "All episodes must be complete before assembly.",
  );
  const checkpoints = new Map<number, MicroSectionCheckpoint>();
  for (const raw of episodes) {
    const index = MicroSectionCheckpointSchema.parse(raw).input.sectionIndex;
    requireValid(!checkpoints.has(index), "Duplicate episode position.");
    checkpoints.set(index, validateModularEpisodeCheckpoint(plan, index, raw));
  }
  const seenNarrations = new Set<string>();
  const earlierHeadings: Set<string>[] = [];
  const compiled = durations.map((duration, index) => {
    const checkpoint = checkpoints.get(index);
    requireValid(checkpoint, "Missing episode.");
    const result = compileCompletedMicroSection(checkpoint);
    validateDocumentaryVisuals(result.storyboard);
    requireValid(
      Math.round(
        result.storyboard.scenes.reduce(
          (sum, scene) => sum + scene.estimatedDurationSec,
          0,
        ) * 10,
      ) ===
        duration * 10,
      "Episode planned duration changed.",
    );
    const headings = new Set(
      result.script.segments.map((segment) => normalize(segment.heading)),
    );
    for (const earlier of earlierHeadings)
      if (
        [...headings].filter((heading) => earlier.has(heading)).length >=
        Math.ceil(result.script.segments.length / 2)
      )
        throw new AiError(
          "SCHEMA_INVALID",
          "Episode " + (index + 1) + " repeats earlier scene headings.",
        );
    earlierHeadings.push(headings);
    for (const segment of result.script.segments) {
      const text = normalize(segment.narration);
      if (seenNarrations.has(text))
        throw new AiError(
          "SCHEMA_INVALID",
          "Episode " + (index + 1) + " repeats earlier narration.",
        );
      seenNarrations.add(text);
    }
    return result;
  });
  const sceneId = (episode: number, scene: number) =>
    "episode-" +
    String(episode + 1).padStart(2, "0") +
    "-scene-" +
    String(scene + 1).padStart(2, "0");
  const script = ScriptSchema.parse({
    schemaVersion: 1,
    title: plan.outline.title,
    language: plan.brief.language,
    segments: compiled.flatMap(({ script }, episode) =>
      script.segments.map((segment, scene) => ({
        ...segment,
        id: sceneId(episode, scene),
      })),
    ),
  });
  const storyboard = StoryboardSchema.parse({
    schemaVersion: 1,
    title: plan.outline.title,
    format: plan.brief.format,
    themeId: plan.brief.themeId,
    scenes: compiled.flatMap(({ storyboard }, episode) =>
      storyboard.scenes.map((item, scene) => ({
        ...item,
        id: sceneId(episode, scene),
      })),
    ),
  });
  validateDocumentaryVisuals(storyboard);
  requireValid(
    script.segments.length === storyboard.scenes.length &&
      Math.round(
        storyboard.scenes.reduce(
          (sum, scene) => sum + scene.estimatedDurationSec,
          0,
        ) * 10,
      ) ===
        plan.brief.targetDurationSec * 10,
    "Modular assembly duration or scene count differs.",
  );
  return {
    policy: MODULAR_DOCUMENTARY_POLICY,
    planDigest: modularPlanDigest(plan),
    script,
    storyboard,
    episodes: compiled.map(({ storyboard }, index) => ({
      index,
      heading: plan.outline.sections[index]!.heading,
      targetDurationSec: durations[index]!,
      sceneIds: storyboard.scenes.map((_, scene) => sceneId(index, scene)),
    })),
    editorialApproval: false as const,
    measuredAudioCertified: false as const,
    persistedToProduction: false as const,
  };
}
