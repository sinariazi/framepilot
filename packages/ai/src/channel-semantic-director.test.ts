import { describe, expect, it, vi } from "vitest";
import {
  directorContractRegressionFixture,
  explicitTransferReviewFixture,
} from "../../schemas/src/channel-director-regression.fixture.ts";
import { reusableBeatFixture } from "../../schemas/src/channel-visual-beats.fixture.ts";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../schemas/src/channel-semantic-plan.fixture.ts";
import { planSemanticChannelScene } from "./channel-semantic-director.ts";
import {
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
  GatewayProvider,
  GatewayReservationError,
  directorGenerationLimits,
} from "./gateway.ts";
import { AiError, type AiProvider, type GenerationRequest } from "./types.ts";

const { title, objects, cues } = semanticPlan;
const proposal = { title, objects, cues };
const positive = {
  progression: "coherent",
  captions: semanticSource.captions.map(({ id }) => ({
    captionId: id,
    verdict: "covered",
    reason: "Synthetic review.",
  })),
};
const negative = {
  ...positive,
  progression: "incomplete",
  captions: positive.captions.map((entry, i) =>
    i === 2 ? { ...entry, verdict: "missing" } : entry,
  ),
};

function fake<M extends string>(model: M, responses: unknown[]) {
  const calls = vi.fn<(request: GenerationRequest<unknown>) => void>();
  const provider: AiProvider = {
    async listModels() {
      return [];
    },
    async unload() {
      return;
    },
    async generate<T>(request: GenerationRequest<T>) {
      calls(request as GenerationRequest<unknown>);
      const value = responses[calls.mock.calls.length - 1];
      if (value instanceof Error) throw value;
      const parsed = request.validator.safeParse(value);
      if (!parsed.success)
        throw new AiError("SCHEMA_INVALID", "Invalid fixture response.");
      return {
        data: parsed.data,
        model,
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  return { model, provider, calls };
}

const plan = (
  deps: Parameters<typeof planSemanticChannelScene>[0],
  mode: string,
  onCandidate?: Parameters<typeof planSemanticChannelScene>[6],
) =>
  planSemanticChannelScene(
    deps,
    semanticSource,
    semanticProfile,
    semanticReference,
    mode,
    undefined,
    onCandidate,
  );

describe("semantic director integration", () => {
  it("reviews the actual explicit transfer intervals instead of empty base events", async () => {
    const { profile, reference, source, proposal } =
      explicitTransferReviewFixture();
    const reviewed = {
      progression: "coherent",
      captions: source.captions.map(({ id }) => ({
        captionId: id,
        verdict: "covered",
        reason: "Synthetic evidence audit.",
      })),
    };
    const premium = fake(GPT52_DIRECTOR_MODEL, [proposal, reviewed]);
    const result = await planSemanticChannelScene(
      { premium },
      source,
      profile,
      reference,
      "premium-first",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(result.status).toBe("review-required");
    expect(premium.calls).toHaveBeenCalledTimes(2);
    const audit = premium.calls.mock.calls[1]![0];
    const input = JSON.parse(audit.messages[1]!.content);
    expect(input.plan).not.toHaveProperty("cues");
    expect(input.phases[4]).not.toHaveProperty("event");
    expect(input.phases[4]).not.toHaveProperty("replayed");
    expect(input.phases[4].renderedSegments).toMatchObject([
      {
        fromFrame: 406,
        toFrameExclusive: 453,
        transfer: { from: 0, to: 1, origin: "explicit-beat" },
      },
      {
        fromFrame: 453,
        toFrameExclusive: 491,
        transfer: { from: 1, to: 2, origin: "explicit-beat" },
      },
    ]);
    expect(input.phases[5].renderedSegments).toMatchObject([
      {
        fromFrame: 491,
        toFrameExclusive: 500,
        transfer: { from: 1, to: 2, origin: "explicit-beat" },
      },
      {
        fromFrame: 500,
        toFrameExclusive: 547,
        transfer: { from: 2, to: 1, origin: "explicit-beat" },
      },
    ]);
    expect(input.phases[6].renderedSegments).toMatchObject([
      {
        fromFrame: 547,
        toFrameExclusive: 647,
        transfer: { from: 1, to: 0, origin: "explicit-beat" },
      },
    ]);
    expect(input.phases[2].renderedSegments[0].action.kind).toBe("goal");
    expect(input.phases[3].renderedSegments[0].action.kind).toBe("operation");
    // A genuine editorial rejection must still block even when transfers
    // are present. A positive mock is not proof of actual model compliance.
    const rejected = {
      ...reviewed,
      progression: "incomplete",
      captions: reviewed.captions.map((cue) =>
        cue.captionId === "cue-4"
          ? { ...cue, verdict: "misleading" }
          : cue,
      ),
    };
    const negative = fake(GPT52_DIRECTOR_MODEL, [
      proposal,
      rejected,
      proposal,
      rejected,
    ]);
    const blocked = await planSemanticChannelScene(
      { premium: negative },
      source,
      profile,
      reference,
      "premium-first",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(blocked.status).toBe("blocked");
    expect(blocked.selected).toBeNull();
    expect(blocked.candidates[1]?.reasons).toContain("COVERAGE:cue-4");
  });

  // Synthetic response sequence, using the existing authored timing and the
  // observed missing-return pattern, never a live provider request.
  function budgetFixture(budgetNanoUsd: number) {
    const fixture = directorContractRegressionFixture();
    const { source, corrected } = fixture;
    const incomplete = {
      ...corrected,
      cues: corrected.cues.map((cue) =>
        cue.captionId === "cue-6"
          ? {
              ...cue,
              event: {
                kind: "delivered",
                from: 1,
                to: 2,
                label: "Query",
              },
            }
          : cue,
      ),
      visualBeats: {
        ...corrected.visualBeats,
        beats: corrected.visualBeats.beats.map((beat) =>
          beat.captionId === "cue-6" && beat.kind === "communication"
            ? { ...beat, transfers: null }
            : beat,
        ),
      },
    };
    const accepted = {
      progression: "coherent",
      captions: source.captions.map(({ id }) => ({
        captionId: id,
        verdict: "covered",
        reason: "Synthetic coverage audit.",
      })),
    };
    const rejected = {
      progression: "incomplete",
      captions: accepted.captions.map((cue) =>
        cue.captionId === "cue-6"
          ? {
              ...cue,
              verdict: "misleading",
              reason: "External reply is missing.",
            }
          : cue,
      ),
    };
    const fetchImpl = vi.fn<typeof fetch>();
    for (const response of [incomplete, rejected, corrected, accepted])
      fetchImpl.mockResolvedValueOnce(
        Response.json({
          model: GPT52_DIRECTOR_MODEL,
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify(response),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 100 },
        }),
      );
    const recordUsage = vi.fn();
    const provider = new GatewayProvider({
      authorized: true,
      premiumAuthorized: true,
      purpose: "director",
      apiKey: "test-key-not-real",
      model: GPT52_DIRECTOR_MODEL,
      rates: {
        inputNanoUsd: 1750,
        outputNanoUsd: 14000,
        verifiedDate: new Date().toISOString().slice(0, 10),
      },
      budgetNanoUsd,
      fetchImpl,
      recordUsage,
    });
    const onCandidate = vi.fn(async () => {});
    const run = () =>
      planSemanticChannelScene(
        { premium: { provider, model: GPT52_DIRECTOR_MODEL } },
        fixture.source,
        fixture.profile,
        fixture.reference,
        "premium-first",
        undefined,
        onCandidate,
        true,
        undefined,
        true,
      );
    return { run, provider, fetchImpl, recordUsage, onCandidate };
  }

  it("does not start an unreviewable repair under a three-request ceiling", async () => {
    const test = budgetFixture(520_000_000);
    const result = await test.run();
    expect(result).toMatchObject({
      status: "blocked",
      selected: null,
      budgetLimited: true,
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]?.reasons).toEqual([
      "CAUSAL_PROGRESSION",
      "COVERAGE:cue-6",
    ]);
    expect(test.fetchImpl).toHaveBeenCalledTimes(2);
    expect(test.onCandidate).toHaveBeenCalledTimes(1);
    expect(test.provider.summary()).toMatchObject({
      requests: 2,
      reservedNanoUsd: 344_064_000,
      unknownRequests: 0,
      blocked: false,
    });
    expect(test.recordUsage).toHaveBeenCalledTimes(4);
  });

  it("permits a fully reviewed four-request repair without changing caps", async () => {
    const test = budgetFixture(700_000_000);
    const result = await test.run();
    expect(result).toMatchObject({
      status: "review-required",
      selected: 1,
    });
    expect(result).not.toHaveProperty("budgetLimited");
    expect(test.fetchImpl).toHaveBeenCalledTimes(4);
    expect(test.onCandidate).toHaveBeenCalledTimes(2);
    expect(test.provider.summary()).toMatchObject({
      requests: 4,
      reservedNanoUsd: 688_128_000,
      unknownRequests: 0,
    });
    expect(
      result.candidates[1]?.presentation?.layoutTrack.visualBeats?.beats[5],
    ).toMatchObject({
      kind: "communication",
      transfers: [
        { from: 1, to: 2, kind: "delivered" },
        { from: 2, to: 1, kind: "delivered" },
      ],
    });
    expect(String(test.fetchImpl.mock.calls[0]![1]?.body)).toContain(
      "A to B, B to C, C to B, then B to A",
    );
  });

  it("blocks before any proposal if even one reviewed pair cannot fit", async () => {
    const test = budgetFixture(344_063_999);
    const result = await test.run();
    expect(result).toMatchObject({
      status: "blocked",
      selected: null,
      budgetLimited: true,
      candidates: [],
    });
    expect(test.fetchImpl).not.toHaveBeenCalled();
    expect(test.recordUsage).not.toHaveBeenCalled();
  });

  it("records an exact pre-send budget refusal as unreviewed, not accepted", async () => {
    const { profile, reference, source, corrected } =
      directorContractRegressionFixture();
    const premium = fake(GPT52_DIRECTOR_MODEL, [
      corrected,
      new GatewayReservationError(172_032_000, 1),
    ]);
    const result = await planSemanticChannelScene(
      { premium },
      source,
      profile,
      reference,
      "premium-first",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(result).toMatchObject({
      status: "blocked",
      selected: null,
      budgetLimited: true,
    });
    expect(result.candidates[0]).toMatchObject({
      status: "rejected",
      reasons: ["BUDGET_EXHAUSTED"],
      failure: { stage: "review", code: "INVALID_REQUEST" },
      plan: { objects: corrected.objects },
    });
    expect(premium.calls).toHaveBeenCalledTimes(2);
  });

  it("preserves transfer overlap rejection and reviews a complete three-actor repair", async () => {
    const { profile, reference, source, overlapping, corrected } =
      directorContractRegressionFixture();
    const reviewed = {
      progression: "coherent",
      captions: source.captions.map(({ id }) => ({
        captionId: id,
        verdict: "covered",
        reason: "Synthetic coverage audit.",
      })),
    };
    const premium = fake(GPT52_DIRECTOR_MODEL, [
      overlapping,
      corrected,
      reviewed,
    ]);
    const result = await planSemanticChannelScene(
      { premium },
      source,
      profile,
      reference,
      "premium-first",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(result.status).toBe("review-required");
    expect(result.candidates[0]?.failure).toMatchObject({
      stage: "compile",
      issues: ["A visual beat cannot obscure a semantic transfer."],
    });
    expect(result.candidates[1]?.plan?.objects).toEqual(corrected.objects);
    expect(result.candidates[1]?.presentation?.layoutTrack).not.toHaveProperty(
      "cinematic",
    );
    expect(premium.calls).toHaveBeenCalledTimes(3);
    const repair = premium.calls.mock.calls[1]![0];
    expect(repair.messages[0]?.content).toContain(
      "Repair the full causal sequence",
    );
    expect(repair.messages[0]?.content).toContain("cinematic:null");
    expect(JSON.parse(repair.messages[1]!.content).previousCandidate).toEqual(
      result.candidates[0],
    );
    const audit = premium.calls.mock.calls[2]![0];
    expect(audit.messages[0]?.content).toContain(
      "event is a supported internal shot",
    );
    const input = JSON.parse(audit.messages[1]!.content);
    expect(input.phases[4]).toMatchObject({
      startFrame: 406,
      spokenEndFrame: 491,
      renderedSegments: [
        { transfer: { from: 0, to: 1, origin: "semantic-event" } },
      ],
    });
    expect(input.visualBeats.beats[5].transfers).toEqual([
      { from: 1, to: 2, kind: "delivered", label: "Query" },
      { from: 2, to: 1, kind: "delivered", label: "Status" },
    ]);
    expect(input.compiledVisualBeatWindows[5]).toMatchObject({
      index: 5,
      start: 491,
      spokenEnd: 547,
      end: 547,
    });
  });

  it("still blocks a structurally valid but causally incomplete repair", async () => {
    const { profile, reference, source, overlapping, missingService } =
      directorContractRegressionFixture();
    const reviewed = {
      progression: "incomplete",
      captions: source.captions.map(({ id }) => ({
        captionId: id,
        verdict: ["cue-2", "cue-6"].includes(id) ? "missing" : "covered",
        reason: "Synthetic coverage audit.",
      })),
    };
    const premium = fake(GPT52_DIRECTOR_MODEL, [
      overlapping,
      missingService,
      reviewed,
    ]);
    const result = await planSemanticChannelScene(
      { premium },
      source,
      profile,
      reference,
      "premium-first",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(result.status).toBe("blocked");
    expect(result.selected).toBeNull();
    expect(result.candidates[1]?.reasons).toEqual([
      "CAUSAL_PROGRESSION",
      "COVERAGE:cue-2",
      "COVERAGE:cue-6",
    ]);
    expect(premium.calls).toHaveBeenCalledTimes(3);
  });

  it("uses the reusable visual grammar in both proposal and review without substituting authored motion", async () => {
    const fixture = reusableBeatFixture(1);
    const proposal = {
      title: fixture.plan.title,
      objects: fixture.plan.objects,
      cues: fixture.plan.cues.map((cue) => ({
        ...cue,
        framing: { kind: "wide" },
      })),
      cinematic: fixture.layoutTrack.cinematic,
      visualBeats: { ...fixture.layoutTrack.visualBeats!, version: 2 },
    };
    const assessed = {
      progression: "coherent",
      captions: fixture.source.captions.map(({ id }) => ({
        captionId: id,
        verdict: "covered",
        reason: "Synthetic fixture audit",
      })),
    };
    const provider = fake("qwen3:4b", [proposal, assessed]);
    const result = await planSemanticChannelScene(
      { local: provider.provider },
      fixture.source,
      fixture.profile,
      fixture.reference,
      "local-only",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(result.status).toBe("review-required");
    expect(result.version).toBe("channel-editorial-director-1.6.3");
    expect(result.candidates[0]?.presentation?.layoutTrack.visualBeats).toEqual(
      proposal.visualBeats,
    );
    expect(provider.calls.mock.calls[0]![0].messages[0]?.content).toContain(
      "visualBeats {version:2,beats:[...]}",
    );
    const reviewed = JSON.parse(
      provider.calls.mock.calls[1]![0].messages[1]!.content,
    );
    expect(reviewed.visualBeats).toEqual(proposal.visualBeats);
    const noBeats = fake("qwen3:4b", [
      { ...proposal, visualBeats: undefined },
      { ...proposal, visualBeats: { ...proposal.visualBeats, version: 1 } },
    ]);
    const blocked = await planSemanticChannelScene(
      { local: noBeats.provider },
      fixture.source,
      fixture.profile,
      fixture.reference,
      "local-only",
      undefined,
      undefined,
      true,
      undefined,
      true,
    );
    expect(blocked.status).toBe("blocked");
  });

  for (const model of [
    GPT52_DIRECTOR_MODEL,
    GPT5_MINI_DIRECTOR_MODEL,
    GPT_OSS_DIRECTOR_MODEL,
  ] as const) {
    it(
      "keeps the selected model for proposal and review: " + model,
      async () => {
        const selected = fake(model, [proposal, positive]);
        const result = await plan({ premium: selected }, "premium-first");
        expect(result.status).toBe("review-required");
        expect(result.candidates[0]?.model).toBe(model);
        expect(selected.calls).toHaveBeenCalledTimes(2);
        for (const [request] of selected.calls.mock.calls)
          expect(request).toMatchObject({
            model,
            ...directorGenerationLimits(model),
          });
      },
    );
  }
  it("offers profile-bound reusable worlds and surrounding measured narrative to the selected model", async () => {
    const profile = structuredClone(semanticProfile);
    profile.revision += 3;
    profile.channel.visual.editorialPack = {
      version: 1,
      allowedAssets: ["gateway", "queue", "memory"],
      allowedWorlds: ["system-workspace-v2"],
      scenery: { backdrops: ["equipment-hall-v1"] },
    };
    const cinematic = {
      world: "system-workspace-v2",
      backdrop: "equipment-hall-v1",
      shots: [
        {
          fromCaptionId: cues[0]!.captionId,
          camera: "workspace",
          intake: false,
        },
        {
          fromCaptionId: cues[2]!.captionId,
          camera: "exchange",
          intake: false,
        },
      ],
    };
    const directed = {
      ...proposal,
      objects: [
        { kind: "gateway", label: "Gateway" },
        { kind: "queue", label: "Pending requests" },
        { kind: "memory", label: "Context" },
      ],
      cues: cues.map((cue) => ({ ...cue, framing: { kind: "wide" } })),
      cinematic,
    };
    const premium = fake(GPT52_DIRECTOR_MODEL, [directed, positive]);
    const narrative = {
      topic: "How a reliable service works",
      sceneIndex: 1,
      scenes: [
        { id: "opening", narration: "The request begins." },
        { id: semanticSource.sceneId, narration: "A service responds." },
        { id: "conclusion", narration: "A system stops." },
      ],
    };
    const result = await planSemanticChannelScene(
      { premium },
      semanticSource,
      profile,
      { ...semanticReference, presetVersion: profile.revision },
      "premium-first",
      undefined,
      undefined,
      true,
      narrative,
    );
    expect(result.status).toBe("review-required");
    expect(result.candidates[0]?.presentation?.layoutTrack.cinematic).toEqual(
      cinematic,
    );
    const request = JSON.parse(
      premium.calls.mock.calls[0]![0].messages[1]!.content,
    );
    expect(request.narrative.scenes).toHaveLength(3);
    expect(request.captions[0].startMs).toBe(
      semanticSource.captions[0]!.startMs,
    );
    expect(request.channel.scenery.backdrops).toMatchObject([
      { backdrop: "equipment-hall-v1" },
    ]);
  });
  it("keeps the explicit economy model and limits for proposal and review", async () => {
    const economy = fake(GPT_OSS_DIRECTOR_MODEL, [proposal, positive]);
    const result = await plan({ premium: economy }, "premium-first");
    expect(result.status).toBe("review-required");
    expect(result.candidates[0]?.model).toBe(GPT_OSS_DIRECTOR_MODEL);
    expect(economy.calls).toHaveBeenCalledTimes(2);
    for (const [request] of economy.calls.mock.calls) {
      expect(request).toMatchObject({
        model: GPT_OSS_DIRECTOR_MODEL,
        maxTokens: 8000,
        think: true,
        timeoutMs: 420000,
      });
    }
  });

  it("binds a profile-allowed cinematic sequence to the same semantic plan and reviewer", async () => {
    const profile = structuredClone(semanticProfile);
    profile.revision++;
    profile.channel.visual.editorialPack = {
      version: 1,
      allowedAssets: ["ai-agent", "tool", "memory"],
      allowedWorlds: ["system-workspace-v1"],
    };
    const cinematic = {
      world: "system-workspace-v1",
      shots: [
        {
          fromCaptionId: cues[0]!.captionId,
          camera: "workspace",
          intake: false,
        },
        {
          fromCaptionId: cues[2]!.captionId,
          camera: "exchange",
          intake: false,
        },
      ],
    };
    const directed = {
      ...proposal,
      objects: [
        { kind: "ai-agent", label: "Controller" },
        { kind: "tool", label: "Tool" },
        { kind: "memory", label: "Context" },
      ],
      cues: cues.map((cue) => ({ ...cue, framing: { kind: "wide" } })),
      cinematic,
    };
    const local = fake("qwen3:4b", [directed, positive]);
    const result = await planSemanticChannelScene(
      { local: local.provider },
      semanticSource,
      profile,
      { ...semanticReference, presetVersion: profile.revision },
      "local-only",
      undefined,
      undefined,
      true,
    );
    expect(result.status).toBe("review-required");
    expect(result.candidates[0]?.presentation?.layoutTrack.cinematic).toEqual(
      cinematic,
    );
    const review = JSON.parse(
      local.calls.mock.calls[1]![0].messages[1]!.content,
    );
    expect(review.cinematic).toEqual(cinematic);
    expect(review.channel.worlds).toMatchObject([
      { world: "system-workspace-v1" },
    ]);
  });

  it("reviews real editorial layout, direction and shot options and rejects incompatible choices", async () => {
    const feedback = {
      kind: "feedback-loop",
      order: [0, 1, 2],
      trace: true,
      spaciousLoop: true,
      personAppearance: null,
    };
    const directed = {
      ...proposal,
      cues: cues.map((cue, i) => ({
        ...cue,
        framing: { kind: "wide" },
        ...(i === cues.length - 1
          ? {
              event: { kind: "none" },
              framing: feedback,
            }
          : {}),
      })),
    };
    const invalid = {
      ...directed,
      cues: directed.cues.map((cue, i) =>
        i === 1
          ? {
              ...cue,
              framing: {
                kind: "cause-effect",
                order: [0, 1, 2],
                stablePair: false,
                trace: true,
                personAppearance: null,
              },
            }
          : cue,
      ),
    };
    const premium = fake(GPT52_DIRECTOR_MODEL, [invalid, directed, positive]);
    const result = await planSemanticChannelScene(
      { premium },
      semanticSource,
      semanticProfile,
      semanticReference,
      "premium-first",
      undefined,
      undefined,
      true,
    );
    expect(result.candidates[0]?.failure?.stage).toBe("compile");
    expect(result.candidates[0]?.failure?.issues).toEqual([
      "Editorial relationship layouts require a non-transfer wide shot.",
    ]);
    const validator = premium.calls.mock.calls[0]![0].validator;
    for (const framing of [
      { kind: "wide", object: 0 },
      { kind: "wide", deskAction: "work" },
      { kind: "event" },
    ])
      expect(
        validator.safeParse({
          ...directed,
          cues: [{ ...directed.cues[0], framing }, ...directed.cues.slice(1)],
        }).success,
      ).toBe(false);
    expect(result.status).toBe("review-required");
    expect(result.candidates[1]?.presentation?.choreography.cues[0]?.shot).toBe(
      "event",
    );
    expect(
      result.candidates[1]?.presentation?.layoutTrack.cues.at(-1),
    ).toMatchObject({
      layout: "feedback-loop",
      order: [0, 1, 2],
      trace: true,
    });
    const review = JSON.parse(
      premium.calls.mock.calls[2]![0].messages[1]!.content,
    );
    expect(review.phases.at(-1).layout).toMatchObject({
      layout: "feedback-loop",
      order: [0, 1, 2],
      trace: true,
    });
    expect(review.plan.cues[0]).not.toHaveProperty("shot");
  });

  it("compiles explicit uncertainty and expected events before reviewing", async () => {
    const local = fake("qwen3:4b", [proposal, positive]);
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, []);
    const result = await plan(
      { local: local.provider, hosted },
      "quality-first",
    );
    expect(result.status).toBe("review-required");
    expect(result.candidates[0]?.plan).toEqual(semanticPlan);
    expect(hosted.calls).not.toHaveBeenCalled();
    const context = JSON.parse(
      local.calls.mock.calls[0]![0].messages[1]!.content,
    );
    expect(context.renderer.events.expected).toContain("no moving");
    expect(JSON.stringify(context)).not.toContain(semanticSource.audioSha256);
    const review = JSON.parse(
      local.calls.mock.calls[1]![0].messages[1]!.content,
    );
    expect(review.phases[1].states[0]).toBe("uncertain");
    expect(review.phases[2].event.kind).toBe("expected");
    expect(review.phases[3].replayed).toBe(false);
  });

  it("escalates structurally invalid local plans to the authorized hosted tier", async () => {
    const invalid = { ...proposal, cues: [...cues].reverse() };
    const local = fake("qwen3:4b", [invalid]);
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [proposal, positive]);
    const result = await plan(
      { local: local.provider, hosted },
      "quality-first",
    );
    expect(result.candidates[0]?.failure?.stage).toBe("compile");
    expect(result.selected).toBe(1);
    expect(hosted.calls).toHaveBeenCalledTimes(2);
  });

  it("escalates rejected hosted plans to premium with review feedback", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      proposal,
      negative,
      proposal,
      negative,
    ]);
    const premium = fake(GPT52_DIRECTOR_MODEL, [proposal, positive]);
    const result = await plan({ hosted, premium }, "hosted-first");
    expect(result.selected).toBe(2);
    expect(result.candidates[1]?.reasons).toContain("COVERAGE:cue-3");
    const prompt = JSON.parse(
      premium.calls.mock.calls[0]![0].messages[1]!.content,
    );
    expect(prompt.previousCandidate.review).toEqual(negative);
    expect(premium.calls).toHaveBeenCalledTimes(2);
  });

  it("blocks annotation-only plans even after favorable review", async () => {
    const staticPlan = {
      ...proposal,
      cues: cues.map((cue) => ({
        ...cue,
        updates: [],
        event: { kind: "none" },
      })),
    };
    const local = fake("qwen3:4b", [staticPlan, positive]);
    const result = await plan({ local: local.provider }, "local-only");
    expect(result.status).toBe("blocked");
    expect(result.candidates[0]?.reasons).toEqual(["NO_SEMANTIC_CHANGE"]);
  });

  it("does not escalate after unknown transport or failed durable recording", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      new AiError("HTTP_ERROR", "Unknown.", 503),
    ]);
    const premium = fake(GPT52_DIRECTOR_MODEL, []);
    await expect(
      plan({ hosted, premium }, "hosted-first"),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    const rejected = fake(GPT5_MINI_DIRECTOR_MODEL, [proposal, negative]);
    await expect(
      plan({ hosted: rejected, premium }, "hosted-first", async () => {
        throw new AiError("SCHEMA_INVALID", "Journal failure.");
      }),
    ).rejects.toThrow("Journal failure.");
    expect(rejected.calls).toHaveBeenCalledTimes(2);
    expect(premium.calls).not.toHaveBeenCalled();
  });

  it("allows explicit premium-first and rejects disallowed assets", async () => {
    const invalid = {
      ...proposal,
      objects: [{ kind: "person", label: "Person" }, ...objects.slice(1)],
    };
    const premium = fake(GPT52_DIRECTOR_MODEL, [invalid, proposal, positive]);
    const result = await plan({ premium }, "premium-first");
    expect(result.candidates[0]?.failure?.stage).toBe("compile");
    expect(result.selected).toBe(1);
    expect(premium.calls).toHaveBeenCalledTimes(3);
  });
});
