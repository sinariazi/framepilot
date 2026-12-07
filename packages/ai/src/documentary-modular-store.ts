import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  assembleModularDocumentary,
  generateModularEpisode,
  modularEpisodeInput,
  modularPlanDigest,
  validateModularDocumentaryPlan,
  validateModularEpisodeCheckpoint,
  type ModularDocumentaryPlan,
} from "./documentary-modular.ts";
import {
  openMicroCheckpointStore,
  requirePrivateDirectory,
  sequence,
  syncDirectory,
} from "./documentary-micro-store.ts";
import {
  compileCompletedMicroSection,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import { AiError, type AiProvider } from "./types.ts";

const MAX_EPISODE_ATTEMPTS = 3;
const safeCodes = [
  "INVALID_JSON",
  "SCHEMA_INVALID",
  "GENERATION_FAILED",
] as const;
const OutcomeSchema = z.strictObject({
  status: z.enum(["complete", "retryable", "blocked"]),
  attempt: z.number().int().min(1).max(MAX_EPISODE_ATTEMPTS),
  inputRunId: z.string(),
  stages: z.number().int().min(0).max(24),
  code: z.enum(safeCodes).optional(),
});

function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new AiError("INVALID_REQUEST", message);
}
function readPrivate(path: string) {
  const stat = lstatSync(path);
  requireValid(
    stat.isFile() && !(stat.mode & 0o077) && stat.size <= 2 * 1024 * 1024,
    "Unsafe modular record.",
  );
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}
function writeOnce(dir: string, name: string, value: unknown) {
  const fd = openSync(join(dir, name), "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  syncDirectory(dir);
}

// An incomplete write or unsealed attempt fails closed. Never silently remove
// locks, reset attempts, or treat a corrupt record as a new production.
export function initializeModularProduction(directory: string, value: unknown) {
  const root = requirePrivateDirectory(directory);
  const plan = validateModularDocumentaryPlan(value);
  const manifest = { planDigest: modularPlanDigest(plan), plan };
  if (!readdirSync(root).includes("plan.json")) {
    requireValid(
      readdirSync(root).length === 0,
      "Expected empty modular production directory.",
    );
    writeOnce(root, "plan.json", manifest);
  }
  requireValid(
    JSON.stringify(readPrivate(join(root, "plan.json"))) ===
      JSON.stringify(manifest),
    "Modular production plan changed.",
  );
  return plan;
}

function episodeDirectory(root: string, index: number) {
  const name = "episode-" + String(index + 1).padStart(2, "0");
  if (!readdirSync(root).includes(name)) {
    mkdirSync(join(root, name), { mode: 0o700 });
    syncDirectory(root);
  }
  return requirePrivateDirectory(join(root, name));
}

function inspectAttempts(dir: string, inputRunId: string, stages: number) {
  const names = readdirSync(dir)
    .filter((name) => name.startsWith("attempt-"))
    .sort();
  requireValid(
    names.length % 2 === 0 && names.length <= MAX_EPISODE_ATTEMPTS * 2,
    "Unsealed or invalid episode attempt; inspect retained evidence.",
  );
  let accepted = 0;
  let last: z.infer<typeof OutcomeSchema> | undefined;
  for (let attempt = 1; attempt <= names.length / 2; attempt++) {
    const prefix = "attempt-" + String(attempt).padStart(3, "0");
    const startName = prefix + ".start.json";
    const endName = prefix + ".outcome.json";
    requireValid(
      names.includes(startName) &&
        names.includes(endName) &&
        (!last || last.status === "retryable"),
      "Episode attempt sequence changed.",
    );
    requireValid(
      JSON.stringify(readPrivate(join(dir, startName))) ===
        JSON.stringify({
          attempt,
          inputRunId,
          stages: accepted,
        }),
      "Episode attempt start changed.",
    );
    last = OutcomeSchema.parse(readPrivate(join(dir, endName)));
    requireValid(
      last.attempt === attempt &&
        last.inputRunId === inputRunId &&
        last.stages >= accepted &&
        last.stages <= stages &&
        (last.status === "retryable"
          ? last.code !== undefined
          : last.code === undefined),
      "Episode attempt result changed.",
    );
    accepted = last.stages;
  }
  requireValid(
    accepted === stages,
    "Episode checkpoint differs from sealed attempts.",
  );
  return { attempts: names.length / 2, last };
}

// Private detached local-only implementation. Hosted scheduling must use one
// durable documentary-wide ledger and fenced job ownership; do not enable paid
// continuation by using this store with a fresh Gateway adapter.
export async function runLocalModularEpisode(
  directory: string,
  value: unknown,
  index: number,
  provider: AiProvider,
  options: {
    signal?: AbortSignal;
    onRejected?: Parameters<typeof generateModularEpisode>[3]["onRejected"];
  } = {},
) {
  const plan = initializeModularProduction(directory, value);
  requireValid(
    plan.identity.provider === "ollama",
    "Detached modular scheduling is local-only.",
  );
  const root = requirePrivateDirectory(directory);
  const input = modularEpisodeInput(plan, index);
  const dir = episodeDirectory(root, index);
  const store = openMicroCheckpointStore(dir);
  try {
    let checkpoint = store.load();
    if (checkpoint)
      checkpoint = validateModularEpisodeCheckpoint(plan, index, checkpoint);
    const stages = checkpoint ? sequence(checkpoint) : 0;
    const history = inspectAttempts(dir, input.runId, stages);
    if (history.last?.status === "complete") {
      requireValid(checkpoint, "Completed episode checkpoint missing.");
      compileCompletedMicroSection(checkpoint);
      return {
        status: "complete" as const,
        attempts: history.attempts,
        checkpoint,
      };
    }
    requireValid(
      history.last?.status !== "blocked",
      "Episode blocked; inspect retained evidence.",
    );
    if (history.attempts >= MAX_EPISODE_ATTEMPTS)
      return {
        status: "exhausted" as const,
        attempts: history.attempts,
        checkpoint,
      };
    options.signal?.throwIfAborted();
    const attempt = history.attempts + 1;
    const prefix = "attempt-" + String(attempt).padStart(3, "0");
    writeOnce(dir, prefix + ".start.json", {
      attempt,
      inputRunId: input.runId,
      stages,
    });
    let persisted = stages;
    let persistenceFailed = false;
    try {
      await generateModularEpisode(provider, plan, index, {
        signal: options.signal,
        resume: checkpoint,
        onRejected: options.onRejected,
        onCheckpoint: async (next) => {
          try {
            await store.save(next);
            checkpoint = next;
            persisted = sequence(next);
          } catch (error) {
            persistenceFailed = true;
            throw error;
          }
        },
      });
    } catch (error) {
      // Only normal domain failures can continue. Disk failures, cancellation,
      // transport errors and model identity changes stop the entire invocation.
      const code = safeCodes.find(
        (value) => error instanceof AiError && value === error.code,
      );
      if (persistenceFailed || options.signal?.aborted || !code) {
        // Leave the start record unsealed if persistence is uncertain.
        if (!persistenceFailed)
          writeOnce(dir, prefix + ".outcome.json", {
            status: "blocked",
            attempt,
            inputRunId: input.runId,
            stages: persisted,
          });
        throw error;
      }
      writeOnce(dir, prefix + ".outcome.json", {
        status: "retryable",
        attempt,
        inputRunId: input.runId,
        stages: persisted,
        code,
      });
      return {
        status:
          attempt === MAX_EPISODE_ATTEMPTS
            ? ("exhausted" as const)
            : ("retryable" as const),
        attempts: attempt,
        checkpoint,
      };
    }
    requireValid(
      persisted === input.sceneCount * 3 && checkpoint,
      "Episode persistence incomplete.",
    );
    writeOnce(dir, prefix + ".outcome.json", {
      status: "complete",
      attempt,
      inputRunId: input.runId,
      stages: persisted,
    });
    return { status: "complete" as const, attempts: attempt, checkpoint };
  } finally {
    store.close();
  }
}

export async function runLocalModularDocumentary(
  directory: string,
  value: unknown,
  provider: AiProvider,
  options: {
    signal?: AbortSignal;
    onEpisode?: (event: {
      index: number;
      status: string;
      attempts: number;
    }) => void;
  } = {},
) {
  const plan: ModularDocumentaryPlan = initializeModularProduction(
    directory,
    value,
  );
  requireValid(
    plan.identity.provider === "ollama",
    "Detached modular scheduling is local-only.",
  );
  const completed = new Map<number, MicroSectionCheckpoint>();
  const exhausted = new Set<number>();
  // Each round visits independent episodes. A settled domain failure in one
  // chapter cannot prevent later chapters from completing in the same round.
  for (let round = 0; round < MAX_EPISODE_ATTEMPTS; round++) {
    for (let index = 0; index < plan.outline.sections.length; index++) {
      if (completed.has(index) || exhausted.has(index)) continue;
      options.signal?.throwIfAborted();
      const result = await runLocalModularEpisode(
        directory,
        plan,
        index,
        provider,
        { signal: options.signal },
      );
      options.onEpisode?.({
        index,
        status: result.status,
        attempts: result.attempts,
      });
      if (result.status === "complete") completed.set(index, result.checkpoint);
      else if (result.status === "exhausted") exhausted.add(index);
    }
    if (completed.size + exhausted.size === plan.outline.sections.length) break;
  }
  const completedPositions = [...completed.keys()].sort((a, b) => a - b);
  if (completed.size !== plan.outline.sections.length)
    return {
      status: "incomplete" as const,
      completed: completedPositions,
      exhausted: [...exhausted].sort((a, b) => a - b),
      result: undefined,
    };
  return {
    status: "complete" as const,
    completed: completedPositions,
    exhausted: [],
    result: assembleModularDocumentary(plan, [...completed.values()]),
  };
}
