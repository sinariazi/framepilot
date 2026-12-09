import { closeSync, fsyncSync, openSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import {
  ChannelQualityModeSchema,
  GatewayProvider,
  GATEWAY_MODEL,
  OllamaProvider,
  PREMIUM_GATEWAY_MODEL,
  PremiumDirectorSelectionSchema,
  planQualityChannelScene,
  planSemanticChannelScene,
  reconcileMicroUsage,
  type AiProvider,
  type GatewayUsageEvent,
} from "@framepilot/ai";
import { GenerationSelectionSchema, IdSchema } from "@framepilot/schemas";
import {
  artifactHash,
  checkedCacheKey,
  validateChannelNarrationBinding,
} from "@framepilot/storage";
import {
  openChannelQualityJournal,
  openChannelSemanticJournal,
} from "./channel-narration-journal.ts";
import type { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";

type Narration = Pick<ReturnType<typeof createChannelNarrationWorkflow>, "get">;
type Scope = { projectId: string; revisionId: string; sceneId: string };
const json = (input: unknown) => JSON.parse(JSON.stringify(input));
const hash = (input: unknown) => artifactHash(json(input));

// Private Worker authoring entry point. The operator owns the run directory,
// signing key and authorization. Never expose it as a client signing service.
// A directory permits one execution, including a failed/unknown paid attempt.
type DirectorInput = {
  narration: Narration;
  scope: Scope;
  narrationReceiptSha256: string;
  mode: unknown;
  selection?: unknown;
  premiumSelection?: unknown;
  combinedBudgetNanoUsd?: number;
  apiKey?: string;
  localModelDigest?: string;
  directory: string;
  key: Uint8Array;
  signal?: AbortSignal;
  // Trusted test/transport dependencies, not public request fields.
  localProvider?: AiProvider;
  fetchImpl?: typeof fetch;
};

export function runChannelQualityDirector(input: DirectorInput) {
  return runDirector(input, planQualityChannelScene, false);
}

export function runChannelSemanticDirector(input: DirectorInput) {
  return runDirector(input, planSemanticChannelScene, true);
}

async function runDirector<T>(
  input: DirectorInput,
  planner: (...args: Parameters<typeof planQualityChannelScene>) => Promise<T>,
  semantic: boolean,
) {
  const scope = {
    projectId: IdSchema.parse(input.scope.projectId),
    revisionId: IdSchema.parse(input.scope.revisionId),
    sceneId: IdSchema.parse(input.scope.sceneId),
  };
  const mode = ChannelQualityModeSchema.parse(input.mode);
  const narrationReceiptSha256 = checkedCacheKey(input.narrationReceiptSha256);
  const selection =
    mode === "local-only" || mode === "premium-first"
      ? undefined
      : GenerationSelectionSchema.parse(input.selection);
  const premiumSelection =
    input.premiumSelection === undefined
      ? undefined
      : PremiumDirectorSelectionSchema.parse(input.premiumSelection);
  if (
    (mode === "local-only" &&
      (input.selection !== undefined ||
        input.apiKey !== undefined ||
        premiumSelection !== undefined)) ||
    (mode === "premium-first" &&
      (!premiumSelection || !input.apiKey || input.selection !== undefined)) ||
    ((mode === "quality-first" || mode === "hosted-first") &&
      (selection?.provider !== "vercel-ai-gateway" ||
        selection.documentaryEngine ||
        selection.recoverSettledAttempts ||
        !input.apiKey))
  )
    throw new Error("Explicit budgeted hosted authorization required.");
  if (premiumSelection) {
    const combined = input.combinedBudgetNanoUsd;
    const standardBudget =
      selection?.provider === "vercel-ai-gateway" ? selection.budgetNanoUsd : 0;
    if (
      combined === undefined ||
      !Number.isSafeInteger(combined) ||
      combined < standardBudget + premiumSelection.budgetNanoUsd ||
      combined > 1_000_000_000
    )
      throw new Error("Explicit combined scene budget required.");
  } else if (input.combinedBudgetNanoUsd !== undefined) {
    throw new Error("Combined budget requires premium authorization.");
  }
  const signal = AbortSignal.any([
    ...(input.signal ? [input.signal] : []),
    AbortSignal.timeout(900000),
  ]);
  signal.throwIfAborted();
  const journal = semantic
    ? await openChannelSemanticJournal(input.directory, input.key)
    : await openChannelQualityJournal(input.directory, input.key);
  const bound = await input.narration.get(
    scope,
    narrationReceiptSha256,
    signal,
  );
  if (!bound || bound.sha256 !== narrationReceiptSha256)
    throw new Error("Exact authenticated narration binding required.");
  const receipt = validateChannelNarrationBinding(
    bound.receipt,
    narrationReceiptSha256,
    bound.snapshot,
    scope.sceneId,
  );
  if (
    receipt.projectId !== scope.projectId ||
    receipt.source.revisionId !== scope.revisionId
  )
    throw new Error("Exact authenticated scene scope required.");

  const local =
    mode === "hosted-first" || mode === "premium-first"
      ? undefined
      : (input.localProvider ??
        new OllamaProvider({
          baseUrl: "http://127.0.0.1:11434",
          model: "qwen3:4b",
        }));
  const localDigest = local
    ? checkedCacheKey(input.localModelDigest ?? "")
    : null;
  async function checkLocal() {
    if (!local) return;
    const matches = (await local.listModels(signal)).filter(
      (model) => model.name === "qwen3:4b",
    );
    if (matches.length !== 1 || matches[0]?.digest !== localDigest)
      throw new Error("Local director model digest mismatch.");
  }

  const identity = {
    version: 1,
    ...(semantic ? { contract: "semantic-v1" } : {}),
    ...scope,
    narrationReceiptSha256,
    revisionSha256: receipt.revisionSha256,
    profileSha256: receipt.profileSha256,
    mode,
    localModelDigest: localDigest,
    selection: selection ?? null,
    ...(premiumSelection
      ? {
          premiumSelection,
          combinedBudgetNanoUsd: input.combinedBudgetNanoUsd,
        }
      : {}),
  };
  // Exclusive durable run marker: never renew the same run's budget after
  // a crash, failure or ambiguous settlement. Reconciliation is separate work.
  const marker = await open(
    join(input.directory, "quality-run.json"),
    "wx",
    0o600,
  );
  try {
    await marker.writeFile(JSON.stringify(identity));
    await marker.sync();
  } finally {
    await marker.close();
  }
  const parent = await open(input.directory, "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }

  const usage: GatewayUsageEvent[] = [];
  let usageFd: number | undefined;
  let premiumUsageFd: number | undefined;
  const premiumUsage: GatewayUsageEvent[] = [];
  try {
    let hosted: GatewayProvider | undefined;
    if (selection?.provider === "vercel-ai-gateway") {
      usageFd = openSync(
        join(input.directory, "quality-usage.jsonl"),
        "wx",
        0o600,
      );
      const parent = await open(input.directory, "r");
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
      hosted = new GatewayProvider({
        authorized: true,
        apiKey: input.apiKey!,
        model: GATEWAY_MODEL,
        rates: selection.rates,
        budgetNanoUsd: selection.budgetNanoUsd,
        fetchImpl: input.fetchImpl,
        recordUsage(event) {
          writeFileSync(usageFd!, JSON.stringify(event) + "\n");
          fsyncSync(usageFd!);
          usage.push(event);
        },
      });
    }
    let premium: GatewayProvider<typeof PREMIUM_GATEWAY_MODEL> | undefined;
    if (premiumSelection) {
      premiumUsageFd = openSync(
        join(input.directory, "premium-usage.jsonl"),
        "wx",
        0o600,
      );
      const parent = await open(input.directory, "r");
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
      premium = new GatewayProvider({
        authorized: true,
        premiumAuthorized: true,
        apiKey: input.apiKey!,
        model: PREMIUM_GATEWAY_MODEL,
        rates: premiumSelection.rates,
        budgetNanoUsd: premiumSelection.budgetNanoUsd,
        fetchImpl: input.fetchImpl,
        recordUsage(event) {
          writeFileSync(premiumUsageFd!, JSON.stringify(event) + "\n");
          fsyncSync(premiumUsageFd!);
          premiumUsage.push(event);
        },
      });
    }
    function checkStandardSettlement() {
      const current = hosted?.summary();
      if (current?.blocked || current?.unknownRequests)
        throw new Error("Unreconciled hosted director usage.");
      if (
        current &&
        selection?.provider === "vercel-ai-gateway" &&
        usage.length
      ) {
        const accounted = reconcileMicroUsage(
          usage.map((event) => JSON.stringify(event) + "\n").join(""),
          selection.rates,
          selection.budgetNanoUsd,
        );
        if (
          accounted.requests !== current.requests ||
          accounted.reservedNanoUsd !== current.reservedNanoUsd ||
          accounted.estimatedNanoUsd !== current.estimatedReportedUsageNanoUsd
        )
          throw new Error("Hosted director usage reconciliation failed.");
      }
    }
    await checkLocal();
    const candidateSha256s: string[] = [];
    const result = await planner(
      { local, hosted, premium },
      receipt.source,
      bound.snapshot.profile,
      receipt.reference,
      mode,
      signal,
      async (candidate, index) => {
        signal.throwIfAborted();
        if (index === 0 && local) await checkLocal();
        checkStandardSettlement();
        const sha256 = await journal.seal(
          json({
            kind: semantic
              ? "channel-semantic-candidate"
              : "channel-quality-candidate",
            identity,
            index,
            candidate,
            usage,
            ...(premiumSelection ? { premiumUsage } : {}),
          }),
        );
        candidateSha256s.push(sha256);
      },
    );
    await checkLocal();
    const summary = hosted?.summary() ?? null;
    checkStandardSettlement();
    const premiumSummary = premium?.summary() ?? null;
    if (premiumSummary?.blocked || premiumSummary?.unknownRequests)
      throw new Error("Unreconciled premium director usage.");
    if (premiumSelection && premiumSummary && premiumUsage.length) {
      const accounted = reconcileMicroUsage(
        premiumUsage.map((event) => JSON.stringify(event) + "\n").join(""),
        premiumSelection.rates,
        premiumSelection.budgetNanoUsd,
      );
      if (
        accounted.requests !== premiumSummary.requests ||
        accounted.reservedNanoUsd !== premiumSummary.reservedNanoUsd ||
        accounted.estimatedNanoUsd !==
          premiumSummary.estimatedReportedUsageNanoUsd ||
        accounted.reservedNanoUsd + (summary?.reservedNanoUsd ?? 0) >
          input.combinedBudgetNanoUsd!
      )
        throw new Error("Premium usage reconciliation failed.");
    }
    const current = await input.narration.get(
      scope,
      narrationReceiptSha256,
      signal,
    );
    if (!current || hash(current) !== hash(bound))
      throw new Error("Authenticated narration changed during direction.");
    signal.throwIfAborted();
    const evidence = json({
      kind: semantic ? "channel-semantic-run" : "channel-quality-run",
      identity,
      candidateSha256s,
      result,
      summary,
      usage,
      ...(premiumSelection ? { premiumUsage, premiumSummary } : {}),
    });
    const sha256 = await journal.seal(evidence);
    return { sha256, evidence, result, summary, premiumSummary };
  } finally {
    if (usageFd !== undefined) closeSync(usageFd);
    if (premiumUsageFd !== undefined) closeSync(premiumUsageFd);
  }
}
