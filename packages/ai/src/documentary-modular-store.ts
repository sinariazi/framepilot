import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  CreativeBriefSchema,
  HOSTED_MODEL_CATALOG,
  isApprovedHostedModel,
  type ApprovedHostedModel,
} from "@framepilot/schemas";
import { documentarySectionDurations } from "./documentary.ts";
import {
  assembleModularDocumentary,
  generateModularEpisode,
  modularEpisodeInput,
  modularPlanDigest,
  planModularDocumentary,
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
  MicroSectionInputSchema,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import { AiError, type AiProvider } from "./types.ts";
import { GatewayProvider, type GatewayOptions } from "./gateway.ts";
import {
  reconcileMicroUsage,
  reconcileTimeoutUsage,
} from "./documentary-micro-usage.ts";

export type ModularExecutionFencePhase =
  | "preflight"
  | "authorization"
  | "session-start"
  | "episode-start"
  | "plan-persist"
  | "transmit"
  | "checkpoint"
  | "episode-outcome"
  | "session-seal";

type ExecutionFence = (phase: ModularExecutionFencePhase) => Promise<void>;

// Application-owned durable persistence. These callbacks are awaited before
// any later inference; failure leaves the filesystem journal unsealed.
export interface ModularApplicationPersistence {
  verifyPlan(plan: ModularDocumentaryPlan | undefined): Promise<void>;
  plan(plan: ModularDocumentaryPlan, resumed: boolean): Promise<void>;
  verifyEpisode(
    plan: ModularDocumentaryPlan,
    index: number,
    checkpoint: MicroSectionCheckpoint | undefined,
  ): Promise<void>;
  checkpoint(
    plan: ModularDocumentaryPlan,
    index: number,
    previous: MicroSectionCheckpoint | undefined,
    next: MicroSectionCheckpoint,
  ): Promise<void>;
}

// A lost application lease is never a repairable model-domain failure.
// Detached callers may omit this seam; a Worker integration must supply
// its real lease/edit-version check, not a local in-memory predicate.
async function assertExecutionFence(
  fence: ExecutionFence | undefined,
  phase: ModularExecutionFencePhase,
) {
  try {
    await fence?.(phase);
  } catch {
    throw new AiError("INVALID_REQUEST", "Modular execution fence rejected.");
  }
}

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
  code: z.enum([...safeCodes, "TIMEOUT"]).optional(),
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

function inspectAttempts(
  dir: string,
  inputRunId: string,
  stages: number,
  allowTimeout = false,
) {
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
        (allowTimeout || last.code !== "TIMEOUT") &&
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

// Internal episode runner. Hosted access is possible only through the
// documentary-wide writer lock and usage ledger below.
async function runModularEpisode(
  directory: string,
  value: unknown,
  index: number,
  provider: AiProvider,
  options: {
    signal?: AbortSignal;
    onRejected?: Parameters<typeof generateModularEpisode>[3]["onRejected"];
    mayRetry?: () => boolean;
    mayRecoverTimeout?: () => boolean;
    executionFence?: ExecutionFence;
    persistence?: ModularApplicationPersistence;
  } = {},
) {
  const plan = initializeModularProduction(directory, value);
  const root = requirePrivateDirectory(directory);
  const input = modularEpisodeInput(plan, index);
  const dir = episodeDirectory(root, index);
  const store = openMicroCheckpointStore(dir);
  try {
    let checkpoint = store.load();
    if (checkpoint)
      checkpoint = validateModularEpisodeCheckpoint(plan, index, checkpoint);
    const stages = checkpoint ? sequence(checkpoint) : 0;
    const history = inspectAttempts(
      dir,
      input.runId,
      stages,
      Boolean(options.mayRecoverTimeout),
    );
    await options.persistence?.verifyEpisode(plan, index, checkpoint);
    options.signal?.throwIfAborted();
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
    await assertExecutionFence(options.executionFence, "episode-start");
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
            await assertExecutionFence(options.executionFence, "checkpoint");
            options.signal?.throwIfAborted();
            await store.save(next);
            await options.persistence?.checkpoint(
              plan,
              index,
              checkpoint,
              next,
            );
            options.signal?.throwIfAborted();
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
      const timeout =
        !persistenceFailed &&
        !options.signal?.aborted &&
        error instanceof AiError &&
        error.code === "TIMEOUT" &&
        options.mayRecoverTimeout?.() === true;
      const code = timeout
        ? "TIMEOUT"
        : safeCodes.find(
            (value) => error instanceof AiError && value === error.code,
          );
      if (
        persistenceFailed ||
        options.signal?.aborted ||
        !code ||
        (!timeout && options.mayRetry && !options.mayRetry())
      ) {
        // Leave the start record unsealed if persistence is uncertain.
        if (!persistenceFailed) {
          await assertExecutionFence(options.executionFence, "episode-outcome");
          writeOnce(dir, prefix + ".outcome.json", {
            status: "blocked",
            attempt,
            inputRunId: input.runId,
            stages: persisted,
          });
        }
        throw error;
      }
      await assertExecutionFence(options.executionFence, "episode-outcome");
      options.signal?.throwIfAborted();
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
    await assertExecutionFence(options.executionFence, "episode-outcome");
    options.signal?.throwIfAborted();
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
  const plan = validateModularDocumentaryPlan(value);
  requireValid(
    plan.identity.provider === "ollama",
    "Detached local scheduling is local-only.",
  );
  return runModularEpisode(directory, plan, index, provider, {
    signal: options.signal,
    onRejected: options.onRejected,
  });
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

const MAX_HOSTED_SESSIONS = 30;
const MAX_JOURNAL_BYTES = 2 * 1024 * 1024;
const hash = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const same = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right);

function episodeInventory(root: string, includePlan = false) {
  const result: Record<string, string> = {};
  if (includePlan && readdirSync(root).includes("plan.json")) {
    const path = join(root, "plan.json");
    readPrivate(path);
    result["plan.json"] = hash(readFileSync(path));
  }
  for (const name of readdirSync(root)
    .sort()
    .filter((name) => name.startsWith("episode-"))) {
    requireValid(
      /^episode-(?:0[1-9]|10)$/.test(name),
      "Unexpected episode directory.",
    );
    const dir = requirePrivateDirectory(join(root, name));
    for (const file of readdirSync(dir).sort()) {
      requireValid(
        /^(?:checkpoint-\d{3}|attempt-\d{3}\.(?:start|outcome))\.json$/.test(
          file,
        ),
        "Unsealed or unexpected episode evidence.",
      );
      const path = join(dir, file);
      readPrivate(path);
      result[name + "/" + file] = hash(readFileSync(path));
    }
  }
  return result;
}

function readJournal(path: string) {
  const info = lstatSync(path);
  requireValid(
    info.isFile() && !(info.mode & 0o077) && info.size <= MAX_JOURNAL_BYTES,
    "Unsafe hosted modular usage journal.",
  );
  return readFileSync(path, "utf8");
}

const totalsFor = (
  raw: string,
  rates: GatewayOptions["rates"],
  budget: number,
) =>
  raw
    ? reconcileMicroUsage(raw, rates, budget)
    : { requests: 0, reservedNanoUsd: 0, estimatedNanoUsd: 0 };

type HostedOptions = Pick<
  GatewayOptions<ApprovedHostedModel>,
  | "authorized"
  | "apiKey"
  | "model"
  | "rates"
  | "budgetNanoUsd"
  | "timeoutMs"
  | "fetchImpl"
> & {
  signal?: AbortSignal;
  // Optional explicit subset, one attempt per listed episode in this call.
  // By default complete as many chapters as possible, in bounded rounds.
  episodeIndices?: readonly number[];
  // Active fresh Worker only; never reopen a prior process/session.
  recoverRecordedTimeouts?: boolean;
  // Optional application-owned lease/edit-version fence. This seam does
  // not persist a job binding or replace transactional DB fencing.
  executionFence?: ExecutionFence;
  persistence?: ModularApplicationPersistence;
  onEpisode?: (event: {
    index: number;
    status: string;
    attempts: number;
  }) => void;
};

const FreshHostedPlanRequestSchema = z.strictObject({
  brief: CreativeBriefSchema,
  runId: MicroSectionInputSchema.shape.runId,
});
type FreshHostedPlanRequest = z.infer<typeof FreshHostedPlanRequestSchema>;
// Detached hosted production of a previously frozen outline. One original
// cap across every episode, attempt and normally sealed invocation. All
// requests are serialized. An interrupted/unsettled invocation cannot reopen
// automatically. Application queue/DB integration is deliberately separate.
export async function runHostedModularDocumentary(
  directory: string,
  value: unknown,
  options: HostedOptions,
) {
  return executeHostedModular(
    directory,
    { plan: validateModularDocumentaryPlan(value) },
    options,
  );
}

// Fresh production includes the outline in the same reservation ledger,
// request sequence and immutable authorization as the episode requests.
export async function runFreshHostedModularDocumentary(
  directory: string,
  request: FreshHostedPlanRequest,
  options: HostedOptions,
) {
  return executeHostedModular(
    directory,
    {
      fresh: FreshHostedPlanRequestSchema.parse(request),
    },
    options,
  );
}

async function executeHostedModular(
  directory: string,
  source:
    | { plan: ModularDocumentaryPlan; fresh?: never }
    | { fresh: FreshHostedPlanRequest; plan?: never },
  options: HostedOptions,
) {
  let plan = source.plan;
  const fresh = source.fresh;
  const { model } = options;
  requireValid(
    isApprovedHostedModel(model),
    "An approved model is required for hosted modular production.",
  );
  const hostedIdentity = {
    provider: "vercel-ai-gateway",
    model,
    upstream: HOSTED_MODEL_CATALOG[model].upstream,
    modelRevision: "unpinned-upstream",
  } as const;
  requireValid(
    (fresh || same(plan?.identity, hostedIdentity)) &&
      options.authorized === true,
    "Hosted modular production requires explicit authorization for the exact plan identity.",
  );
  requireValid(
    !options.persistence || fresh,
    "Application persistence requires a fresh job-bound plan.",
  );
  const recover = options.recoverRecordedTimeouts === true;
  requireValid(
    !recover ||
      (fresh &&
        options.executionFence &&
        options.persistence &&
        !options.episodeIndices),
    "Recorded timeout recovery requires the active fresh application job.",
  );
  await assertExecutionFence(options.executionFence, "preflight");
  options.signal?.throwIfAborted();
  const root = requirePrivateDirectory(directory);
  if (plan) initializeModularProduction(root, plan);
  const lock = join(root, "hosted-writer.lock");
  const lockFd = openSync(lock, "wx", 0o600);
  try {
    const brief = fresh?.brief ?? plan!.brief;
    const count = documentarySectionDurations(brief.targetDurationSec).length;
    requireValid(
      brief.topic.trim() &&
        brief.audience.trim() &&
        ["en", "en-us"].includes(brief.language.toLowerCase()),
      "Invalid hosted modular brief.",
    );
    const indices = options.episodeIndices
      ? [...options.episodeIndices]
      : Array.from({ length: count }, (_, i) => i);
    requireValid(
      indices.length > 0 && new Set(indices).size === indices.length,
      "Invalid hosted episode selection.",
    );
    for (const index of indices)
      requireValid(
        Number.isInteger(index) && index >= 0 && index < count,
        "Invalid hosted episode position.",
      );
    const binding = {
      ...(fresh
        ? {
            policy: "modular-hosted-fresh-ledger-v1",
            request: fresh,
            identity: hostedIdentity,
          }
        : {
            policy: "modular-hosted-ledger-v1",
            planDigest: modularPlanDigest(plan!),
          }),
      ...(recover
        ? { timeoutRecovery: "active-job-recorded-timeouts-v1" }
        : {}),
      model,
      rates: { ...options.rates },
      budgetNanoUsd: options.budgetNanoUsd,
      authorized: true as const,
    };
    const providerOptions = {
      authorized: binding.authorized,
      apiKey: options.apiKey,
      model: binding.model,
      rates: binding.rates,
      budgetNanoUsd: binding.budgetNanoUsd,
      timeoutMs: options.timeoutMs,
    } as const;
    // Validate credentials, rates and cap before creating spending history.
    // This probe cannot transmit: it has no generate call.
    new GatewayProvider({
      ...providerOptions,
      recordUsage: () => {
        throw Error("Unexpected inference");
      },
    });
    await assertExecutionFence(options.executionFence, "authorization");
    options.signal?.throwIfAborted();
    const authorization = "hosted-authorization.json";
    if (!readdirSync(root).includes(authorization)) {
      requireValid(
        readdirSync(root).sort().join(",") ===
          (fresh ? "hosted-writer.lock" : "hosted-writer.lock,plan.json"),
        "Existing evidence without hosted authorization.",
      );
      writeOnce(root, authorization, binding);
    }
    requireValid(
      same(readPrivate(join(root, authorization)), binding),
      "Hosted modular authorization changed; no budget reset.",
    );
    const names = readdirSync(root)
      .filter((name) => name.startsWith("session-"))
      .sort();
    requireValid(
      names.length % 3 === 0 && names.length / 3 < MAX_HOSTED_SESSIONS,
      "Unsealed or exhausted hosted modular history.",
    );
    requireValid(
      !recover || names.length === 0,
      "Active timeout recovery cannot reopen prior sessions.",
    );
    const inventory = episodeInventory(root, Boolean(fresh));
    let prior = "";
    let priorSeal: string | null = null;
    let previousInventory: Record<string, string> = {};
    for (let session = 1; session <= names.length / 3; session++) {
      const prefix = "session-" + String(session).padStart(3, "0");
      for (const suffix of [".start.json", ".usage.jsonl", ".outcome.json"])
        requireValid(
          names.includes(prefix + suffix),
          "Missing hosted session evidence.",
        );
      const start = {
        session,
        binding,
        previousSeal: priorSeal,
        inventory: previousInventory,
      };
      requireValid(
        same(readPrivate(join(root, prefix + ".start.json")), start),
        "Hosted session binding changed.",
      );
      const raw = readJournal(join(root, prefix + ".usage.jsonl"));
      prior += raw;
      const totals = totalsFor(prior, binding.rates, binding.budgetNanoUsd);
      const seal = readPrivate(join(root, prefix + ".outcome.json"));
      const parsed = z
        .strictObject({
          session: z.number().int(),
          usageSha256: z.string(),
          totals: z.strictObject({
            requests: z.number(),
            reservedNanoUsd: z.number(),
            estimatedNanoUsd: z.number(),
          }),
          inventory: z.record(z.string(), z.string()),
        })
        .parse(seal);
      requireValid(
        parsed.session === session &&
          parsed.usageSha256 === hash(raw) &&
          same(parsed.totals, totals) &&
          Object.entries(previousInventory).every(
            ([key, digest]) => parsed.inventory[key] === digest,
          ),
        "Hosted session seal changed.",
      );
      previousInventory = parsed.inventory;
      priorSeal = hash(readFileSync(join(root, prefix + ".outcome.json")));
    }
    requireValid(
      same(previousInventory, inventory),
      "Hosted episode evidence differs from sealed history.",
    );
    if (fresh && names.length > 0) {
      requireValid(
        inventory["plan.json"],
        "Sealed fresh production has no plan.",
      );
      const record = z
        .strictObject({
          planDigest: z.string(),
          plan: z.unknown(),
        })
        .parse(readPrivate(join(root, "plan.json")));
      plan = validateModularDocumentaryPlan(record.plan);
      requireValid(
        record.planDigest === modularPlanDigest(plan) &&
          same(plan.brief, fresh.brief) &&
          same(plan.identity, hostedIdentity) &&
          plan.runId === fresh.runId &&
          plan.outlineSourceRunId === fresh.runId,
        "Fresh hosted plan binding changed.",
      );
    }
    await options.persistence?.verifyPlan(plan);
    // Reconcile every retained episode before any new reservation, including
    // episodes outside this session's selected subset. Never discover a
    // database/filesystem mismatch only after spending on another episode.
    if (plan && options.persistence) {
      const entries = readdirSync(root);
      for (let index = 0; index < count; index++) {
        const name = "episode-" + String(index + 1).padStart(2, "0");
        let checkpoint: MicroSectionCheckpoint | undefined;
        if (entries.includes(name)) {
          const dir = requirePrivateDirectory(join(root, name));
          const store = openMicroCheckpointStore(dir);
          try {
            checkpoint = store.load();
            if (checkpoint)
              checkpoint = validateModularEpisodeCheckpoint(
                plan,
                index,
                checkpoint,
              );
            inspectAttempts(
              dir,
              modularEpisodeInput(plan, index).runId,
              checkpoint ? sequence(checkpoint) : 0,
            );
          } finally {
            store.close();
          }
        }
        await options.persistence.verifyEpisode(plan, index, checkpoint);
        options.signal?.throwIfAborted();
      }
    }
    options.signal?.throwIfAborted();
    await assertExecutionFence(options.executionFence, "session-start");
    options.signal?.throwIfAborted();
    const session = names.length / 3 + 1;
    const prefix = "session-" + String(session).padStart(3, "0");
    writeOnce(root, prefix + ".start.json", {
      session,
      binding,
      previousSeal: priorSeal,
      inventory,
    });
    const journalPath = join(root, prefix + ".usage.jsonl");
    const fd = openSync(journalPath, "wx", 0o600);
    let poisoned = false;
    let bytes = 0;
    try {
      syncDirectory(root);
      let previousCall = prior ? performance.now() : undefined;
      const transport = options.fetchImpl ?? fetch;
      const createProvider = (retained: string, withTimeouts = false) =>
        new GatewayProvider({
          ...providerOptions,
          retainedUsageJournal: withTimeouts
            ? undefined
            : retained || undefined,
          retainedTimeoutUsageJournal: withTimeouts ? retained : undefined,
          recordUsage: (event) => {
            requireValid(!poisoned, "Hosted journal requires inspection.");
            try {
              const line = JSON.stringify(event) + "\n";
              bytes += Buffer.byteLength(line);
              requireValid(
                bytes + Buffer.byteLength(prior) <= MAX_JOURNAL_BYTES,
                "Hosted usage ledger limit exceeded.",
              );
              writeFileSync(fd, line);
              fsyncSync(fd);
            } catch (error) {
              poisoned = true;
              throw error;
            }
          },
          fetchImpl: async (url, init) => {
            if (previousCall !== undefined)
              await sleep(
                Math.max(0, 15000 - (performance.now() - previousCall)),
                undefined,
                { signal: init?.signal ?? undefined },
              );
            await assertExecutionFence(options.executionFence, "transmit");
            options.signal?.throwIfAborted();
            init?.signal?.throwIfAborted();
            try {
              return await transport(url, init);
            } finally {
              previousCall = performance.now();
            }
          },
        });
      let provider = createProvider(prior);
      if (!plan) {
        requireValid(
          fresh && !prior && names.length === 0,
          "Missing fresh hosted plan.",
        );
        plan = await planModularDocumentary(provider, fresh.brief, {
          identity: hostedIdentity,
          runId: fresh.runId,
          signal: options.signal,
          timeoutMs: options.timeoutMs,
        });
        await assertExecutionFence(options.executionFence, "plan-persist");
        options.signal?.throwIfAborted();
        writeOnce(root, "plan.json", {
          planDigest: modularPlanDigest(plan),
          plan,
        });
      }
      await options.persistence?.plan(plan, names.length > 0);
      options.signal?.throwIfAborted();
      const completed = new Map<number, MicroSectionCheckpoint>();
      const exhausted = new Set<number>();
      const rounds = options.episodeIndices ? 1 : MAX_EPISODE_ATTEMPTS;
      for (let round = 0; round < rounds; round++) {
        for (const index of indices) {
          if (completed.has(index) || exhausted.has(index)) continue;
          options.signal?.throwIfAborted();
          const before = provider.summary();
          let recordedTimeout = false;
          const result = await runModularEpisode(root, plan, index, provider, {
            signal: options.signal,
            executionFence: options.executionFence,
            persistence: options.persistence,
            mayRetry: () => {
              const summary = provider.summary();
              return (
                !poisoned &&
                !summary.blocked &&
                summary.unknownRequests === before.unknownRequests &&
                summary.requests > before.requests
              );
            },
            ...(recover
              ? {
                  mayRecoverTimeout: () => {
                    const summary = provider.summary();
                    if (
                      poisoned ||
                      !summary.blocked ||
                      summary.unknownRequests !== before.unknownRequests + 1 ||
                      summary.requests <= before.requests
                    )
                      return false;
                    const raw = readJournal(journalPath);
                    const totals = reconcileTimeoutUsage(
                      raw,
                      binding.rates,
                      binding.budgetNanoUsd,
                    );
                    const end = JSON.parse(raw.trimEnd().split("\n").at(-1)!);
                    requireValid(
                      end.event === "unknown" &&
                        end.code === "TIMEOUT" &&
                        end.request === totals.requests &&
                        totals.requests === summary.requests &&
                        totals.reservedNanoUsd === summary.reservedNanoUsd &&
                        totals.estimatedNanoUsd ===
                          summary.estimatedReportedUsageNanoUsd &&
                        totals.unknownRequests === summary.unknownRequests,
                      "Recorded timeout accounting not reconciled.",
                    );
                    recordedTimeout = true;
                    return true;
                  },
                }
              : {}),
          });
          if (recordedTimeout) {
            // The previous adapter remains blocked. Only a new adapter bound
            // to the entire durable original journal may visit another episode.
            // All prior reservations, including the timeout, stay charged.
            await assertExecutionFence(
              options.executionFence,
              "episode-outcome",
            );
            options.signal?.throwIfAborted();
            provider = createProvider(readJournal(journalPath), true);
          }
          options.onEpisode?.({
            index,
            status: result.status,
            attempts: result.attempts,
          });
          if (result.status === "complete")
            completed.set(index, result.checkpoint);
          else if (result.status === "exhausted") exhausted.add(index);
        }
        if (completed.size + exhausted.size === indices.length) break;
      }
      const raw = readJournal(journalPath);
      const timeoutTotals = recover
        ? reconcileTimeoutUsage(
            prior + raw,
            binding.rates,
            binding.budgetNanoUsd,
          )
        : undefined;
      const totals =
        timeoutTotals ??
        totalsFor(prior + raw, binding.rates, binding.budgetNanoUsd);
      const summary = provider.summary();
      requireValid(
        !poisoned &&
          !summary.blocked &&
          summary.unknownRequests === (timeoutTotals?.unknownRequests ?? 0) &&
          totals.requests === summary.requests &&
          totals.reservedNanoUsd === summary.reservedNanoUsd &&
          totals.estimatedNanoUsd === summary.estimatedReportedUsageNanoUsd,
        "Hosted modular accounting not reconciled.",
      );
      const nextInventory = episodeInventory(root, Boolean(fresh));
      requireValid(
        Object.entries(inventory).every(
          ([key, digest]) => nextInventory[key] === digest,
        ),
        "Previously accepted hosted episode evidence changed.",
      );
      // Seal the settled generation history even if cross-episode editorial
      // assembly fails afterwards; no extra inference or budget is unlocked.
      await assertExecutionFence(options.executionFence, "session-seal");
      options.signal?.throwIfAborted();
      writeOnce(root, prefix + ".outcome.json", {
        session,
        usageSha256: hash(raw),
        totals,
        inventory: nextInventory,
      });
      const complete = completed.size === plan.outline.sections.length;
      return {
        status: complete ? ("complete" as const) : ("incomplete" as const),
        completed: [...completed.keys()].sort((a, b) => a - b),
        exhausted: [...exhausted].sort((a, b) => a - b),
        usage: summary,
        timeoutRecoveryJournal: timeoutTotals?.unknownRequests
          ? prior + raw
          : undefined,
        plan,
        result: complete
          ? assembleModularDocumentary(plan, [...completed.values()])
          : undefined,
      };
    } finally {
      closeSync(fd);
    }
  } finally {
    closeSync(lockFd);
    unlinkSync(lock);
    syncDirectory(root);
  }
}
