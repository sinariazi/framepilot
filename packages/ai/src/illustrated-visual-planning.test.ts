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
const send = { choice: "browser:send:server" };
const process = { choice: "server:process" };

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

describe("caption-level visual director provider boundary", () => {
  it("assembles exact decisions without inventing actions or actors", async () => {
    const { provider, calls } = fake([send, process]);
    const recorded: string[] = [];
    const result = await proposeIllustratedVisualPlanV1(provider, source, {
      model: "qwen3:4b",
      onDecision: (decision) => {
        recorded.push(decision.choice);
      },
    });
    expect(result.plan.objects).toEqual([
      { kind: "browser", label: "Browser" },
      { kind: "server", label: "Server" },
    ]);
    expect(result.plan.beats).toEqual([
      { object: 0, action: "send", target: 1 },
      { object: 1, action: "process", target: null },
    ]);
    expect(recorded).toEqual([send.choice, process.choice]);
    expect(result.attempts).toBe(2);
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.maxAttempts === 1)).toBe(true);
    for (const [index, call] of calls.entries()) {
      const prompt = call.messages.map((message) => message.content).join(" ");
      expect(prompt).not.toContain(source.audioSha256);
      expect(prompt).not.toContain("audioAssetId");
      expect(JSON.parse(call.messages[1]!.content).current).toBe(
        source.captions[index]!.text,
      );
    }
  });

  it("retries an invalid choice once per caption", async () => {
    const { provider, calls } = fake([{}, send, process]);
    const result = await proposeIllustratedVisualPlanV1(provider, source, {
      model: "qwen3:4b",
    });
    expect(result.attempts).toBe(3);
    expect(result.decisions.map((item) => item.attempt)).toEqual([2, 1]);
    expect(calls.map((call) => call.model)).toEqual([
      "qwen3:4b",
      "qwen3:4b",
      "qwen3:4b",
    ]);
  });

  it("rejects extra fields and unsupported pairs", async () => {
    const { provider, calls } = fake([
      { ...send, title: "Unexpected title" },
      { choice: "clock:send:server" },
    ]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, source),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(calls).toHaveLength(2);
  });

  it("retains a single person identity across emotional changes", async () => {
    const { provider } = fake([
      { choice: "person:avoid:browser" },
      { choice: "person:relief" },
    ]);
    const result = await proposeIllustratedVisualPlanV1(provider, source);
    expect(result.plan.objects.map((object) => object.kind)).toEqual([
      "person",
      "browser",
    ]);
    expect(result.plan.beats.map((beat) => beat.object)).toEqual([0, 0]);
  });

  it("does not invent a second object if the model selects only one", async () => {
    const { provider } = fake([
      { choice: "person:think" },
      { choice: "person:relief" },
    ]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, source),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
  });

  it("does not retry unknown completion or unavailable providers", async () => {
    const { provider, calls } = fake([new AiError("UNAVAILABLE", "Offline.")]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, source),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(calls).toHaveLength(1);
  });

  it("validates source before calling the provider", async () => {
    const { provider, calls } = fake([send]);
    await expect(
      proposeIllustratedVisualPlanV1(provider, {
        ...source,
        audioDurationMs: 3000,
      }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
