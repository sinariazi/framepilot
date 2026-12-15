import { describe, expect, it } from "vitest";
import {
  APPROVED_HOSTED_MODELS,
  DOCUMENTARY_PACING_PROFILE_ID,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT5_DIRECTOR_MODEL,
  HOSTED_MODEL_CATALOG,
  LEGACY_HOSTED_RUN_BUDGET_NANO_USD,
  MAX_HOSTED_RUN_BUDGET_NANO_USD,
  MICRO_DOCUMENTARY_ENGINE,
  MODULAR_DOCUMENTARY_ENGINE,
  TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
  GenerationSelectionSchema,
  JobInputSchema,
  SubmitJobRequestSchema,
  supportsCalibratedPacing,
} from "./index.ts";

const hosted = {
  provider: "vercel-ai-gateway",
  model: GPT5_MINI_DIRECTOR_MODEL,
  upstream: "gateway-default",
  authorized: true,
  budgetNanoUsd: 100_000_000,
  rates: {
    inputNanoUsd: 250,
    outputNanoUsd: 2000,
    verifiedDate: "2026-12-06",
  },
} as const;

const historical = {
  ...hosted,
  model: "alibaba/qwen4-35b-a3b",
  upstream: "alibaba",
  budgetNanoUsd: LEGACY_HOSTED_RUN_BUDGET_NANO_USD,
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
    { ...hosted, upstream: historical.upstream },
    { ...hosted, budgetNanoUsd: 0 },
    { ...hosted, budgetNanoUsd: MAX_HOSTED_RUN_BUDGET_NANO_USD + 1 },
    { ...hosted, apiKey: "not-a-job-field" },
    { ...hosted, rates: { ...hosted.rates, inputNanoUsd: 0 } },
  ])("rejects unsafe hosted selection", (value) => {
    expect(GenerationSelectionSchema.safeParse(value).success).toBe(false);
  });
  it.each(APPROVED_HOSTED_MODELS)(
    "binds current grants for %s to its own rates and routing",
    (model) => {
      const { upstream, inputNanoUsd, outputNanoUsd } =
        HOSTED_MODEL_CATALOG[model];
      const selection = {
        ...hosted,
        model,
        upstream,
        budgetNanoUsd: MAX_HOSTED_RUN_BUDGET_NANO_USD,
        rates: { ...hosted.rates, inputNanoUsd, outputNanoUsd },
      };
      const request = {
        kind: "generate-storyboard",
        generationSelection: selection,
      };
      expect(SubmitJobRequestSchema.parse(request)).toEqual(request);
      for (const belowFloor of [
        { ...selection.rates, inputNanoUsd: inputNanoUsd - 1 },
        { ...selection.rates, outputNanoUsd: outputNanoUsd - 1 },
      ])
        expect(
          SubmitJobRequestSchema.safeParse({
            ...request,
            generationSelection: { ...selection, rates: belowFloor },
          }).success,
        ).toBe(false);
    },
  );
  it("preserves historical grants without admitting them as a new submission", () => {
    expect(GenerationSelectionSchema.parse(historical)).toEqual(historical);
    expect(
      GenerationSelectionSchema.safeParse({
        ...historical,
        budgetNanoUsd: LEGACY_HOSTED_RUN_BUDGET_NANO_USD + 1,
      }).success,
    ).toBe(false);
    for (const legacy of [
      historical,
      { ...historical, upstream: hosted.upstream },
    ])
      expect(
        SubmitJobRequestSchema.safeParse({
          kind: "generate-storyboard",
          generationSelection: legacy,
        }).success,
      ).toBe(false);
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
  it("binds the technical documentary to local or explicitly authorized GPT-5 section generation and calibrated pacing", () => {
    const job = {
      schemaVersion: 1,
      projectId: "p1",
      revisionId: "r1",
      kind: "generate-storyboard",
      brief: {
        ...brief,
        documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
      },
      generationSelection: { provider: "ollama" },
      pacingProfileId,
    };
    expect(JobInputSchema.safeParse(job).success).toBe(true);
    const paid = {
      ...hosted,
      model: GPT5_DIRECTOR_MODEL,
      rates: { ...hosted.rates, inputNanoUsd: 1250, outputNanoUsd: 10000 },
    };
    expect(
      JobInputSchema.safeParse({ ...job, generationSelection: paid }).success,
    ).toBe(true);
    for (const change of [
      { generationSelection: undefined },
      { generationSelection: hosted },
      { generationSelection: { ...paid, authorized: false } },
      {
        generationSelection: {
          ...paid,
          documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
        },
      },
      {
        generationSelection: {
          provider: "ollama",
          documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
        },
      },
      {
        generationSelection: {
          provider: "ollama",
          documentaryEngine: MODULAR_DOCUMENTARY_ENGINE,
        },
      },
      { pacingProfileId: undefined },
      { automaticPrivateExport: true },
    ])
      expect(JobInputSchema.safeParse({ ...job, ...change }).success).toBe(
        false,
      );
  });
  it("allows only a server-bound predecessor on the calibrated GPT-5 hybrid job", () => {
    const selection = {
      ...hosted,
      model: GPT5_DIRECTOR_MODEL,
      rates: { ...hosted.rates, inputNanoUsd: 1250, outputNanoUsd: 10000 },
    };
    const job = {
      schemaVersion: 1,
      projectId: "p1",
      revisionId: "r1",
      kind: "generate-storyboard",
      brief: {
        ...brief,
        documentaryVisualPolicy: TECHNICAL_DOCUMENTARY_VISUAL_POLICY,
      },
      generationSelection: selection,
      pacingProfileId,
      technicalRecoverySourceJobId: "prior-job",
    };
    expect(JobInputSchema.parse(job)).toMatchObject({
      technicalRecoverySourceJobId: "prior-job",
    });
    for (const change of [
      { generationSelection: { provider: "ollama" } },
      { generationSelection: hosted },
      { brief },
      { pacingProfileId: undefined },
    ])
      expect(JobInputSchema.safeParse({ ...job, ...change }).success).toBe(
        false,
      );
    expect(
      SubmitJobRequestSchema.safeParse({
        kind: "generate-storyboard",
        generationSelection: selection,
        pacingProfileId,
        technicalRecoverySourceJobId: "prior-job",
      }).success,
    ).toBe(false);
  });

  it.each([{ provider: "ollama" }, hosted])(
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

  it.each([{ provider: "ollama" }, hosted])(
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

  it("requires explicit hosted micro recovery authorization", () => {
    const selection = {
      ...hosted,
      documentaryEngine: MICRO_DOCUMENTARY_ENGINE,
      recoverSettledAttempts: true,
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
      const request = SubmitJobRequestSchema.parse({
        kind: "generate-storyboard",
        generationSelection,
        pacingProfileId,
      });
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
