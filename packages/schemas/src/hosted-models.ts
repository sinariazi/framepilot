import { z } from "zod";

export const ACTIVE_HOSTED_MODELS = [
  "openai/gpt-5-mini",
  "openai/gpt-oss-120b",
  "openai/gpt-5.2",
] as const;
export const ActiveHostedModelSchema = z.enum(ACTIVE_HOSTED_MODELS);
export const VISUAL_MODEL_LABELS = {
  "qwen3:4b": "Qwen3 4B (local)",
  "openai/gpt-5-mini": "GPT-5 mini (routine hosted candidate)",
  "openai/gpt-oss-120b": "GPT-OSS 120B (economy hosted candidate)",
  "openai/gpt-5.2": "GPT-5.2 (complex hosted candidate)",
} as const;
export const ActiveVisualModelSchema = z.enum([
  "qwen3:4b",
  ...ACTIVE_HOSTED_MODELS,
]);

// Immutable identifiers for old profiles/receipts, not execution choices.
export const RETIRED_QWEN4_MODEL = "alibaba/qwen4-35b-a3b";
export const RETIRED_SOL_MODEL = "openai/gpt-6.2-sol";
export const RETIRED_DEEPSEEK_MODEL = "deepseek/deepseek-v3.2-thinking";
