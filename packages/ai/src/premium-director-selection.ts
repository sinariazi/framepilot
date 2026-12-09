import { z } from "zod";
import { PREMIUM_GATEWAY_MODEL } from "./gateway.ts";

// Private authoring contract, separate from the legacy production selection.
export const PremiumDirectorSelectionSchema = z.strictObject({
  model: z.literal(PREMIUM_GATEWAY_MODEL),
  provider: z.literal("vercel-ai-gateway"),
  upstream: z.literal("openai"),
  authorized: z.literal(true),
  budgetNanoUsd: z.number().int().min(1).max(1_000_000_000),
  rates: z.strictObject({
    inputNanoUsd: z.number().int().min(2000).max(1_000_000),
    outputNanoUsd: z.number().int().min(10000).max(1_000_000),
    verifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
});
