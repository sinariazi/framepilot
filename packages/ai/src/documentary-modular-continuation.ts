import { createHash } from "node:crypto";
import {
  closeSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  isApprovedHostedModel,
  type ApprovedHostedModel,
} from "@framepilot/schemas";
import { GatewayProvider, type GatewayRates } from "./gateway.ts";
import { reconcileTimeoutUsage } from "./documentary-micro-usage.ts";
import {
  assembleModularDocumentary,
  generateModularEpisode,
  modularPlanDigest,
  validateModularDocumentaryPlan,
  validateModularEpisodeCheckpoint,
  validateModularEpisodeTransition,
} from "./documentary-modular.ts";
import {
  compileCompletedMicroSection,
  type MicroSectionCheckpoint,
} from "./documentary-micro-section.ts";
import {
  requirePrivateDirectory,
  sequence,
  syncDirectory,
} from "./documentary-micro-store.ts";
import { AiError } from "./types.ts";

const hash = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const maxAttempts = 3;
function check(value: unknown, message: string): asserts value {
  if (!value) throw new AiError("INVALID_REQUEST", message);
}
function read(root: string, name: string) {
  const path = join(root, name);
  const info = lstatSync(path);
  check(
    info.isFile() &&
      info.nlink === 1 &&
      !(info.mode & 0o077) &&
      info.size <= 2 * 1024 * 1024,
    "Unsafe recovery artifact.",
  );
  return readFileSync(path, "utf8");
}
function save(root: string, name: string, value: unknown) {
  const fd = openSync(join(root, name), "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  syncDirectory(root);
}
const repairable = new Set([
  "INVALID_JSON",
  "SCHEMA_INVALID",
  "GENERATION_FAILED",
]);
type Source = {
  sourceManifestSha256: string;
  plan: unknown;
  originalJournal: string;
  originalCapNanoUsd: number;
  rates: GatewayRates;
  // Caller must verify the original immutable source and DB records first.
  initial: readonly { index: number; attempts: number; checkpoint: unknown }[];
};
type Options = (
  | { replayOnly: true }
  | {
      replayOnly?: false;
      authorized: true;
      apiKey: string;
      model: ApprovedHostedModel;
      fetchImpl?: typeof fetch;
    }
) & {
  signal?: AbortSignal;
  onEpisode?: (event: {
    index: number;
    attempt: number;
    status: string;
  }) => void;
};

// Detached recovery only. The failed production job is never reopened.
// Every invocation needs explicit consent; each episode receives at most
// one attempt per invocation, three total including original attempts.
// A cleanly recorded TIMEOUT may isolate an episode, but is never refunded
// or retried in that invocation. Any other ambiguous failure is unsealed.
export async function continueInterruptedModularDocumentary(
  directory: string,
  source: Source,
  options: Options,
) {
  check(
    options.replayOnly === true || options.authorized === true,
    "Explicit timeout-reservation continuation required.",
  );
  check(
    /^[a-f0-9]{64}$/.test(source.sourceManifestSha256),
    "Invalid original evidence hash.",
  );
  const plan = validateModularDocumentaryPlan(source.plan);
  check(
    plan.identity.provider === "vercel-ai-gateway",
    "Original hosted model required.",
  );
  const model = options.replayOnly ? undefined : options.model;
  if (!options.replayOnly)
    check(
      model !== undefined &&
        isApprovedHostedModel(model) &&
        model === plan.identity.model,
      "Continuation requires the original approved hosted model.",
    );
  const count = plan.outline.sections.length;
  const checkpoints = new Map<number, MicroSectionCheckpoint>();
  const attempts = Array<number>(count).fill(0);
  for (const entry of source.initial) {
    check(
      Number.isInteger(entry.index) &&
        entry.index >= 0 &&
        entry.index < count &&
        !checkpoints.has(entry.index) &&
        Number.isInteger(entry.attempts) &&
        entry.attempts >= 1 &&
        entry.attempts <= maxAttempts,
      "Invalid original episode attempts.",
    );
    const checkpoint = validateModularEpisodeCheckpoint(
      plan,
      entry.index,
      entry.checkpoint,
    );
    if (sequence(checkpoint) === 24) compileCompletedMicroSection(checkpoint);
    checkpoints.set(entry.index, checkpoint);
    attempts[entry.index] = entry.attempts;
  }
  const original = reconcileTimeoutUsage(
    source.originalJournal,
    source.rates,
    source.originalCapNanoUsd,
  );
  check(original.unknownRequests > 0, "Original timeout evidence required.");
  const binding = {
    policy: "detached-modular-timeout-continuation-v1",
    sourceManifestSha256: source.sourceManifestSha256,
    planDigest: modularPlanDigest(plan),
    originalJournalSha256: hash(source.originalJournal),
    originalCapNanoUsd: source.originalCapNanoUsd,
    rates: { ...source.rates },
    original,
    initial: [...checkpoints].map(([index, checkpoint]) => ({
      index,
      attempts: attempts[index],
      stages: sequence(checkpoint),
      sha256: hash(JSON.stringify(checkpoint)),
    })),
  };
  const root = requirePrivateDirectory(directory);
  const lock = join(root, "writer.lock");
  const lockFd = openSync(lock, "wx", 0o600);
  try {
    const names = new Set(
      readdirSync(root).filter((name) => name !== "writer.lock"),
    );
    if (!names.size) {
      check(!options.replayOnly, "No sealed continuation history.");
      save(root, "binding.json", binding);
    } else
      check(
        names.delete("binding.json") &&
          same(JSON.parse(read(root, "binding.json")), binding),
        "Original recovery binding changed.",
      );
    let ledger = source.originalJournal;
    let totals = original;
    let previousSeal: string | null = null;
    let ordinal = 0;
    const prefixFor = (n: number) => "attempt-" + String(n).padStart(3, "0");
    const startFor = (index: number) => ({
      ordinal,
      index,
      attempt: attempts[index]! + 1,
      previousSeal,
      stages: checkpoints.has(index) ? sequence(checkpoints.get(index)!) : 0,
      priorRequests: totals.requests,
      priorReservedNanoUsd: totals.reservedNanoUsd,
    });
    function apply(index: number, checkpoint: MicroSectionCheckpoint) {
      checkpoints.set(index, checkpoint);
    }
    // Reconstruct all previous attempts and journal counters before spending.
    // Unknown timeouts keep their full reservations; missing seals stop here.
    while (names.size) {
      ordinal++;
      const prefix = prefixFor(ordinal);
      const startName = prefix + ".start.json";
      const journalName = prefix + ".usage.jsonl";
      const outcomeName = prefix + ".outcome.json";
      check(
        names.delete(startName) &&
          names.delete(journalName) &&
          names.delete(outcomeName),
        "Unsealed continuation history.",
      );
      const start = JSON.parse(read(root, startName));
      const index: number = start.index;
      check(
        Number.isInteger(index) &&
          index >= 0 &&
          index < count &&
          attempts[index]! < maxAttempts &&
          (!checkpoints.has(index) || sequence(checkpoints.get(index)!) < 24) &&
          same(start, startFor(index)),
        "Continuation attempt binding changed.",
      );
      const raw = read(root, journalName);
      const prior = totals;
      totals = reconcileTimeoutUsage(
        ledger + raw,
        binding.rates,
        binding.originalCapNanoUsd,
      );
      check(totals.requests > prior.requests, "Empty continuation attempt.");
      ledger += raw;
      const inventory: Record<string, string> = {};
      let checkpoint = checkpoints.get(index);
      for (let stage = start.stages + 1; stage <= 24; stage++) {
        const name =
          prefix + ".checkpoint-" + String(stage).padStart(3, "0") + ".json";
        if (!names.delete(name)) break;
        const content = read(root, name);
        checkpoint = validateModularEpisodeTransition(
          plan,
          index,
          checkpoint,
          JSON.parse(content),
        );
        inventory[name] = hash(content);
      }
      const stages = checkpoint ? sequence(checkpoint) : 0;
      const outcome = JSON.parse(read(root, outcomeName));
      const status = outcome.status;
      check(
        stages - start.stages <=
          totals.requests -
            prior.requests -
            (totals.unknownRequests - prior.unknownRequests),
        "More accepted stages than settled requests.",
      );
      check(
        (status === "complete" &&
          stages === 24 &&
          totals.unknownRequests === prior.unknownRequests &&
          outcome.code === null) ||
          (status === "retryable" &&
            stages < 24 &&
            totals.unknownRequests === prior.unknownRequests &&
            repairable.has(outcome.code)) ||
          (status === "timeout" &&
            stages < 24 &&
            totals.unknownRequests === prior.unknownRequests + 1 &&
            outcome.code === "TIMEOUT" &&
            JSON.parse(raw.trimEnd().split("\n").at(-1)!).event === "unknown"),
        "Continuation outcome invalid.",
      );
      check(
        same(outcome, {
          start,
          status,
          code: outcome.code,
          stages,
          usageSha256: hash(raw),
          totals,
          inventory,
        }),
        "Continuation evidence changed.",
      );
      if (checkpoint) apply(index, checkpoint);
      if (status === "complete") compileCompletedMicroSection(checkpoint);
      attempts[index]!++;
      previousSeal = hash(read(root, outcomeName));
    }
    if (options.replayOnly)
      check(
        checkpoints.size === count &&
          [...checkpoints.values()].every((value) => sequence(value) === 24),
        "Offline replay requires all episodes complete.",
      );
    let previousCall = performance.now();
    const transport = options.replayOnly
      ? undefined
      : (options.fetchImpl ?? fetch);
    for (let index = 0; index < count; index++) {
      options.signal?.throwIfAborted();
      let checkpoint = checkpoints.get(index);
      if (
        (checkpoint && sequence(checkpoint) === 24) ||
        attempts[index]! >= maxAttempts
      )
        continue;
      const remaining = binding.originalCapNanoUsd - totals.reservedNanoUsd;
      if (remaining <= 0) break;
      check(
        !options.replayOnly && transport && model,
        "Offline replay cannot transmit.",
      );
      ordinal++;
      const start = startFor(index);
      const prefix = prefixFor(ordinal);
      const journalName = prefix + ".usage.jsonl";
      const outcomeName = prefix + ".outcome.json";
      const inventory: Record<string, string> = {};
      const prior = totals;
      let fd: number | undefined;
      let poisoned = false;
      const provider = new GatewayProvider({
        authorized: true,
        apiKey: options.apiKey,
        model,
        rates: binding.rates,
        budgetNanoUsd: remaining,
        timeoutMs: 240000,
        recordUsage(event) {
          check(
            fd !== undefined && !poisoned,
            "Continuation journal unavailable.",
          );
          try {
            writeFileSync(
              fd,
              JSON.stringify({
                ...event,
                request: prior.requests + event.request,
              }) + "\n",
            );
            fsyncSync(fd);
          } catch (error) {
            poisoned = true;
            throw error;
          }
        },
        fetchImpl: async (url, init) => {
          await sleep(
            Math.max(0, 15000 - (performance.now() - previousCall)),
            undefined,
            { signal: init?.signal ?? undefined },
          );
          options.signal?.throwIfAborted();
          init?.signal?.throwIfAborted();
          try {
            return await transport(url, init);
          } finally {
            previousCall = performance.now();
          }
        },
      });
      save(root, prefix + ".start.json", start);
      fd = openSync(join(root, journalName), "wx", 0o600);
      let status = "complete";
      let code: string | null = null;
      let persistenceFailed = false;
      try {
        syncDirectory(root);
        try {
          const generated = await generateModularEpisode(
            provider,
            plan,
            index,
            {
              signal: options.signal,
              resume: checkpoint,
              async onCheckpoint(next) {
                try {
                  const stage = sequence(next);
                  const name =
                    prefix +
                    ".checkpoint-" +
                    String(stage).padStart(3, "0") +
                    ".json";
                  save(root, name, next);
                  inventory[name] = hash(read(root, name));
                  checkpoint = next;
                } catch (error) {
                  persistenceFailed = true;
                  throw error;
                }
              },
            },
          );
          compileCompletedMicroSection(generated.checkpoint);
          check(
            checkpoint &&
              sequence(checkpoint) === 24 &&
              same(checkpoint, generated.checkpoint),
            "Incomplete persisted episode.",
          );
        } catch (error) {
          if (
            persistenceFailed ||
            poisoned ||
            options.signal?.aborted ||
            !(error instanceof AiError)
          )
            throw error;
          code = error.code;
          const summary = provider.summary();
          if (code === "TIMEOUT" && summary.unknownRequests === 1)
            status = "timeout";
          else if (
            repairable.has(code) &&
            !summary.blocked &&
            summary.unknownRequests === 0 &&
            summary.requests > 0
          )
            status = "retryable";
          else throw error;
        }
      } finally {
        closeSync(fd);
        fd = undefined;
      }
      options.signal?.throwIfAborted();
      check(!poisoned, "Continuation journal persistence failed.");
      const raw = read(root, journalName);
      totals = reconcileTimeoutUsage(
        ledger + raw,
        binding.rates,
        binding.originalCapNanoUsd,
      );
      const summary = provider.summary();
      check(
        summary.requests > 0 &&
          totals.requests - prior.requests === summary.requests &&
          totals.reservedNanoUsd - prior.reservedNanoUsd ===
            summary.reservedNanoUsd &&
          totals.estimatedNanoUsd - prior.estimatedNanoUsd ===
            summary.estimatedReportedUsageNanoUsd &&
          totals.unknownRequests - prior.unknownRequests ===
            summary.unknownRequests &&
          (status === "timeout"
            ? summary.blocked && summary.unknownRequests === 1
            : !summary.blocked && summary.unknownRequests === 0),
        "Continuation accounting mismatch.",
      );
      ledger += raw;
      const stages = checkpoint ? sequence(checkpoint) : 0;
      check(
        status === "complete" ? stages === 24 : stages < 24,
        "Continuation stage mismatch.",
      );
      check(
        stages - start.stages <= summary.requests - summary.unknownRequests,
        "More accepted stages than settled requests.",
      );
      save(root, outcomeName, {
        start,
        status,
        code,
        stages,
        usageSha256: hash(raw),
        totals,
        inventory,
      });
      previousSeal = hash(read(root, outcomeName));
      if (checkpoint) apply(index, checkpoint);
      attempts[index]!++;
      options.onEpisode?.({ index, attempt: attempts[index]!, status });
    }
    const completed = [...checkpoints]
      .filter(([, value]) => sequence(value) === 24)
      .map(([index]) => index)
      .sort((a, b) => a - b);
    const result =
      completed.length === count
        ? assembleModularDocumentary(plan, [...checkpoints.values()])
        : undefined;
    return {
      status: result ? ("complete" as const) : ("incomplete" as const),
      completed,
      attempts,
      totals,
      originalCapNanoUsd: binding.originalCapNanoUsd,
      unreservedNanoUsd: binding.originalCapNanoUsd - totals.reservedNanoUsd,
      billingReconciled: false as const,
      result,
    };
  } finally {
    closeSync(lockFd);
    unlinkSync(lock);
    syncDirectory(root);
  }
}

// No credential, provider initialization or new journal entry is permitted.
export function replayCompletedModularDocumentary(
  directory: string,
  source: Source,
) {
  return continueInterruptedModularDocumentary(directory, source, {
    replayOnly: true,
  });
}
