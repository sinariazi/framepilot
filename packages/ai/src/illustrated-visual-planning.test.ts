import { describe, expect, it } from "vitest";
import type {
  AiProvider,
  GenerationRequest,
  GenerationResult,
} from "./types.ts";
import { AiError } from "./types.ts";
import { proposeIllustratedVisualPlanV1 } from "./illustrated-visual-planning.ts";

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
    { id: "b", startMs: 1000, endMs: 2000, text: "Process it." },
  ],
};
const valid = {
  objects: ["browser", "server"],
  beats: [
    { object: 0, action: "send", target: 1 },
    { object: 1, action: "process", target: -1 },
  ],
};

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
      if (!parsed.success) throw new AiError("SCHEMA_INVALID", "Invalid plan.");
      return {
        data: parsed.data,
        model: "qwen3:4b",
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  return { provider, calls };
}

describe("illustrated visual director provider boundary", () => {
  it("uses only caption content and a bounded structured generation request", async () => {
    const { provider, calls } = fake([valid]);
    const result = await proposeIllustratedVisualPlanV1(provider, source, {
      model: "qwen3:4b",
    });
    expect(result.wire).toEqual(valid);
    expect(result.plan).toEqual({
      version: 1,
      title: "Visual explanation",
      objects: [
        { kind: "browser", label: "Browser" },
        { kind: "server", label: "Server" },
      ],
      beats: [
        { object: 0, action: "send", target: 1 },
        { object: 1, action: "process", target: null },
      ],
    });
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.model).toBe("qwen3:4b");
    expect(calls[0]!.maxAttempts).toBe(1);
    const prompt = calls[0]!.messages
      .map((message) => message.content)
      .join(" ");
    expect(prompt).toContain("Send a request.");
    expect(prompt).not.toContain(source.audioSha256);
    expect(prompt).not.toContain("audioAssetId");
  });

  it("retries semantic invalidity once without switching models", async () => {
    const invalid = structuredClone(valid);
    invalid.beats[0]!.object = 3;
    const { provider, calls } = fake([invalid, valid]);
    const result = await proposeIllustratedVisualPlanV1(provider, source, {
      model: "qwen3:4b",
    });
    expect(result.attempts).toBe(2);
    expect(calls.map((call) => call.model)).toEqual(["qwen3:4b", "qwen3:4b"]);
  });

  it("assigns distinct labels to repeated asset kinds", async () => {
    const response = {
      objects: ["server", "server"],
      beats: [
        { object: 0, action: "send", target: 1 },
        { object: 1, action: "process", target: -1 },
      ],
    };
    const { provider } = fake([response]);
    const result = await proposeIllustratedVisualPlanV1(provider, source);
    expect(result.plan.objects.map((object) => object.label)).toEqual([
      "Server 1",
      "Server 2",
    ]);
  });

  it("rejects unexpected free-text fields rather than repairing them", async () => {
    const response = { ...valid, title: "Unexpected title" };
    const { provider, calls } = fake([response, response]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, source),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(calls).toHaveLength(2);
  });

  it("fails closed after the bounded repair attempt", async () => {
    const { provider, calls } = fake([{}, {}]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, source),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(calls).toHaveLength(2);
  });

  it("does not retry unknown completion or unavailable providers", async () => {
    const { provider, calls } = fake([new AiError("UNAVAILABLE", "Offline.")]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, source),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(calls).toHaveLength(1);
  });

  it("validates source before calling the provider", async () => {
    const { provider, calls } = fake([valid]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, {
        ...source,
        audioDurationMs: 3000,
      }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
