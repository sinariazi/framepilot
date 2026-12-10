import { describe, expect, it } from "vitest";
import type {
  AiProvider,
  GenerationRequest,
  GenerationResult,
} from "./types.ts";
import { AiError } from "./types.ts";
import {
  CHANNEL_VISUAL_DIRECTOR_PROMPT_VERSION,
  proposeChannelVisualPlanV1,
  proposeIllustratedVisualPlanV2,
} from "./illustrated-visual-planning-v2.ts";
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import techInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import humanInput from "../../../examples/channel-the-human-paradox.json" with { type: "json" };

const source = {
  version: 1,
  revisionId: "revision",
  sceneId: "scene",
  audioAssetId: "audio",
  audioSha256: "a".repeat(64),
  audioDurationMs: 2000,
  fps: 30,
  durationInFrames: 60,
  captions: [
    { id: "a", startMs: 0, endMs: 1000, text: "Send a request." },
    { id: "b", startMs: 1000, endMs: 2000, text: "Wait, then send again." },
  ],
};
const send = { choices: ["browser:lose:server"] };
const sequence = { choices: ["clock:wait", "browser:send:server"] };

function fake(responses: unknown[]) {
  const calls: {
    model: string | undefined;
    maxAttempts: number | undefined;
    messages: GenerationRequest<unknown>["messages"];
    jsonSchema: GenerationRequest<unknown>["jsonSchema"];
  }[] = [];
  const provider: AiProvider = {
    async listModels() {
      return [];
    },
    async unload() {
      return;
    },
    async generate<T>(
      request: GenerationRequest<T>,
    ): Promise<GenerationResult<T>> {
      calls.push({
        model: request.model,
        maxAttempts: request.maxAttempts,
        messages: request.messages,
        jsonSchema: request.jsonSchema,
      });
      const response = responses[calls.length - 1];
      if (response instanceof Error) throw response;
      const parsed = request.validator.safeParse(response);
      if (!parsed.success)
        throw new AiError("SCHEMA_INVALID", "Invalid choice.");
      return {
        data: parsed.data,
        model: "gemma4:12b",
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  return { provider, calls };
}

describe("multi-action visual director provider boundary", () => {
  it("preserves ordered model choices and stable actor identity", async () => {
    const { provider, calls } = fake([send, sequence]);
    const recorded: string[][] = [];
    const result = await proposeIllustratedVisualPlanV2(provider, source, {
      model: "gemma4:12b",
      onDecision: (decision) => {
        recorded.push(decision.choices);
      },
    });
    expect(result.plan.version).toBe(2);
    expect(result.plan.beats).toEqual([
      [{ object: 0, action: "lose", target: 1 }],
      [
        { object: 2, action: "wait", target: null },
        { object: 0, action: "send", target: 1 },
      ],
    ]);
    expect(recorded).toEqual([send.choices, sequence.choices]);
    expect(result.beats.map((beat) => beat.startFrame)).toEqual([0, 30, 45]);
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.maxAttempts === 1)).toBe(true);
    const prompt = JSON.parse(calls[1]!.messages[1]!.content);
    expect(prompt.previousChoices).toEqual(send.choices);
    expect(prompt.current).toBe("Wait, then send again.");
    expect(JSON.stringify(prompt)).not.toContain(source.audioSha256);
  });

  it("repairs an invalid array once without changing models", async () => {
    const { provider, calls } = fake([send, { choices: [] }, sequence]);
    const result = await proposeIllustratedVisualPlanV2(provider, source, {
      model: "gemma4:12b",
    });
    expect(result.attempts).toBe(3);
    expect(result.decisions.map((item) => item.attempt)).toEqual([1, 2]);
    expect(calls.every((call) => call.model === "gemma4:12b")).toBe(true);
  });

  it("rejects unrecognized actions and arbitrary timestamp fields", async () => {
    const { provider, calls } = fake([
      { choices: ["clock:send:server"] },
      { ...sequence, startFrame: 12 },
    ]);
    await expect(
      proposeIllustratedVisualPlanV2(provider, source),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(calls).toHaveLength(2);
  });

  it("does not retry unknown usage or unavailable providers", async () => {
    const { provider, calls } = fake([new AiError("TIMEOUT", "Unknown.")]);
    await expect(
      proposeIllustratedVisualPlanV2(provider, source),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(calls).toHaveLength(1);
  });

  it("rejects multiple choices when only one measured frame is available", async () => {
    const input = structuredClone(source);
    input.captions[0]!.endMs = 20;
    const { provider, calls } = fake([sequence, sequence]);
    await expect(
      proposeIllustratedVisualPlanV2(provider, input),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(calls).toHaveLength(2);
  });
});

describe("channel-scoped visual director", () => {
  const tech = ChannelProfileV1Schema.parse(techInput);
  const human = ChannelProfileV1Schema.parse(humanInput);
  const ref = (profile: typeof tech) => ({
    presetId: profile.theme.id,
    presetVersion: profile.revision,
  });
  const local = { provider: "ollama" };

  it("restricts the model catalog and schema before any request", async () => {
    const { provider, calls } = fake([send, sequence]);
    const result = await proposeChannelVisualPlanV1(
      provider,
      source,
      tech,
      ref(tech),
      local,
    );
    expect(result.promptVersion).toBe(CHANNEL_VISUAL_DIRECTOR_PROMPT_VERSION);
    expect(result.profileSnapshot).toEqual(tech);
    expect(result.theme).toEqual(tech.theme);
    expect(result.model).toBe("gemma4:12b");
    expect(result.selection).toEqual(local);
    for (const call of calls) {
      const prompt = JSON.parse(call.messages[1]!.content);
      expect(prompt.channel.allowedAssets).toEqual(
        tech.channel.visual.allowedAssets,
      );
      expect(JSON.stringify(prompt.actions)).not.toMatch(/person:|brain:/);
      expect(JSON.stringify(call.jsonSchema)).not.toMatch(/person:|brain:/);
      expect(call.model).toBe("gemma4:12b");
      expect(JSON.stringify(prompt)).not.toContain("alibaba/qwen4");
    }
  });

  it("rejects a server target even when the actor itself is allowed", async () => {
    const { provider, calls } = fake([send, send]);
    await expect(
      proposeChannelVisualPlanV1(provider, source, human, ref(human), local),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(JSON.stringify(call.jsonSchema)).not.toContain("server");
    }
  });

  it("preserves permitted psychology actions and recurring person identity", async () => {
    const { provider, calls } = fake([
      { choices: ["person:worry"] },
      { choices: ["person:avoid:browser", "person:begin:browser"] },
    ]);
    const result = await proposeChannelVisualPlanV1(
      provider,
      source,
      human,
      ref(human),
      local,
    );
    expect(result.plan.objects.map((object) => object.kind)).toEqual([
      "person",
      "browser",
    ]);
    expect(result.decisions[1]?.choices).toEqual([
      "person:avoid:browser",
      "person:begin:browser",
    ]);
    expect(calls).toHaveLength(2);
  });

  it("rejects stale and cross-channel references before inference", async () => {
    const { provider, calls } = fake([]);
    for (const reference of [ref(human), { ...ref(tech), presetVersion: 2 }]) {
      await expect(
        proposeChannelVisualPlanV1(provider, source, tech, reference, local),
      ).rejects.toThrow(/identity or version/);
    }
    expect(calls).toHaveLength(0);
  });

  it("requires explicit selection and does not infer paid authorization", async () => {
    const { provider, calls } = fake([]);
    for (const selection of [
      undefined,
      {
        provider: "vercel-ai-gateway",
        model: tech.channel.preferredVisualModel,
      },
      { provider: "vercel-ai-gateway", authorized: false },
    ]) {
      await expect(
        proposeChannelVisualPlanV1(
          provider,
          source,
          tech,
          ref(tech),
          selection,
        ),
      ).rejects.toThrow();
    }
    expect(calls).toHaveLength(0);
  });

  it("does not fall back when a separately selected hosted provider fails", async () => {
    const { provider, calls } = fake([new AiError("TIMEOUT", "Unknown.")]);
    await expect(
      proposeChannelVisualPlanV1(provider, source, tech, ref(tech), {
        provider: "vercel-ai-gateway",
        model: "openai/gpt-5-mini",
        upstream: "gateway-default",
        authorized: true,
        budgetNanoUsd: 50_000_000,
        rates: {
          inputNanoUsd: 250,
          outputNanoUsd: 2000,
          verifiedDate: "2026-12-06",
        },
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.model).toBe("openai/gpt-5-mini");
  });
});
