import { z } from "zod";

// Only Gemma may generate new local content. Preserve old artifact identities.
export const APPROVED_LOCAL_MODEL = "gemma4:12b";
export const LEGACY_LOCAL_MODEL = "qwen3:4b";
export const GPT_OSS_DIRECTOR_MODEL = "openai/gpt-oss-120b";
export const GPT5_MINI_DIRECTOR_MODEL = "openai/gpt-5-mini";
export const GPT5_DIRECTOR_MODEL = "openai/gpt-5";
export const GPT52_DIRECTOR_MODEL = "openai/gpt-5.2";

export const APPROVED_HOSTED_MODELS = [
  GPT_OSS_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT5_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
] as const;
export const ApprovedHostedModelSchema = z.enum(APPROVED_HOSTED_MODELS);
export type ApprovedHostedModel = z.infer<typeof ApprovedHostedModelSchema>;

const LEGACY_GENERATION_HOSTED_MODEL = "alibaba/qwen4-35b-a3b";
export type HistoricalHostedModel = typeof LEGACY_GENERATION_HOSTED_MODEL;
export const LEGACY_HOSTED_GENERATION_IDENTITY = {
  model: LEGACY_GENERATION_HOSTED_MODEL,
  upstream: "alibaba",
} as const;

// Each run still requires its own cap. The range accommodates cumulative
// conservative reservations for all chapters of a hosted documentary.
export const MAX_HOSTED_RUN_BUDGET_NANO_USD = 100_000_000_000;
export const LEGACY_HOSTED_RUN_BUDGET_NANO_USD = 1_000_000_000;

const gatewayDefaults = {
  upstream: "gateway-default",
  timeoutMs: 420000,
  sendReasoning: true,
} as const;
// Conservative reservation floors from the recorded model qualification.
// The caller must supply a fresh dated rate snapshot at or above these floors.
export const HOSTED_MODEL_CATALOG = {
  [GPT_OSS_DIRECTOR_MODEL]: {
    ...gatewayDefaults,
    label: "GPT-OSS 120B",
    role: "Economical structured generation",
    inputNanoUsd: 350,
    outputNanoUsd: 750,
    maxOutputTokens: 8000,
    directorOutputTokens: 8000,
    jsonMode: true,
  },
  [GPT5_MINI_DIRECTOR_MODEL]: {
    ...gatewayDefaults,
    label: "GPT-5 mini",
    role: "Routine creative generation",
    inputNanoUsd: 250,
    outputNanoUsd: 2000,
    maxOutputTokens: 16384,
    directorOutputTokens: 8192,
    jsonMode: false,
  },
  // Vercel catalog 2026-12-15: $1.25/$10 per million tokens.
  // Playground availability is owner-reported; real adapter qualification is pending.
  [GPT5_DIRECTOR_MODEL]: {
    ...gatewayDefaults,
    label: "GPT-5",
    role: "Technical authoring candidate",
    inputNanoUsd: 1250,
    outputNanoUsd: 10000,
    maxOutputTokens: 16384,
    directorOutputTokens: 8192,
    jsonMode: false,
  },
  [GPT52_DIRECTOR_MODEL]: {
    ...gatewayDefaults,
    label: "GPT-5.2",
    role: "Complex storytelling and documentary planning",
    inputNanoUsd: 1750,
    outputNanoUsd: 14000,
    maxOutputTokens: 16384,
    directorOutputTokens: 8192,
    jsonMode: false,
  },
} as const;

export function isApprovedHostedModel(
  model: string,
): model is ApprovedHostedModel {
  return Object.hasOwn(HOSTED_MODEL_CATALOG, model);
}

// Professional authoring choices for the shared technical documentary route.
export function isTechnicalDocumentaryHostedModel(model: string) {
  return model === GPT5_DIRECTOR_MODEL || model === GPT52_DIRECTOR_MODEL;
}

export const ActiveHostedGenerationIdentitySchema = z.object({
  model: ApprovedHostedModelSchema,
  upstream: z.literal(gatewayDefaults.upstream),
});
export const HistoricalHostedGenerationIdentitySchema = z.object({
  model: z.literal(LEGACY_HOSTED_GENERATION_IDENTITY.model),
  upstream: z.literal(LEGACY_HOSTED_GENERATION_IDENTITY.upstream),
});
export const HostedGenerationIdentitySchema = z.union([
  ActiveHostedGenerationIdentitySchema,
  HistoricalHostedGenerationIdentitySchema,
]);
