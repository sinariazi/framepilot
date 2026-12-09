import { describe, expect, it, vi } from "vitest";
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import profileInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import { planQualityChannelScene } from "./channel-quality-director.ts";
import { GPT52_DIRECTOR_MODEL } from "./gateway.ts";
import { AiError, type AiProvider, type GenerationRequest } from "./types.ts";

const profile = ChannelProfileV1Schema.parse(profileInput);
const reference = {
  presetId: profile.theme.id,
  presetVersion: profile.revision,
};
const text = [
  "A network can lose a packet for many different reasons.",
  "A sender cannot always tell whether the packet arrived.",
  "It waits for an acknowledgment from the receiver.",
  "If the acknowledgment does not arrive before the timeout,",
  "the sender can try again.",
  "A successful retry allows the conversation to continue.",
  "Reliable protocols use this basic idea",
  "to recover from temporary failures",
  "without requiring a person to restart the connection.",
];
const boundaries = [
  0, 3160, 6440, 9160, 11920, 13880, 17760, 20560, 22720, 25520,
];
const source = {
  version: 1,
  revisionId: "revision",
  sceneId: "scene",
  audioAssetId: "audio",
  audioSha256: "a".repeat(64),
  audioDurationMs: 25598,
  fps: 30,
  durationInFrames: 768,
  captions: text.map((caption, i) => ({
    id: "cue-" + (i + 1),
    text: caption,
    startMs: boundaries[i]!,
    endMs: boundaries[i + 1]!,
  })),
};
function proposal(choices: string[][]) {
  return {
    title: "Why networks retry",
    groups: choices.map((group, i) => ({
      captionId: source.captions[i]!.id,
      choices: group,
    })),
  };
}
// Exact rejected local action sequence from the December 9 qualification.
const bad = proposal([
  ["browser:lose:server", "server:lose:browser"],
  ["browser:lose:server", "server:lose:browser"],
  ["clock:wait"],
  ["clock:wait"],
  ["clock:stop"],
  ["browser:show"],
  ["browser:show"],
  ["browser:show"],
  ["browser:show"],
]);
const good = proposal([
  ["browser:lose:server"],
  ["browser:show"],
  ["clock:wait"],
  ["clock:stop"],
  ["browser:send:server"],
  ["server:send:browser", "browser:ready"],
  ["browser:show"],
  ["server:complete"],
  ["browser:ready"],
]);
const positive = {
  progression: "coherent",
  captions: source.captions.map((caption) => ({
    captionId: caption.id,
    verdict: "covered",
    reason: "Synthetic favorable review.",
  })),
};
const negative = {
  ...positive,
  progression: "incomplete",
  captions: positive.captions.map((entry, i) =>
    i === 4 ? { ...entry, verdict: "missing" } : entry,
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

describe("explicit complete-scene director", () => {
  const localRun = (local: AiProvider) =>
    planQualityChannelScene(
      { local },
      source,
      profile,
      reference,
      "local-only",
    );
  const hostedRun = (premium: AiProvider) =>
    planQualityChannelScene(
      { premium, premiumModel: GPT52_DIRECTOR_MODEL },
      source,
      profile,
      reference,
      "premium-first",
    );

  it("blocks the retained generic local sequence even when the review is favorable", async () => {
    const local = fake("qwen3:4b", [bad, positive]);
    const result = await localRun(local.provider);
    expect(result.status).toBe("blocked");
    expect(result.candidates[0]).toMatchObject({
      reasons: ["PROLONGED_GENERIC_SHOW"],
      coverage: { genericMs: 11640, longestGenericRunMs: 11640 },
    });
    expect(local.calls).toHaveBeenCalledTimes(2);
    const prompt = JSON.parse(
      local.calls.mock.calls[0]![0].messages[1]!.content,
    );
    expect(prompt.captions[8].text).toBe(text[8]);
    expect(JSON.stringify(prompt)).not.toContain(source.audioSha256);
    expect(JSON.stringify(prompt.actions)).not.toMatch(/person:|brain:/);
  });

  it("keeps a satisfactory credential-free local candidate", async () => {
    const local = fake("qwen3:4b", [good, positive]);
    const result = await localRun(local.provider);
    expect(result.status).toBe("review-required");
    expect(result.selected).toBe(0);
  });

  it("repairs a review rejection with the same explicitly selected model", async () => {
    const hosted = fake(GPT52_DIRECTOR_MODEL, [good, negative, good, positive]);
    const result = await hostedRun(hosted.provider);
    expect(result.selected).toBe(1);
    expect(result.candidates[0]?.reasons).toContain("COVERAGE:cue-5");
    expect(hosted.calls).toHaveBeenCalledTimes(4);
    expect(
      hosted.calls.mock.calls.every(
        ([call]) =>
          call.maxAttempts === 1 && call.model === GPT52_DIRECTOR_MODEL,
      ),
    ).toBe(true);
    const repair = JSON.parse(
      hosted.calls.mock.calls[2]![0].messages[1]!.content,
    );
    expect(repair.previousCandidate.reasons).toContain("COVERAGE:cue-5");
  });

  it("rejects reordered or disallowed actions before review", async () => {
    const reversed = { ...good, groups: [...good.groups].reverse() };
    const disallowed = structuredClone(good);
    disallowed.groups[0]!.choices = ["person:think"];
    const hosted = fake(GPT52_DIRECTOR_MODEL, [reversed, disallowed]);
    const result = await hostedRun(hosted.provider);
    expect(result.status).toBe("blocked");
    expect(result.candidates.map((entry) => entry.reasons)).toEqual([
      ["STRUCTURAL_REJECTION"],
      ["STRUCTURAL_REJECTION"],
    ]);
    expect(hosted.calls).toHaveBeenCalledTimes(2);
  });

  it("does not recover ambiguous usage or switch models", async () => {
    const hosted = fake(GPT52_DIRECTOR_MODEL, [
      new AiError("TIMEOUT", "Unknown."),
    ]);
    await expect(hostedRun(hosted.provider)).rejects.toMatchObject({
      code: "TIMEOUT",
    });
    expect(hosted.calls).toHaveBeenCalledTimes(1);
  });

  it("rejects obsolete fallback modes and never supplies a missing model", async () => {
    const hosted = fake(GPT52_DIRECTOR_MODEL, []);
    for (const mode of ["quality-first", "hosted-first", "premium-first"])
      await expect(
        planQualityChannelScene(
          { premium: hosted.provider },
          source,
          profile,
          reference,
          mode,
        ),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    expect(hosted.calls).not.toHaveBeenCalled();
  });
});
