import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  CreativeBriefSchema,
  StoryboardSchema,
  DOCUMENTARY_REWRITE_VERSION,
} from "@framepilot/schemas";
import { OllamaProvider } from "./ollama.ts";
import {
  proposeNarrationRewrite,
  applyNarrationRewrite,
} from "./narration-rewrite.ts";

const brief = CreativeBriefSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../examples/creative-brief.json", import.meta.url),
      "utf8",
    ),
  ),
);
const storyboard = StoryboardSchema.parse(
  JSON.parse(
    readFileSync(
      new URL("../../../examples/storyboard.json", import.meta.url),
      "utf8",
    ),
  ),
);
const input = {
  brief,
  storyboard,
  sceneId: "intro",
  measuredAudioMs: 6000,
  targetWords: 6,
};
const short = { narration: "Repeated small actions can create results." };
const ten = {
  narration:
    "Small actions repeated over time can create remarkable results today.",
};
const eleven = {
  narration:
    "Small actions repeated over time can create remarkable results in life.",
};
const thirteen = {
  narration:
    "Small actions repeated over time can create remarkable results through steady daily effort.",
};
function setup(...responses: unknown[]) {
  const fetchImpl = vi.fn<typeof fetch>();
  responses.forEach((data) =>
    fetchImpl.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: "gemma4:12b",
          done: true,
          done_reason: "stop",
          message: {
            role: "assistant",
            content: JSON.stringify({
              candidates: Array.isArray(data) ? data : [data],
            }),
          },
        }),
      ),
    ),
  );
  return {
    fetchImpl,
    provider: new OllamaProvider({
      baseUrl: "http://localhost:11434",
      model: "gemma4:12b",
      fetchImpl,
    }),
  };
}
describe("measured narration rewrite", () => {
  it("shortens only narration and estimates audio from measured speech", async () => {
    const { provider, fetchImpl } = setup(short);
    const snapshot = structuredClone(storyboard);
    const result = await proposeNarrationRewrite(provider, input);
    expect(result).toMatchObject({
      currentWords: 9,
      targetWords: 6,
      proposedWords: 6,
      estimatedAudioMs: 4000,
      withinWordTarget: true,
      attempts: 1,
    });
    expect(result.proposed).toEqual({
      ...result.original,
      narration: short.narration,
    });
    const updated = applyNarrationRewrite(
      storyboard,
      result.original,
      result.proposed,
    );
    expect(updated.scenes[0]).toEqual(result.proposed);
    expect(updated.scenes.slice(1)).toEqual(storyboard.scenes.slice(1));
    expect(storyboard).toEqual(snapshot);
    const request = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(request.keep_alive).toBe(0);
    expect(request.format.additionalProperties).toBe(false);
    expect(Object.keys(request.format.properties)).toEqual(["candidates"]);
    expect(request.format.properties.candidates.minItems).toBe(1);
    expect(request.format.properties.candidates.maxItems).toBe(3);
    expect(
      Object.keys(request.format.properties.candidates.items.properties),
    ).toEqual(["narration"]);
    expect(request.messages[1].content).toContain('"measuredAudioMs":6000');
    expect(request.messages[1].content).not.toContain(
      "Illustrative comparison",
    );
  });
  it("expands within the directional bound", async () => {
    const { provider } = setup(thirteen);
    expect(
      await proposeNarrationRewrite(provider, { ...input, targetWords: 13 }),
    ).toMatchObject({ proposedWords: 13, withinWordTarget: true, attempts: 1 });
  });
  it("rejects out-of-bound or unchanged targets before inference", async () => {
    const { provider, fetchImpl } = setup();
    for (const targetWords of [5, 9, 14, 0])
      await expect(
        proposeNarrationRewrite(provider, { ...input, targetWords }),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("rejects missing scenes and invalid measurements before inference", async () => {
    const { provider, fetchImpl } = setup();
    await expect(
      proposeNarrationRewrite(provider, { ...input, sceneId: "missing" }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      proposeNarrationRewrite(provider, { ...input, measuredAudioMs: 0 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("rejects other languages and incompatible storyboard context", async () => {
    const { provider, fetchImpl } = setup();
    await expect(
      proposeNarrationRewrite(provider, {
        ...input,
        brief: { ...brief, language: "de" },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      proposeNarrationRewrite(provider, {
        ...input,
        brief: { ...brief, themeId: "other" },
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("repairs extra model-controlled fields once", async () => {
    const { provider, fetchImpl } = setup({ ...short, props: {} }, short);
    expect((await proposeNarrationRewrite(provider, input)).attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("rejects wrong direction or excessive shortening after two calls", async () => {
    const { provider, fetchImpl } = setup(ten, { narration: "Too short." });
    await expect(
      proposeNarrationRewrite(provider, input),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("repairs the observed 27-to-17 failure with explicit numeric direction", async () => {
    const narration = (count: number) => Array(count).fill("word").join(" ");
    const board = {
      ...storyboard,
      scenes: storyboard.scenes.map((scene) =>
        scene.id === input.sceneId
          ? { ...scene, narration: narration(27) }
          : scene,
      ),
    };
    const { provider, fetchImpl } = setup(
      { narration: narration(28) },
      { narration: narration(17) },
    );
    const onAttempt = vi.fn();
    const result = await proposeNarrationRewrite(
      provider,
      {
        ...input,
        storyboard: board,
        targetWords: 17,
        measuredAudioMs: 15540,
      },
      { onAttempt },
    );
    expect(result).toMatchObject({
      currentWords: 27,
      targetWords: 17,
      proposedWords: 17,
      attempts: 2,
      withinWordTarget: true,
    });
    const first = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(first.messages[1].content).toContain(
      "Shorten the selected narration from 27 words to about 17 words",
    );
    expect(first.messages[1].content).toContain("17–26 words (inclusive)");
    const second = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body));
    expect(second.messages[1].content).toContain(
      "Previous rewrite contained 28 words and was rejected as too long",
    );
    expect(second.messages[1].content).toContain("Use fewer words");
    expect(second.messages[1].content).toContain(
      "Keep between 17 and 26 words",
    );
    expect(onAttempt).toHaveBeenNthCalledWith(1, {
      attempt: 1,
      currentWords: 27,
      targetWords: 17,
      minAllowedWords: 17,
      maxAllowedWords: 26,
      proposedWords: 28,
      candidateIndex: 1,
      outcome: "rejected",
      code: "SCHEMA_INVALID",
    });
    expect(onAttempt).toHaveBeenNthCalledWith(2, {
      attempt: 2,
      currentWords: 27,
      targetWords: 17,
      minAllowedWords: 17,
      maxAllowedWords: 26,
      proposedWords: 17,
      candidateIndex: 1,
      outcome: "preferred",
      code: undefined,
    });
  });
  it("directs an excessively short candidate upward without exposing rejected content", async () => {
    const { provider, fetchImpl } = setup(
      { narration: "PRIVATE PAYLOAD" },
      short,
    );
    await proposeNarrationRewrite(provider, input);
    const repair = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))
      .messages[1].content;
    expect(repair).toContain(
      "Previous rewrite contained 2 words and was rejected as too short",
    );
    expect(repair).toContain("Use more words");
    expect(repair).not.toContain("PRIVATE PAYLOAD");
  });
  it("reports provider failures without including raw response text", async () => {
    const { provider, fetchImpl } = setup();
    fetchImpl.mockResolvedValueOnce(
      new Response("PRIVATE PAYLOAD", { status: 503 }),
    );
    const onAttempt = vi.fn();
    await expect(
      proposeNarrationRewrite(provider, input, { onAttempt }),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    expect(onAttempt).toHaveBeenCalledTimes(1);
    expect(onAttempt.mock.calls[0]?.[0]).toMatchObject({
      outcome: "error",
      code: "HTTP_ERROR",
      attempt: 1,
    });
    expect(JSON.stringify(onAttempt.mock.calls)).not.toContain(
      "PRIVATE PAYLOAD",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("evaluates a batch completely and chooses the nearest valid candidate", async () => {
    const twelve = {
      narration:
        "Small actions repeated over time can create remarkable results through daily effort.",
    };
    const { provider, fetchImpl } = setup([ten, twelve, thirteen]);
    const onAttempt = vi.fn();
    const result = await proposeNarrationRewrite(
      provider,
      { ...input, targetWords: 13 },
      { onAttempt },
    );
    expect(result).toMatchObject({
      proposedWords: 13,
      attempts: 1,
      withinWordTarget: true,
    });
    expect(result.proposed.narration).toBe(thirteen.narration);
    expect(
      onAttempt.mock.calls.map(([event]) => [
        event.candidateIndex,
        event.proposedWords,
        event.outcome,
      ]),
    ).toEqual([
      [1, 10, "bounded"],
      [2, 12, "preferred"],
      [3, 13, "preferred"],
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("accepts a valid candidate despite unchanged and over-short alternatives", async () => {
    const { provider, fetchImpl } = setup([
      { narration: storyboard.scenes[0]!.narration },
      { narration: "Too short." },
      short,
    ]);
    const onAttempt = vi.fn();
    expect(
      await proposeNarrationRewrite(provider, input, { onAttempt }),
    ).toMatchObject({ proposedWords: 6, attempts: 1 });
    expect(onAttempt.mock.calls.map(([event]) => event.outcome)).toEqual([
      "rejected",
      "rejected",
      "preferred",
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("rejects six out-of-bound candidates across two batches and repairs with numeric evidence", async () => {
    const same = { narration: storyboard.scenes[0]!.narration };
    const { provider, fetchImpl } = setup(
      [same, ten, { narration: "Too short." }],
      [same, same, same],
    );
    const onAttempt = vi.fn();
    await expect(
      proposeNarrationRewrite(provider, input, { onAttempt }),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onAttempt).toHaveBeenCalledTimes(6);
    const repair = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))
      .messages[1].content;
    expect(repair).toContain("Previous rewrite contained 9 words");
    expect(repair).toContain("Previous rewrite contained 10 words");
    expect(repair).toContain("Previous rewrite contained 2 words");
  });
  it("keeps first candidate on equal distance and across a later batch", async () => {
    const alternate = {
      narration:
        "Repeated daily small actions can produce meaningful results over time consistently.",
    };
    const { provider } = setup([eleven, alternate], [alternate, ten]);
    const result = await proposeNarrationRewrite(provider, {
      ...input,
      targetWords: 13,
    });
    expect(result.proposed.narration).toBe(eleven.narration);
    expect(result.attempts).toBe(2);
  });
  it("rejects oversized batches and repairs once", async () => {
    const { provider, fetchImpl } = setup(
      [short, short, short, short],
      [short],
    );
    expect(await proposeNarrationRewrite(provider, input)).toMatchObject({
      attempts: 2,
      proposedWords: 6,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("repairs a valid but off-target candidate", async () => {
    const { provider, fetchImpl } = setup(ten, thirteen);
    expect(
      await proposeNarrationRewrite(provider, { ...input, targetWords: 13 }),
    ).toMatchObject({ proposedWords: 13, withinWordTarget: true, attempts: 2 });
    expect(String(fetchImpl.mock.calls[1]?.[1]?.body)).toContain(
      "Previous valid rewrite contained 10 words",
    );
  });
  it("keeps the closer valid fallback and explicitly reports missed word target", async () => {
    const { provider } = setup(eleven, ten);
    expect(
      await proposeNarrationRewrite(provider, { ...input, targetWords: 13 }),
    ).toMatchObject({
      proposedWords: 11,
      withinWordTarget: false,
      attempts: 2,
    });
  });
  it("keeps a valid fallback if repair fails validation", async () => {
    const { provider } = setup(ten, { narration: " " });
    expect(
      await proposeNarrationRewrite(provider, { ...input, targetWords: 13 }),
    ).toMatchObject({
      proposedWords: 10,
      withinWordTarget: false,
      attempts: 2,
    });
  });
  it("does not swallow transport errors after a valid first candidate", async () => {
    const { provider, fetchImpl } = setup(ten);
    fetchImpl.mockResolvedValueOnce(
      new Response("unavailable", { status: 503 }),
    );
    await expect(
      proposeNarrationRewrite(provider, { ...input, targetWords: 13 }),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("does not infer when cancelled", async () => {
    const { provider, fetchImpl } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      proposeNarrationRewrite(provider, input, { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("rejects forged visual changes and stale source on application", async () => {
    const { provider } = setup(short);
    const result = await proposeNarrationRewrite(provider, input);
    expect(() =>
      applyNarrationRewrite(storyboard, result.original, {
        ...result.proposed,
        estimatedDurationSec: 9,
      }),
    ).toThrow();
    const changed = {
      ...storyboard,
      scenes: storyboard.scenes.map((scene) =>
        scene.id === "intro"
          ? { ...scene, narration: "Edited elsewhere." }
          : scene,
      ),
    };
    expect(() =>
      applyNarrationRewrite(changed, result.original, result.proposed),
    ).toThrow();
  });
});

describe("documentary narration anchor policy", () => {
  const original =
    "A server may return 200 when a requested resource is available and does not guarantee permanent storage.";
  const safe = {
    narration:
      "A server may return 200 for a resource and does not guarantee storage.",
  };
  const altered = {
    narration:
      "A server may return 404 for a resource and does not guarantee storage.",
  };
  const docInput = {
    ...input,
    brief: { ...brief, targetDurationSec: 900 },
    storyboard: {
      ...storyboard,
      scenes: storyboard.scenes.map((scene) =>
        scene.id === input.sceneId ? { ...scene, narration: original } : scene,
      ),
    },
    targetWords: 13,
  };

  it("rejects a numerically changed candidate even when its word count is preferred", async () => {
    const { provider, fetchImpl } = setup([altered, safe]);
    const onAttempt = vi.fn();
    const result = await proposeNarrationRewrite(provider, docInput, {
      onAttempt,
    });
    expect(result.proposed.narration).toBe(safe.narration);
    expect(result.promptVersion).toBe(DOCUMENTARY_REWRITE_VERSION);
    expect(onAttempt).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        outcome: "rejected",
        anchorIssues: ["numerical-expressions"],
      }),
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps the existing two-call repair ceiling and rejects qualifier changes", async () => {
    const changed = {
      narration:
        "A server will return 200 for a resource and does guarantee storage.",
    };
    const { provider, fetchImpl } = setup(changed, altered);
    await expect(
      proposeNarrationRewrite(provider, docInput),
    ).rejects.toMatchObject({ code: "SCHEMA_INVALID" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const repair = JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))
      .messages[1].content;
    expect(repair).toContain("changed protected qualifiers");
    expect(repair).not.toContain(changed.narration);
  });

  it("preserves the legacy short-form candidate selection", async () => {
    const { provider } = setup(altered);
    const result = await proposeNarrationRewrite(provider, {
      ...docInput,
      brief,
    });
    expect(result.proposed.narration).toBe(altered.narration);
    expect(result.promptVersion).not.toBe(DOCUMENTARY_REWRITE_VERSION);
  });
});
