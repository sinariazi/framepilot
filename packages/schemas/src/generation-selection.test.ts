import { describe, expect, it } from "vitest";
import {
  DOCUMENTARY_PACING_PROFILE_ID,
  MICRO_DOCUMENTARY_ENGINE,
  MODULAR_DOCUMENTARY_ENGINE,
  GenerationSelectionSchema,
  JobInputSchema,
  SubmitJobRequestSchema,
  supportsCalibratedPacing,
} from "./index.ts";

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
  it("decodes legacy authorization but rejects new hosted queue submissions", () => {
    expect(GenerationSelectionSchema.parse(hosted)).toEqual(hosted);
    expect(
      SubmitJobRequestSchema.safeParse({
        kind: "generate-storyboard",
        generationSelection: hosted,
      }).success,
    ).toBe(false);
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

describe("documentary pacing selection", () => {
  const pacingProfileId = DOCUMENTARY_PACING_PROFILE_ID;
  const brief = {
    schemaVersion: 1,
    topic: "HTTP requests",
    audience: "Beginners",
    tone: "educational",
    language: "en",
    targetDurationSec: 900,
    format: { width: 1920, height: 1080, fps: 30 },
    themeId: "minimal-ink",
  };
  it.each([{ provider: "ollama" }])(
    "preserves explicit pacing in the submission and persisted job (%#)",
    (generationSelection) => {
      const request = SubmitJobRequestSchema.parse({
        kind: "generate-storyboard",
        generationSelection,
        pacingProfileId,
      });
      const job = JobInputSchema.parse({
        ...request,
        schemaVersion: 1,
        projectId: "p1",
        revisionId: "r1",
        brief,
      });
      expect(JSON.parse(JSON.stringify(job)).pacingProfileId).toBe(
        pacingProfileId,
      );
      expect(request).toMatchObject({ generationSelection, pacingProfileId });
    },
  );

  it.each([{ provider: "ollama" }])(
    "persists the selected micro engine without changing provider authorization (%#)",
    (generationSelection) => {
      const selection = {
        ...generationSelection,
        documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
      };
      const request = SubmitJobRequestSchema.parse({
        kind: "generate-storyboard",
        generationSelection: selection,
        pacingProfileId,
      });
      const job = JobInputSchema.parse({
        ...request,
        schemaVersion: 1,
        projectId: "p1",
        revisionId: "r1",
        brief,
      });
      expect(JSON.parse(JSON.stringify(job)).generationSelection).toEqual(
        selection,
      );
      expect(
        GenerationSelectionSchema.safeParse({
          ...selection,
          documentaryEngine: "unknown",
        }).success,
      ).toBe(false);
    },
  );

  it("round-trips an old hosted micro recovery authorization without accepting a new submission", () => {
    const selection = {
      ...hosted,
      documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
      recoverSettledAttempts: true,
    };
    const request = {
      kind: "generate-storyboard" as const,
      generationSelection: selection,
      pacingProfileId,
    };
    expect(SubmitJobRequestSchema.safeParse(request).success).toBe(false);
    const job = JobInputSchema.parse({
      ...request,
      schemaVersion: 1,
      projectId: "p1",
      revisionId: "r1",
      brief,
    });
    expect(JSON.parse(JSON.stringify(job)).generationSelection).toEqual(
      selection,
    );
    for (const invalid of [
      { ...hosted, recoverSettledAttempts: true },
      { ...selection, recoverSettledAttempts: false },
      { ...selection, authorized: false },
      {
        provider: "ollama",
        documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
        recoverSettledAttempts: true,
      },
    ])
      expect(GenerationSelectionSchema.safeParse(invalid).success).toBe(false);
  });

  it.each([{ provider: "ollama" }, hosted])(
    "round-trips an explicit modular job without altering provider authorization (%#)",
    (provider) => {
      const generationSelection = {
        ...provider,
        documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
      };
      const request = {
        kind: "generate-storyboard" as const,
        generationSelection,
        pacingProfileId,
      };
      expect(SubmitJobRequestSchema.safeParse(request).success).toBe(false);
      const job = {
        ...request,
        schemaVersion: 1,
        projectId: "p1",
        revisionId: "r1",
        brief,
      };
      expect(JobInputSchema.parse(JSON.parse(JSON.stringify(job)))).toEqual(
        job,
      );
      expect(
        SubmitJobRequestSchema.safeParse({
          ...request,
          pacingProfileId: undefined,
        }).success,
      ).toBe(false);
      for (const change of [
        { pacingProfileId: undefined },
        { brief: { ...brief, language: "de" } },
        { brief: { ...brief, targetDurationSec: 120 } },
      ])
        expect(JobInputSchema.safeParse({ ...job, ...change }).success).toBe(
          false,
        );
    },
  );

  it("does not apply the micro recovery authorization to a modular job", () => {
    expect(
      GenerationSelectionSchema.safeParse({
        ...hosted,
        documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
        recoverSettledAttempts: true,
      }).success,
    ).toBe(false);
  });

  it("rejects unknown profiles, extra fields and non-generation selection", () => {
    for (const request of [
      { kind: "generate-storyboard", pacingProfileId: "unknown" },
      { kind: "generate-storyboard", pacingProfileId, wordsPerMinute: 200 },
      { kind: "prepare-media", pacingProfileId },
      { kind: "render", pacingProfileId },
    ])
      expect(SubmitJobRequestSchema.safeParse(request).success).toBe(false);
  });

  it("limits the calibrated planning scope to supported English documentary briefs", () => {
    expect(supportsCalibratedPacing(brief)).toBe(true);
    expect(
      supportsCalibratedPacing({
        ...brief,
        language: "en-US",
        targetDurationSec: 1200,
      }),
    ).toBe(true);
    for (const change of [
      { language: "de" },
      { targetDurationSec: 30 },
      { targetDurationSec: 899 },
    ])
      expect(supportsCalibratedPacing({ ...brief, ...change })).toBe(false);
  });
});
