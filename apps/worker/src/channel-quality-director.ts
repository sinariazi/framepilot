import { closeSync, fsyncSync, openSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import {
  CHANNEL_EDITORIAL_DIRECTOR_VERSION,
  ChannelQualityModeSchema,
  GatewayProvider,
  OllamaProvider,
  PremiumDirectorSelectionSchema,
  planQualityChannelScene,
  planSemanticChannelScene,
  reconcileMicroUsage,
  type AiProvider,
  type GatewayUsageEvent,
} from "@framepilot/ai";
import {
  APPROVED_LOCAL_MODEL,
  ActiveGenerationSelectionSchema,
  compileChannelEditorialLayoutV1,
  compileChannelSemanticChoreographyV1,
  compileChannelSemanticPlanV1,
  IdSchema,
  LEGACY_HOSTED_RUN_BUDGET_NANO_USD,
  type ApprovedHostedModel,
} from "@framepilot/schemas";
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
  requireVisualBeats?: boolean;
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
  return runDirector(
    input,
    (...args: Parameters<typeof planQualityChannelScene>) =>
      planSemanticChannelScene(...args),
    true,
  );
}

export function runChannelEditorialDirector(input: DirectorInput) {
  const planEditorial = (
    ...args: [
      ...Parameters<typeof planQualityChannelScene>,
      narrative?: Parameters<typeof planSemanticChannelScene>[8],
    ]
  ) =>
    planSemanticChannelScene(
      args[0],
      args[1],
      args[2],
      args[3],
      args[4],
      args[5],
      args[6],
      true,
      args[7],
      input.requireVisualBeats,
    );
  return runDirector(input, planEditorial, true, true);
}

async function runDirector<T>(
  input: DirectorInput,
  planner: (
    ...args: [
      ...Parameters<typeof planQualityChannelScene>,
      narrative?: Parameters<typeof planSemanticChannelScene>[8],
    ]
  ) => Promise<T>,
  semantic: boolean,
  editorial = false,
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
      : ActiveGenerationSelectionSchema.parse(input.selection);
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
        selection.budgetNanoUsd > LEGACY_HOSTED_RUN_BUDGET_NANO_USD ||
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
      combined > LEGACY_HOSTED_RUN_BUDGET_NANO_USD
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
          model: APPROVED_LOCAL_MODEL,
        }));
  const localDigest = local
    ? checkedCacheKey(input.localModelDigest ?? "")
    : null;
  async function checkLocal() {
    if (!local) return;
    const matches = (await local.listModels(signal)).filter(
      (model) => model.name === APPROVED_LOCAL_MODEL,
    );
    if (matches.length !== 1 || matches[0]?.digest !== localDigest)
      throw new Error("Local director model digest mismatch.");
  }

  const identity = {
    version: 1,
    ...(semantic
      ? { contract: editorial ? "editorial-v1" : "semantic-v1" }
      : {}),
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
    let hosted: GatewayProvider<ApprovedHostedModel> | undefined;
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
        model: selection.model,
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
    let premium: GatewayProvider<ApprovedHostedModel> | undefined;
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
        purpose: "director",
        apiKey: input.apiKey!,
        model: premiumSelection.model,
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
    const narrative = bound.snapshot.revision.storyboard;
    const sceneIndex =
      narrative?.scenes.findIndex((scene) => scene.id === scope.sceneId) ?? -1;
    const result = await planner(
      {
        local,
        hosted:
          hosted && selection?.provider === "vercel-ai-gateway"
            ? { provider: hosted, model: selection.model }
            : undefined,
        premium:
          premium && premiumSelection
            ? { provider: premium, model: premiumSelection.model }
            : undefined,
      },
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
      editorial && narrative && sceneIndex >= 0
        ? {
            topic: bound.snapshot.revision.brief.topic,
            sceneIndex,
            scenes: narrative.scenes.map(({ id, narration }) => ({
              id,
              narration,
            })),
          }
        : undefined,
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

type EditorialReceipt = {
  kind?: unknown;
  identity?: Record<string, unknown>;
  candidateSha256s?: unknown[];
  result?: {
    version?: unknown;
    status?: unknown;
    selected?: number;
    candidates?: unknown[];
  };
};
type EditorialCandidate = {
  kind?: unknown;
  identity?: unknown;
  index?: unknown;
  candidate?: {
    status?: unknown;
    plan?: unknown;
    presentation?: { choreography?: unknown; layoutTrack?: unknown };
  };
};

// Only the selected, independently sealed candidate of a completed run can
// supply render props. This is eligibility for private review, not approval.
export async function recoverChannelEditorialScene(
  input: Pick<
    DirectorInput,
    | "directory"
    | "key"
    | "narration"
    | "scope"
    | "narrationReceiptSha256"
    | "signal"
  > & {
    runSha256: string;
  },
) {
  const { scope, signal } = input;
  const runSha256 = checkedCacheKey(input.runSha256);
  const narrationSha256 = checkedCacheKey(input.narrationReceiptSha256);
  signal?.throwIfAborted();
  const journal = await openChannelSemanticJournal(input.directory, input.key);
  const run = (await journal.read(runSha256)) as EditorialReceipt;
  const result = run?.result;
  const identity = run?.identity;
  const index = result?.selected;
  if (
    run?.kind !== "channel-semantic-run" ||
    identity?.contract !== "editorial-v1" ||
    identity.projectId !== scope.projectId ||
    identity.revisionId !== scope.revisionId ||
    identity.sceneId !== scope.sceneId ||
    identity.narrationReceiptSha256 !== narrationSha256 ||
    !result ||
    (result.version !== CHANNEL_EDITORIAL_DIRECTOR_VERSION &&
      result.version !== "channel-editorial-director-1.6.2" &&
      result.version !== "channel-editorial-director-1.6.1" &&
      result.version !== "channel-editorial-director-1.6.0" &&
      result.version !== "channel-editorial-director-1.5.0" &&
      result.version !== "channel-editorial-director-1.4.0" &&
      result.version !== "channel-editorial-director-1.3.0" &&
      result.version !== "channel-editorial-director-1.2.0" &&
      result.version !== "channel-editorial-director-1.1.0" &&
      result.version !== "channel-editorial-director-1.0.0") ||
    result.status !== "review-required" ||
    !Array.isArray(result.candidates) ||
    !Array.isArray(run.candidateSha256s) ||
    run.candidateSha256s.length !== result.candidates.length ||
    index === undefined ||
    !Number.isInteger(index) ||
    index !== result.candidates.length - 1
  )
    throw new Error("Complete selected editorial director run required.");
  const digest = run.candidateSha256s[index];
  if (typeof digest !== "string")
    throw new Error("Selected editorial candidate fingerprint required.");
  const candidateSha256 = checkedCacheKey(digest);
  const selected = (await journal.read(candidateSha256)) as EditorialCandidate;
  const candidate = selected?.candidate;
  if (
    selected?.kind !== "channel-semantic-candidate" ||
    selected.index !== index ||
    hash(selected.identity) !== hash(identity) ||
    candidate?.status !== "accepted" ||
    !candidate.presentation ||
    hash(candidate) !== hash(result.candidates[index])
  )
    throw new Error("Exact accepted editorial candidate required.");
  const bound = await input.narration.get(scope, narrationSha256, signal);
  if (!bound || bound.sha256 !== narrationSha256)
    throw new Error("Exact authenticated narration binding required.");
  const receipt = validateChannelNarrationBinding(
    bound.receipt,
    narrationSha256,
    bound.snapshot,
    scope.sceneId,
  );
  if (
    receipt.projectId !== scope.projectId ||
    receipt.source.revisionId !== scope.revisionId ||
    receipt.revisionSha256 !== identity.revisionSha256 ||
    receipt.profileSha256 !== identity.profileSha256
  )
    throw new Error("Editorial run differs from authenticated narration.");
  const composition = compileChannelSemanticPlanV1(
    bound.snapshot.profile,
    receipt.reference,
    receipt.source,
    candidate.plan,
  );
  const choreography = compileChannelSemanticChoreographyV1(
    composition,
    candidate.presentation.choreography,
  );
  const layout = compileChannelEditorialLayoutV1(
    composition,
    choreography,
    candidate.presentation.layoutTrack,
  );
  signal?.throwIfAborted();
  return {
    runSha256,
    candidateSha256,
    receipt,
    props: {
      profile: composition.profile,
      reference: receipt.reference,
      source: composition.source,
      format: receipt.format,
      plan: composition.plan,
      presentation: "editorial-v1" as const,
      choreography: choreography.track,
      layoutTrack: layout.track,
    },
  };
}
