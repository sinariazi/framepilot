import { z } from "zod";
import type { GatewayRates } from "./gateway.ts";
import { AiError } from "./types.ts";

const count = z.number().int().min(0).max(1_000_000_000);
const positive = count.min(1);
const Reserved = z.strictObject({
  event: z.literal("reserved"),
  request: positive,
  inputTokenAllowance: positive,
  outputTokenAllowance: positive,
  reservedNanoUsd: positive,
});
const Settled = z.strictObject({
  event: z.literal("settled"),
  request: positive,
  promptTokens: count,
  outputTokens: count,
  reasoningTokens: count.optional(),
  estimatedNanoUsd: count,
});

function require(condition: unknown): asserts condition {
  if (!condition)
    throw new AiError("INVALID_REQUEST", "Unreconciled hosted micro usage.");
}

// Only completely settled, sequential journals can fund a continuation.
// Unknown, missing, duplicate, out-of-order or mismatched records fail closed.
export function reconcileMicroUsage(
  journal: string,
  rates: GatewayRates,
  budgetNanoUsd: number,
) {
  require(
    Number.isSafeInteger(budgetNanoUsd) &&
      budgetNanoUsd > 0 &&
      budgetNanoUsd <= 1_000_000_000 &&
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
  for (let index = 0; index < lines.length; index += 2) {
    const reservation = Reserved.safeParse(JSON.parse(lines[index]!));
    const settlement = Settled.safeParse(JSON.parse(lines[index + 1]!));
    require(reservation.success && settlement.success);
    const r = reservation.data;
    const s = settlement.data;
    require(
      r.request === index / 2 + 1 &&
        s.request === r.request &&
        r.inputTokenAllowance >= 32768 &&
        r.outputTokenAllowance <= 16384 &&
        r.reservedNanoUsd ===
          r.inputTokenAllowance * rates.inputNanoUsd +
            r.outputTokenAllowance * rates.outputNanoUsd &&
        s.promptTokens <= r.inputTokenAllowance &&
        s.outputTokens <= r.outputTokenAllowance &&
        (s.reasoningTokens === undefined ||
          s.reasoningTokens <= s.outputTokens) &&
        s.estimatedNanoUsd ===
          s.promptTokens * rates.inputNanoUsd +
            s.outputTokens * rates.outputNanoUsd,
    );
    reservedNanoUsd += r.reservedNanoUsd;
    estimatedNanoUsd += s.estimatedNanoUsd;
    require(reservedNanoUsd <= budgetNanoUsd);
  }
  return {
    requests: lines.length / 2,
    reservedNanoUsd,
    estimatedNanoUsd,
  };
}
