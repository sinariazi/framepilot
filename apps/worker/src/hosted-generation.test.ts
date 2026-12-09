import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  JobInputSchema,
  MICRO_DOCUMENTARY_ENGINE,
  MODULAR_DOCUMENTARY_ENGINE,
  RETIRED_QWEN4_MODEL,
} from "@framepilot/schemas";
import type { QueueJob, WorkflowService } from "@framepilot/storage";
import { productionHandlers } from "./production.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("historical queued hosted execution is retired", () => {
  it.each([undefined, MICRO_DOCUMENTARY_ENGINE, MODULAR_DOCUMENTARY_ENGINE])(
    "decodes old %s inputs but does not touch the Worker inference path",
    async (documentaryEngine) => {
      vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_GENERATION", "1");
      vi.stubEnv("FRAMEPILOT_ENABLE_HOSTED_RECOVERY", "1");
      vi.stubEnv("FRAMEPILOT_ENABLE_MODULAR_DOCUMENTARY", "1");
      const fetcher = vi.fn();
      vi.stubGlobal("fetch", fetcher);
      const context = vi.fn();
      const service = {
        context,
        isModularRecoveryPublicationJob: vi.fn().mockResolvedValue(false),
      } as unknown as WorkflowService;
      const input = {
        schemaVersion: 1,
        projectId: "test-project",
        revisionId: "test-revision",
        kind: "generate-storyboard",
        brief: {
          schemaVersion: 1,
          topic: "HTTP requests",
          audience: "Beginners",
          tone: "educational",
          language: "en",
          targetDurationSec: documentaryEngine ? 900 : 30,
          format: { width: 1920, height: 1080, fps: 30 },
          themeId: "minimal-ink",
        },
        ...(documentaryEngine
          ? { pacingProfileId: DOCUMENTARY_PACING_PROFILE_ID }
          : {}),
        generationSelection: {
          provider: "vercel-ai-gateway",
          model: RETIRED_QWEN4_MODEL,
          upstream: "alibaba",
          authorized: true,
          budgetNanoUsd: 100_000_000,
          documentaryEngine,
          rates: {
            inputNanoUsd: 100,
            outputNanoUsd: 360,
            verifiedDate: "2026-12-06",
          },
        },
      };
      const historical = JSON.parse(JSON.stringify(input));
      expect(JobInputSchema.parse(historical)).toEqual(historical);
      const job = {
        id: "hosted-job",
        input: JobInputSchema.parse(historical),
      } as QueueJob;
      const progress = vi.fn();
      await expect(
        productionHandlers(service)["generate-storyboard"]!({
          job,
          progress,
          signal: new AbortController().signal,
        }),
      ).rejects.toThrow("Historical hosted queue settings are read-only");
      expect(progress).not.toHaveBeenCalled();
      expect(context).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
});
