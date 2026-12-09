import { describe, expect, it, vi } from "vitest";
import { RETIRED_QWEN4_MODEL, type GatewayProvider } from "@framepilot/ai";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  JobInputSchema,
  MODULAR_DOCUMENTARY_ENGINE,
} from "@framepilot/schemas";
import { type QueueJob, type WorkflowService } from "@framepilot/storage";
import { modularGenerationCompletion } from "./modular-generation-completion.ts";

type Usage = ReturnType<GatewayProvider["summary"]>;
type Assembly = Parameters<typeof modularGenerationCompletion>[2];

function fixture() {
  const rates = {
    inputNanoUsd: 60,
    outputNanoUsd: 480,
    verifiedDate: "2026-12-07",
  };
  const input = JobInputSchema.parse({
    schemaVersion: 1,
    projectId: "project",
    revisionId: "revision",
    kind: "generate-storyboard",
    brief: {
      schemaVersion: 1,
      topic: "HTTP",
      audience: "Beginners",
      tone: "educational",
      language: "en",
      targetDurationSec: 900,
      format: { width: 1920, height: 1080, fps: 30 },
      themeId: "minimal-ink",
    },
    pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID,
    generationSelection: {
      provider: "vercel-ai-gateway",
      model: RETIRED_QWEN4_MODEL,
      upstream: "alibaba",
      documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
      authorized: true,
      budgetNanoUsd: 750_000_000,
      rates,
    },
  });
  const now = new Date().toISOString();
  const job: QueueJob = {
    id: "job",
    input,
    status: "running",
    attempt: 1,
    maxAttempts: 1,
    progress: 90,
    leaseToken: "lease",
    availableAt: now,
    createdAt: now,
    updatedAt: now,
  };
  const usage: Usage = {
    provider: "vercel-ai-gateway",
    model: RETIRED_QWEN4_MODEL,
    upstream: "alibaba",
    modelRevision: "unpinned-upstream",
    rates,
    budgetNanoUsd: 750_000_000,
    reservedNanoUsd: 300_000_000,
    estimatedReportedUsageNanoUsd: 3_000_000,
    requests: 193,
    unknownRequests: 0,
    blocked: false,
  };
  const completion = vi.fn();
  const service = {
    modularGenerationCompletion: completion,
  } as unknown as WorkflowService;
  // These tests exercise authorization before the transactional compiler;
  // the disposable PostgreSQL smoke independently exercises full assembly.
  const assembly = {} as Assembly;
  return { job, usage, completion, service, assembly };
}

describe("modular hosted publication preflight", () => {
  it("requires the original hosted authorization and settled usage", () => {
    const { job, usage, service, completion, assembly } = fixture();
    expect(() => modularGenerationCompletion(service, job, assembly)).toThrow(
      "reconciled usage",
    );
    expect(completion).not.toHaveBeenCalled();
    modularGenerationCompletion(service, job, assembly, usage);
    expect(completion).toHaveBeenCalledOnce();
  });

  it.each([
    { blocked: true },
    { unknownRequests: 1 },
    { budgetNanoUsd: 750_000_001 },
    { reservedNanoUsd: 750_000_001 },
    { estimatedReportedUsageNanoUsd: -1 },
    { estimatedReportedUsageNanoUsd: 300_000_001 },
    { requests: 193.5 },
    { provider: "ollama" },
    { model: "different-model" },
    {
      rates: {
        inputNanoUsd: 61,
        outputNanoUsd: 480,
        verifiedDate: "2026-12-07",
      },
    },
  ])("rejects inconsistent hosted evidence %#", (change) => {
    const { job, usage, service, completion, assembly } = fixture();
    expect(() =>
      modularGenerationCompletion(service, job, assembly, {
        ...usage,
        ...change,
      } as Usage),
    ).toThrow("reconciled usage");
    expect(completion).not.toHaveBeenCalled();
  });
});
