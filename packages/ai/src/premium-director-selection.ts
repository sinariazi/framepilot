import { z } from "zod";
import {
  ActiveHostedGenerationIdentitySchema,
  HOSTED_MODEL_CATALOG,
  LEGACY_HOSTED_RUN_BUDGET_NANO_USD,
} from "@framepilot/schemas";

// Private authoring contract for separately budgeted director requests.
export const PremiumDirectorSelectionSchema = z
  .strictObject({
    ...ActiveHostedGenerationIdentitySchema.shape,
    provider: z.literal("vercel-ai-gateway"),
    authorized: z.literal(true),
    budgetNanoUsd: z
      .number()
      .int()
      .min(1)
      .max(LEGACY_HOSTED_RUN_BUDGET_NANO_USD),
    rates: z.strictObject({
      inputNanoUsd: z.number().int().min(1).max(1_000_000),
      outputNanoUsd: z.number().int().min(1).max(1_000_000),
      verifiedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  })
  .superRefine(({ model, rates }, ctx) => {
    const config = HOSTED_MODEL_CATALOG[model];
    if (
      rates.inputNanoUsd < config.inputNanoUsd ||
      rates.outputNanoUsd < config.outputNanoUsd
    )
      ctx.addIssue({
        code: "custom",
        path: ["rates"],
        message:
          "Director rates must cover the selected model's reservation floors.",
      });
  });
