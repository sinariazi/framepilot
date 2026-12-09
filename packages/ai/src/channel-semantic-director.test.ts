import { describe, expect, it, vi } from "vitest";
import { reusableBeatFixture } from "../../schemas/src/channel-visual-beats.fixture.ts";
import {
  semanticPlan,
  semanticProfile,
  semanticReference,
  semanticSource,
} from "../../schemas/src/channel-semantic-plan.fixture.ts";
import { planSemanticChannelScene } from "./channel-semantic-director.ts";
import {
  GATEWAY_MODEL,
  PREMIUM_GATEWAY_MODEL,
  DEEPSEEK_DIRECTOR_MODEL,
  GPT52_DIRECTOR_MODEL,
  GPT5_MINI_DIRECTOR_MODEL,
  GPT_OSS_DIRECTOR_MODEL,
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

function fake(model: string, responses: unknown[]) {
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
  return { provider, calls };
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
      visualBeats: fixture.layoutTrack.visualBeats,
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
    expect(result.candidates[0]?.presentation?.layoutTrack.visualBeats).toEqual(
      proposal.visualBeats,
    );
    const reviewed = JSON.parse(
      provider.calls.mock.calls[1]![0].messages[1]!.content,
    );
    expect(reviewed.visualBeats).toEqual(proposal.visualBeats);
    const noBeats = fake("qwen3:4b", [{ ...proposal, visualBeats: undefined }]);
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
        const result = await plan(
          { premium: selected.provider, premiumModel: model },
          "premium-first",
        );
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
    const premium = fake(PREMIUM_GATEWAY_MODEL, [directed, positive]);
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
      { premium: premium.provider },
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
  it("keeps the explicit DeepSeek model for proposal and review", async () => {
    const deepseek = fake(DEEPSEEK_DIRECTOR_MODEL, [proposal, positive]);
    const result = await plan(
      { premium: deepseek.provider, premiumModel: DEEPSEEK_DIRECTOR_MODEL },
      "premium-first",
    );
    expect(result.status).toBe("review-required");
    expect(result.candidates[0]?.model).toBe(DEEPSEEK_DIRECTOR_MODEL);
    expect(deepseek.calls).toHaveBeenCalledTimes(2);
    for (const [request] of deepseek.calls.mock.calls) {
      expect(request).toMatchObject({
        model: DEEPSEEK_DIRECTOR_MODEL,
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
    const premium = fake(PREMIUM_GATEWAY_MODEL, [invalid, directed, positive]);
    const result = await planSemanticChannelScene(
      { premium: premium.provider },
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
    const hosted = fake(GATEWAY_MODEL, []);
    const result = await plan(
      { local: local.provider, hosted: hosted.provider },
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
    const hosted = fake(GATEWAY_MODEL, [proposal, positive]);
    const result = await plan(
      { local: local.provider, hosted: hosted.provider },
      "quality-first",
    );
    expect(result.candidates[0]?.failure?.stage).toBe("compile");
    expect(result.selected).toBe(1);
    expect(hosted.calls).toHaveBeenCalledTimes(2);
  });

  it("escalates rejected hosted plans to premium with review feedback", async () => {
    const hosted = fake(GATEWAY_MODEL, [
      proposal,
      negative,
      proposal,
      negative,
    ]);
    const premium = fake(PREMIUM_GATEWAY_MODEL, [proposal, positive]);
    const result = await plan(
      { hosted: hosted.provider, premium: premium.provider },
      "hosted-first",
    );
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
    const hosted = fake(GATEWAY_MODEL, [
      new AiError("HTTP_ERROR", "Unknown.", 503),
    ]);
    const premium = fake(PREMIUM_GATEWAY_MODEL, []);
    await expect(
      plan(
        { hosted: hosted.provider, premium: premium.provider },
        "hosted-first",
      ),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    const rejected = fake(GATEWAY_MODEL, [proposal, negative]);
    await expect(
      plan(
        { hosted: rejected.provider, premium: premium.provider },
        "hosted-first",
        async () => {
          throw new AiError("SCHEMA_INVALID", "Journal failure.");
        },
      ),
    ).rejects.toThrow("Journal failure.");
    expect(rejected.calls).toHaveBeenCalledTimes(2);
    expect(premium.calls).not.toHaveBeenCalled();
  });

  it("allows explicit premium-first and rejects disallowed assets", async () => {
    const invalid = {
      ...proposal,
      objects: [{ kind: "person", label: "Person" }, ...objects.slice(1)],
    };
    const premium = fake(PREMIUM_GATEWAY_MODEL, [invalid, proposal, positive]);
    const result = await plan({ premium: premium.provider }, "premium-first");
    expect(result.candidates[0]?.failure?.stage).toBe("compile");
    expect(result.selected).toBe(1);
    expect(premium.calls).toHaveBeenCalledTimes(3);
  });
});
