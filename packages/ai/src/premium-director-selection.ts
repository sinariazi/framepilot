import { z } from "zod";
import { DEEPSEEK_DIRECTOR_MODEL, PREMIUM_GATEWAY_MODEL } from "./gateway.ts";

const common = {
  provider: z.literal("vercel-ai-gateway"),
  authorized: z.literal(true),
  budgetNanoUsd: z.number().int().min(1).max(1_000_000_000),
};
const verifiedDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// Private authoring contract, separate from legacy production selection.
export const PremiumDirectorSelectionSchema = z.discriminatedUnion("model", [
  z.strictObject({
    ...common,
    model: z.literal(PREMIUM_GATEWAY_MODEL),
    upstream: z.literal("openai"),
    rates: z.strictObject({
      inputNanoUsd: z.number().int().min(2000).max(1_000_000),
      outputNanoUsd: z.number().int().min(10000).max(1_000_000),
      verifiedDate,
    }),
  }),
  z.strictObject({
    ...common,
    model: z.literal(DEEPSEEK_DIRECTOR_MODEL),
    upstream: z.literal("deepinfra"),
    rates: z.strictObject({
      inputNanoUsd: z.number().int().min(260).max(1_000_000),
      outputNanoUsd: z.number().int().min(380).max(1_000_000),
      verifiedDate,
    }),
  }),
]);
