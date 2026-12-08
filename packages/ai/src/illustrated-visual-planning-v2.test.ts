import { describe, expect, it } from "vitest";
import type {
  AiProvider,
  GenerationRequest,
  GenerationResult,
} from "./types.ts";
import { AiError } from "./types.ts";
import { proposeIllustratedVisualPlanV2 } from "./illustrated-visual-planning-v2.ts";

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
      });
      const response = responses[calls.length - 1];
      if (response instanceof Error) throw response;
      const parsed = request.validator.safeParse(response);
      if (!parsed.success)
        throw new AiError("SCHEMA_INVALID", "Invalid choice.");
      return {
        data: parsed.data,
        model: "qwen3:4b",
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
      model: "qwen3:4b",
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
      model: "qwen3:4b",
    });
    expect(result.attempts).toBe(3);
    expect(result.decisions.map((item) => item.attempt)).toEqual([1, 2]);
    expect(calls.every((call) => call.model === "qwen3:4b")).toBe(true);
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
