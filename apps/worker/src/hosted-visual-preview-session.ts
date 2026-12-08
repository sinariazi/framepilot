import { closeSync, fsyncSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  AiError,
  GatewayProvider,
  GATEWAY_MODEL,
  loadGatewayApiKey,
  type AiProvider,
  type GenerationRequest,
  type GenerationResult,
} from "@framepilot/ai";

// Detached FP-060 only. Rates are the conservative previously recorded
// FP-061 accounting rates, not a claim about the current invoice.
const rates = {
  inputNanoUsd: 60,
  outputNanoUsd: 480,
  verifiedDate: "2026-12-06",
};
const budgetNanoUsd = 100_000_000;
const maxRequests = 22;
const spacingMs = 15000;

export function openHostedVisualPreview(
  root: string,
  tmp: string,
  out: string,
) {
  if (
    process.env.FP060_HOSTED_PREVIEW_AUTHORIZED !== "1" ||
    process.env.FP060_HOSTED_PREVIEW_BUDGET_NANO_USD !== String(budgetNanoUsd)
  )
    throw new AiError(
      "INVALID_REQUEST",
      "Explicit FP-060 paid consent required.",
    );
  const apiKey = loadGatewayApiKey(root);
  // A new evidence directory cannot reset the paid authorization.
  const marker = join(tmp, "fp060-hosted-caption-v1-authorization.json");
  const journal = openSync(join(out, "usage.jsonl"), "wx", 0o600);
  try {
    const gateway = new GatewayProvider({
      authorized: true,
      apiKey,
      model: GATEWAY_MODEL,
      rates,
      budgetNanoUsd,
      timeoutMs: 180000,
      recordUsage(event) {
        writeFileSync(journal, JSON.stringify(event) + "\n");
        fsyncSync(journal);
      },
    });
    const authorization = openSync(marker, "wx", 0o600);
    try {
      writeFileSync(
        authorization,
        JSON.stringify({
          evidence: out,
          ...gateway.summary(),
          maxRequests,
          spacingMs,
        }) + "\n",
      );
      fsyncSync(authorization);
    } finally {
      closeSync(authorization);
    }
    let previousStart: number | undefined;
    const provider: AiProvider = {
      listModels: (signal) => gateway.listModels(signal),
      unload: () => gateway.unload(),
      async generate<T>(
        request: GenerationRequest<T>,
      ): Promise<GenerationResult<T>> {
        const usage = gateway.summary();
        if (usage.blocked || usage.requests >= maxRequests)
          throw new AiError(
            "INVALID_REQUEST",
            "Hosted qualification is blocked.",
          );
        if (previousStart !== undefined) {
          const wait = spacingMs - (performance.now() - previousStart);
          if (wait > 0)
            await delay(wait, undefined, { signal: request.signal });
        }
        previousStart = performance.now();
        return gateway.generate(request);
      },
    };
    return {
      provider,
      summary: () => gateway.summary(),
      close: () => closeSync(journal),
    };
  } catch (error) {
    closeSync(journal);
    throw error;
  }
}
