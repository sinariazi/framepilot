import { z } from "zod";
import { MAX_HOSTED_RUN_BUDGET_NANO_USD } from "@framepilot/schemas";
import type { GatewayRates } from "./gateway.ts";
import { AiError } from "./types.ts";

const count = z.number().int().min(0).max(1_000_000_000);
const positive = count.min(1);
const cost = z.number().int().min(0).max(MAX_HOSTED_RUN_BUDGET_NANO_USD);
const Reserved = z.strictObject({
  event: z.literal("reserved"),
  request: positive,
  inputTokenAllowance: positive,
  outputTokenAllowance: positive,
  reservedNanoUsd: cost.min(1),
});
const Settled = z.strictObject({
  event: z.literal("settled"),
  request: positive,
  promptTokens: count,
  outputTokens: count,
  reasoningTokens: count.optional(),
  estimatedNanoUsd: cost,
});

function require(condition: unknown): asserts condition {
  if (!condition)
    throw new AiError("INVALID_REQUEST", "Unreconciled hosted micro usage.");
}

const Timeout = z.strictObject({
  event: z.literal("unknown"),
  request: positive,
  code: z.literal("TIMEOUT"),
});

function reconcile(
  journal: string,
  rates: GatewayRates,
  budgetNanoUsd: number,
  allowTimeout: boolean,
) {
  require(
    Number.isSafeInteger(budgetNanoUsd) &&
      budgetNanoUsd > 0 &&
      budgetNanoUsd <= MAX_HOSTED_RUN_BUDGET_NANO_USD &&
      Number.isSafeInteger(rates.inputNanoUsd) &&
      rates.inputNanoUsd > 0 &&
      Number.isSafeInteger(rates.outputNanoUsd) &&
      rates.outputNanoUsd > 0,
  );
  require(journal.length <= 2 * 1024 * 1024 && journal.endsWith("\n"));
  const lines = journal.slice(0, -1).split("\n");
  require(lines.length > 0 && lines.length % 2 === 0);
  let reservedNanoUsd = 0;
  let estimatedNanoUsd = 0;
  let unknownRequests = 0;
  let unknownReservedNanoUsd = 0;
  for (let index = 0; index < lines.length; index += 2) {
    const reservation = Reserved.safeParse(JSON.parse(lines[index]!));
    require(reservation.success);
    const r = reservation.data;
    require(
      r.request === index / 2 + 1 &&
        r.inputTokenAllowance >= 32768 &&
        r.outputTokenAllowance <= 16384 &&
        r.reservedNanoUsd ===
          r.inputTokenAllowance * rates.inputNanoUsd +
            r.outputTokenAllowance * rates.outputNanoUsd,
    );
    reservedNanoUsd += r.reservedNanoUsd;
    require(reservedNanoUsd <= budgetNanoUsd);
    const value: unknown = JSON.parse(lines[index + 1]!);
    const timeout = Timeout.safeParse(value);
    if (allowTimeout && timeout.success) {
      require(timeout.data.request === r.request);
      unknownRequests++;
      unknownReservedNanoUsd += r.reservedNanoUsd;
      continue;
    }
    const settlement = Settled.safeParse(value);
    require(settlement.success);
    const s = settlement.data;
    require(
      s.request === r.request &&
        s.promptTokens <= r.inputTokenAllowance &&
        s.outputTokens <= r.outputTokenAllowance &&
        (s.reasoningTokens === undefined ||
          s.reasoningTokens <= s.outputTokens) &&
        s.estimatedNanoUsd ===
          s.promptTokens * rates.inputNanoUsd +
            s.outputTokens * rates.outputNanoUsd,
    );
    estimatedNanoUsd += s.estimatedNanoUsd;
  }
  return {
    requests: lines.length / 2,
    reservedNanoUsd,
    estimatedNanoUsd,
    unknownRequests,
    unknownReservedNanoUsd,
  };
}

// Default production and ordinary retained-journal recovery remain settled-only.
export function reconcileMicroUsage(
  journal: string,
  rates: GatewayRates,
  budgetNanoUsd: number,
) {
  const { requests, reservedNanoUsd, estimatedNanoUsd } = reconcile(
    journal,
    rates,
    budgetNanoUsd,
    false,
  );
  return { requests, reservedNanoUsd, estimatedNanoUsd };
}

// Explicit detached or active-job recovery: count every timeout's full reservation,
// never invent a settlement or refund. Reported usage excludes unknowns.
export function reconcileTimeoutUsage(
  journal: string,
  rates: GatewayRates,
  budgetNanoUsd: number,
) {
  return reconcile(journal, rates, budgetNanoUsd, true);
}
