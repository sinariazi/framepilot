import { closeSync, fsyncSync, openSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import {
  ChannelQualityModeSchema,
  GatewayProvider,
  GATEWAY_MODEL,
  OllamaProvider,
  planQualityChannelScene,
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
import { openChannelQualityJournal } from "./channel-narration-journal.ts";
import type { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";

type Narration = Pick<ReturnType<typeof createChannelNarrationWorkflow>, "get">;
type Scope = { projectId: string; revisionId: string; sceneId: string };
const json = (input: unknown) => JSON.parse(JSON.stringify(input));
const hash = (input: unknown) => artifactHash(json(input));

// Private Worker authoring entry point. The operator owns the run directory,
// signing key and authorization. Never expose it as a client signing service.
// A directory permits one execution, including a failed/unknown paid attempt.
export async function runChannelQualityDirector(input: {
  narration: Narration;
  scope: Scope;
  narrationReceiptSha256: string;
  mode: unknown;
  selection?: unknown;
  apiKey?: string;
  localModelDigest?: string;
  directory: string;
  key: Uint8Array;
  signal?: AbortSignal;
  // Trusted test/transport dependencies, not public request fields.
  localProvider?: AiProvider;
  fetchImpl?: typeof fetch;
}) {
  const scope = {
    projectId: IdSchema.parse(input.scope.projectId),
    revisionId: IdSchema.parse(input.scope.revisionId),
    sceneId: IdSchema.parse(input.scope.sceneId),
  };
  const mode = ChannelQualityModeSchema.parse(input.mode);
  const narrationReceiptSha256 = checkedCacheKey(input.narrationReceiptSha256);
  const selection =
    mode === "local-only"
      ? undefined
      : GenerationSelectionSchema.parse(input.selection);
  if (
    (mode === "local-only" &&
      (input.selection !== undefined || input.apiKey !== undefined)) ||
    (mode !== "local-only" &&
      (selection?.provider !== "vercel-ai-gateway" ||
        selection.documentaryEngine ||
        selection.recoverSettledAttempts ||
        !input.apiKey))
  )
    throw new Error("Explicit budgeted hosted authorization required.");
  const signal = AbortSignal.any([
    ...(input.signal ? [input.signal] : []),
    AbortSignal.timeout(900000),
  ]);
  signal.throwIfAborted();
  const journal = await openChannelQualityJournal(input.directory, input.key);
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
    mode === "hosted-first"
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
    ...scope,
    narrationReceiptSha256,
    revisionSha256: receipt.revisionSha256,
    profileSha256: receipt.profileSha256,
    mode,
    localModelDigest: localDigest,
    selection: selection ?? null,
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
    await checkLocal();
    const candidateSha256s: string[] = [];
    const result = await planQualityChannelScene(
      { local, hosted },
      receipt.source,
      bound.snapshot.profile,
      receipt.reference,
      mode,
      signal,
      async (candidate, index) => {
        signal.throwIfAborted();
        if (index === 0 && local) await checkLocal();
        const sha256 = await journal.seal(
          json({
            kind: "channel-quality-candidate",
            identity,
            index,
            candidate,
            usage,
          }),
        );
        candidateSha256s.push(sha256);
      },
    );
    await checkLocal();
    const summary = hosted?.summary() ?? null;
    if (summary?.blocked || summary?.unknownRequests)
      throw new Error("Unreconciled hosted director usage.");
    if (
      summary &&
      selection?.provider === "vercel-ai-gateway" &&
      usage.length
    ) {
      const reconciled = reconcileMicroUsage(
        usage.map((event) => JSON.stringify(event) + "\n").join(""),
        selection.rates,
        selection.budgetNanoUsd,
      );
      if (
        reconciled.requests !== summary.requests ||
        reconciled.reservedNanoUsd !== summary.reservedNanoUsd ||
        reconciled.estimatedNanoUsd !== summary.estimatedReportedUsageNanoUsd
      )
        throw new Error("Hosted director usage reconciliation failed.");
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
      kind: "channel-quality-run",
      identity,
      candidateSha256s,
      result,
      summary,
      usage,
    });
    const sha256 = await journal.seal(evidence);
    return { sha256, evidence, result, summary };
  } finally {
    if (usageFd !== undefined) closeSync(usageFd);
  }
}
