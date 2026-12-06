import { describe, expect, it } from "vitest";
import { GenerationSelectionSchema, SubmitJobRequestSchema } from "./index.ts";

const hosted = {
  provider: "vercel-ai-gateway",
  model: "alibaba/qwen4-35b-a3b",
  upstream: "alibaba",
  authorized: true,
  budgetNanoUsd: 100_000_000,
  rates: {
    inputNanoUsd: 100,
    outputNanoUsd: 360,
    verifiedDate: "2026-12-06",
  },
} as const;

describe("generation provider authorization", () => {
  it("preserves old requests and accepts an explicit local selection", () => {
    expect(
      SubmitJobRequestSchema.parse({ kind: "generate-storyboard" }),
    ).toEqual({ kind: "generate-storyboard" });
    expect(GenerationSelectionSchema.parse({ provider: "ollama" })).toEqual({
      provider: "ollama",
    });
  });
  it("binds a hosted job to its explicit non-secret authorization", () => {
    expect(
      SubmitJobRequestSchema.parse({
        kind: "generate-storyboard",
        generationSelection: hosted,
      }),
    ).toEqual({ kind: "generate-storyboard", generationSelection: hosted });
  });
  it.each([
    { ...hosted, authorized: false },
    { ...hosted, model: "other/model" },
    { ...hosted, upstream: "other" },
    { ...hosted, budgetNanoUsd: 0 },
    { ...hosted, budgetNanoUsd: 1_000_000_001 },
    { ...hosted, apiKey: "not-a-job-field" },
    { ...hosted, rates: { ...hosted.rates, inputNanoUsd: 0 } },
  ])("rejects unsafe hosted selection", (value) => {
    expect(GenerationSelectionSchema.safeParse(value).success).toBe(false);
  });
  it("rejects provider configuration on media jobs", () => {
    expect(
      SubmitJobRequestSchema.safeParse({
        kind: "prepare-media",
        generationSelection: hosted,
      }).success,
    ).toBe(false);
  });
});
