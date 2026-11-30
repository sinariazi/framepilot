import { z } from "zod";
import {
  CreativeBriefSchema,
  ScriptSchema,
  ScriptWireSchema,
  SceneWireSchema,
  SceneSchema,
  StoryboardSchema,
  type CreativeBrief,
  type Script,
  type Storyboard,
} from "@framepilot/schemas";
import {
  AiError,
  type AiProvider,
  type GenerationRequest,
  type GenerationResult,
} from "./types.ts";
import { PROMPT_VERSION, scriptMessages, visualMessages } from "./prompts.ts";

export const MAX_DRAFT_SECONDS = 120;
import { narrationBudget, estimateNarrationSeconds } from "./pacing.ts";
const MAX_REPAIRS = 1;

const [typography, figure, diagram, line, bar] = SceneWireSchema.options;
const visualScene = z.discriminatedUnion("type", [
  typography.pick({ id: true, type: true, props: true }),
  figure.pick({ id: true, type: true, props: true }),
  diagram.pick({ id: true, type: true, props: true }),
  line.pick({ id: true, type: true, props: true }),
  bar.pick({ id: true, type: true, props: true }),
]);
export const VisualPlanSchema = z.strictObject({
  scenes: z.array(visualScene).min(1).max(8),
});
type VisualPlan = z.infer<typeof VisualPlanSchema>;

export type DraftStage = "script" | "storyboard";
export class DraftGenerationError extends Error {
  readonly stage: DraftStage;
  readonly attempts: number;
  readonly code: string;
  constructor(
    stage: DraftStage,
    attempts: number,
    code: string,
    detail: string,
  ) {
    super(stage + ": " + detail);
    this.name = "DraftGenerationError";
    this.stage = stage;
    this.attempts = attempts;
    this.code = code;
  }
}

export interface DraftOptions {
  model?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  onStage?: (stage: DraftStage) => void;
}
export interface StageResult<T> {
  data: T;
  model: string;
  metrics: GenerationResult<unknown>["metrics"];
  attempts: number;
}
export interface CreativeDraft {
  promptVersion: string;
  status: "review";
  brief: CreativeBrief;
  script: Script;
  storyboard: Storyboard;
  estimatedNarrationSec: number;
  generation: {
    script: Omit<StageResult<Script>, "data">;
    storyboard: Omit<StageResult<Storyboard>, "data">;
  };
}

function checkedBrief(input: unknown): CreativeBrief {
  const result = CreativeBriefSchema.safeParse(input);
  if (!result.success)
    throw new AiError(
      "INVALID_REQUEST",
      "Creative brief is invalid (" +
        result.error.issues.length +
        " issue(s)).",
    );
  if (result.data.targetDurationSec > MAX_DRAFT_SECONDS)
    throw new AiError(
      "INVALID_REQUEST",
      "Initial generation supports up to 120 seconds; longer videos require future section-based generation.",
    );
  if (!result.data.topic.trim() || !result.data.audience.trim())
    throw new AiError(
      "INVALID_REQUEST",
      "Topic and audience must not be blank.",
    );
  return result.data;
}

export function segmentCount(duration: number): number {
  return Math.max(2, Math.min(8, Math.round(duration / 10)));
}

export function wordCount(text: string, language: string): number {
  let segmenter: Intl.Segmenter;
  try {
    segmenter = new Intl.Segmenter(language, { granularity: "word" });
  } catch {
    segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  }
  return Array.from(segmenter.segment(text)).filter((part) => part.isWordLike)
    .length;
}

function checkScript(
  value: unknown,
  brief: CreativeBrief,
  enforceBudget = true,
): Script {
  const parsed = ScriptSchema.safeParse(value);
  if (!parsed.success)
    throw new AiError(
      "SCHEMA_INVALID",
      "Script must satisfy the versioned script contract with unique IDs.",
    );
  const script = parsed.data;
  if (script.language.toLowerCase() !== brief.language.toLowerCase())
    throw new AiError(
      "SCHEMA_INVALID",
      "Script language must match the brief.",
    );
  if (script.segments.length !== segmentCount(brief.targetDurationSec))
    throw new AiError(
      "SCHEMA_INVALID",
      "Script must contain the requested number of segments.",
    );
  const counts = script.segments.map((segment) =>
    wordCount(segment.narration, brief.language),
  );
  if (
    !script.title.trim() ||
    script.segments.some((segment) => !segment.heading.trim()) ||
    counts.some((count) => count < 1)
  )
    throw new AiError(
      "SCHEMA_INVALID",
      "Every segment requires nonblank heading and spoken narration.",
    );
  const total = counts.reduce((sum, count) => sum + count, 0);
  const budget = narrationBudget(brief.targetDurationSec, brief.language);
  if (enforceBudget && (total < budget.minWords || total > budget.maxWords))
    throw new AiError(
      "SCHEMA_INVALID",
      "Narration must contain approximately " +
        budget.targetWords +
        " words total (allowed " +
        budget.minWords +
        "–" +
        budget.maxWords +
        "). Rewrite concisely or expand naturally; preserve the key message.",
    );
  return script;
}

// Allocate integer tenths of seconds, with a one-second minimum for each scene.
// Final measured audio will replace these estimates in the timeline compiler.
export function allocateDurations(
  script: Script,
  brief: CreativeBrief,
): number[] {
  const weights = script.segments.map((segment) =>
    Math.max(1, wordCount(segment.narration, brief.language)),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const remaining = brief.targetDurationSec * 10 - weights.length * 10;
  let cumulative = 0;
  let assigned = 0;
  return weights.map((weight, index) => {
    cumulative += weight;
    const next =
      index === weights.length - 1
        ? remaining
        : Math.round((remaining * cumulative) / total);
    const duration = (10 + next - assigned) / 10;
    assigned = next;
    return duration;
  });
}

function buildStoryboard(
  plan: unknown,
  script: Script,
  brief: CreativeBrief,
): Storyboard {
  const parsed = VisualPlanSchema.safeParse(plan);
  if (!parsed.success)
    throw new AiError(
      "SCHEMA_INVALID",
      "Visual plan must use supported scene types and properties.",
    );
  const scenes = parsed.data.scenes;
  if (
    scenes.length !== script.segments.length ||
    scenes.some((scene, index) => scene.id !== script.segments[index]?.id)
  )
    throw new AiError(
      "SCHEMA_INVALID",
      "Return exactly one visual per script segment, with the same IDs and order.",
    );
  const durations = allocateDurations(script, brief);
  const resolved = scenes.map((scene, index) => {
    const full = {
      ...scene,
      narration: script.segments[index]!.narration,
      estimatedDurationSec: durations[index]!,
    };
    const validated = SceneSchema.safeParse(full);
    if (!validated.success)
      throw new AiError(
        "SCHEMA_INVALID",
        "Visual plan has invalid scene properties at position " +
          (index + 1) +
          ". Check diagram edges, chart labels and animation type.",
      );
    return validated.data;
  });
  const storyboard = StoryboardSchema.safeParse({
    schemaVersion: 1,
    title: script.title,
    format: brief.format,
    themeId: brief.themeId,
    scenes: resolved,
  });
  if (!storyboard.success)
    throw new AiError(
      "SCHEMA_INVALID",
      "Storyboard violates the versioned scene contract.",
    );
  return storyboard.data;
}

async function runStage<T, R>(
  provider: AiProvider,
  stage: DraftStage,
  options: DraftOptions,
  request: (repair?: string) => GenerationRequest<T>,
  validate: (data: T) => R,
): Promise<StageResult<R>> {
  let repair: string | undefined;
  options.onStage?.(stage);
  for (let attempt = 1; attempt <= MAX_REPAIRS + 1; attempt++) {
    if (options.signal?.aborted)
      throw new DraftGenerationError(
        stage,
        attempt - 1,
        "ABORTED",
        "Generation cancelled.",
      );
    try {
      const result = await provider.generate({
        ...request(repair),
        model: options.model,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        maxAttempts: 1,
        keepAlive: 0,
      });
      if (options.signal?.aborted)
        throw new AiError("ABORTED", "Generation cancelled.");
      return {
        data: validate(result.data),
        model: result.model,
        metrics: result.metrics,
        attempts: attempt,
      };
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      if (
        attempt <= MAX_REPAIRS &&
        (error.code === "INVALID_JSON" || error.code === "SCHEMA_INVALID")
      ) {
        // Feedback contains only application-controlled messages, never the rejected model payload.
        repair = error.message;
        continue;
      }
      throw new DraftGenerationError(stage, attempt, error.code, error.message);
    }
  }
  throw new DraftGenerationError(
    stage,
    MAX_REPAIRS + 1,
    "GENERATION_FAILED",
    "Repair limit reached.",
  );
}

export async function generateScript(
  provider: AiProvider,
  input: unknown,
  options: DraftOptions = {},
): Promise<StageResult<Script>> {
  const brief = checkedBrief(input);
  const count = segmentCount(brief.targetDurationSec);
  const wire = ScriptWireSchema.extend({
    segments: ScriptWireSchema.shape.segments.length(count),
  });
  const schema = z.toJSONSchema(wire, { target: "draft-2020-12" });
  return runStage(
    provider,
    "script",
    options,
    (repair): GenerationRequest<Script> => ({
      messages: scriptMessages(
        brief,
        count,
        narrationBudget(brief.targetDurationSec, brief.language),
        schema,
        repair,
      ),
      jsonSchema: schema,
      validator: ScriptSchema,
      maxTokens: 2048,
      temperature: 0.2,
    }),
    (data) => checkScript(data, brief),
  );
}

export async function generateStoryboard(
  provider: AiProvider,
  input: unknown,
  scriptInput: unknown,
  options: DraftOptions = {},
): Promise<StageResult<Storyboard>> {
  const brief = checkedBrief(input);
  const script = checkScript(scriptInput, brief, false);
  const wire = VisualPlanSchema.extend({
    scenes: VisualPlanSchema.shape.scenes.length(script.segments.length),
  });
  const schema = z.toJSONSchema(wire, { target: "draft-2020-12" });
  return runStage(
    provider,
    "storyboard",
    options,
    (repair): GenerationRequest<VisualPlan> => ({
      messages: visualMessages(brief, script, schema, repair),
      jsonSchema: schema,
      validator: wire,
      maxTokens: 2048,
      temperature: 0.2,
    }),
    (data) => buildStoryboard(data, script, brief),
  );
}

export async function generateDraft(
  provider: AiProvider,
  input: unknown,
  options: DraftOptions = {},
): Promise<CreativeDraft> {
  const brief = checkedBrief(input);
  const { data: script, ...scriptGeneration } = await generateScript(
    provider,
    brief,
    options,
  );
  const { data: storyboard, ...storyboardGeneration } =
    await generateStoryboard(provider, brief, script, options);
  return {
    promptVersion: PROMPT_VERSION,
    status: "review",
    brief,
    script,
    storyboard,
    estimatedNarrationSec: estimateNarrationSeconds(
      script.segments.reduce(
        (sum, segment) => sum + wordCount(segment.narration, brief.language),
        0,
      ),
      brief.language,
    ),
    generation: { script: scriptGeneration, storyboard: storyboardGeneration },
  };
}
