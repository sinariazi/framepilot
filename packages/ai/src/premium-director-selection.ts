import { z } from "zod";
import {
  advancedDirectorModels,
  DEEPSEEK_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
  PREMIUM_GATEWAY_MODEL,
  type AdvancedGatewayModel,
} from "./gateway.ts";

const common = {
  provider: z.literal("vercel-ai-gateway"),
  authorized: z.literal(true),
  budgetNanoUsd: z.number().int().min(1).max(1_000_000_000),
};
const verifiedDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function selection<M extends AdvancedGatewayModel>(model: M) {
  const config = advancedDirectorModels[model];
  return z.strictObject({
    ...common,
    model: z.literal(model),
    upstream: z.literal(config.upstream),
    rates: z.strictObject({
      inputNanoUsd: z.number().int().min(config.inputNanoUsd).max(1_000_000),
      outputNanoUsd: z.number().int().min(config.outputNanoUsd).max(1_000_000),
      verifiedDate,
    }),
  });
}

// Private authoring contract, separate from legacy production selection.
export const PremiumDirectorSelectionSchema = z.discriminatedUnion("model", [
  selection(PREMIUM_GATEWAY_MODEL),
  selection(DEEPSEEK_DIRECTOR_MODEL),
  selection(GPT52_DIRECTOR_MODEL),
  selection(GPT5_MINI_DIRECTOR_MODEL),
  selection(GPT_OSS_DIRECTOR_MODEL),
]);
