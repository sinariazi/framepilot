import { describe, expect, it, vi } from "vitest";
import { ChannelProfileV1Schema } from "@framepilot/schemas";
import profileInput from "../../../examples/channel-systems-of-tomorrow.json" with { type: "json" };
import { planQualityChannelScene } from "./channel-quality-director.ts";
import { GPT5_MINI_DIRECTOR_MODEL, GPT52_DIRECTOR_MODEL } from "./gateway.ts";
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

describe("quality-first complete-scene director", () => {
  it("escalates the real rejected local action sequence despite favorable review", async () => {
    const local = fake("gemma4:12b", [bad, positive]);
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [good, positive]);
    const recorded: unknown[] = [];
    const result = await planQualityChannelScene(
      { local: local.provider, hosted },
      source,
      profile,
      reference,
      "quality-first",
      undefined,
      async (candidate) => {
        recorded.push(candidate);
      },
    );
    expect(result.status).toBe("review-required");
    expect(result.selected).toBe(1);
    expect(result.candidates[0]).toMatchObject({
      status: "rejected",
      reasons: ["PROLONGED_GENERIC_SHOW"],
      coverage: { genericMs: 11640, longestGenericRunMs: 11640 },
    });
    expect(result.candidates[1]?.model).toBe(GPT5_MINI_DIRECTOR_MODEL);
    expect(recorded).toEqual(result.candidates);
    expect(local.calls).toHaveBeenCalledTimes(2);
    expect(hosted.calls).toHaveBeenCalledTimes(2);
    for (const [call] of hosted.calls.mock.calls) {
      expect(call.think).toBe(false);
      expect(call.maxTokens).toBe(4096);
    }
    const prompt = JSON.parse(
      local.calls.mock.calls[0]![0].messages[1]!.content,
    );
    expect(prompt.captions).toHaveLength(9);
    expect(prompt.captions[8].text).toBe(text[8]);
    expect(JSON.stringify(prompt)).not.toContain(source.audioSha256);
    expect(JSON.stringify(prompt.actions)).not.toMatch(/person:|brain:/);
  });

  it("keeps a satisfactory local candidate without hosted requests", async () => {
    const local = fake("gemma4:12b", [good, positive]);
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, []);
    const result = await planQualityChannelScene(
      { local: local.provider, hosted },
      source,
      profile,
      reference,
      "quality-first",
    );
    expect(result.selected).toBe(0);
    expect(result.status).toBe("review-required");
    expect(hosted.calls).not.toHaveBeenCalled();
  });

  it("uses hosted directly and repairs once when review rejects the plan", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      good,
      negative,
      good,
      positive,
    ]);
    const result = await planQualityChannelScene(
      { hosted },
      source,
      profile,
      reference,
      "hosted-first",
    );
    expect(result.selected).toBe(1);
    expect(result.candidates[0]?.reasons).toContain("COVERAGE:cue-5");
    expect(hosted.calls).toHaveBeenCalledTimes(4);
    expect(
      hosted.calls.mock.calls.every(([call]) => call.maxAttempts === 1),
    ).toBe(true);
    const repair = JSON.parse(
      hosted.calls.mock.calls[2]![0].messages[1]!.content,
    );
    expect(repair.previousCandidate.reasons).toContain("COVERAGE:cue-5");
  });

  it("blocks rather than accepting two rejected hosted candidates", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      bad,
      negative,
      bad,
      negative,
    ]);
    const result = await planQualityChannelScene(
      { hosted },
      source,
      profile,
      reference,
      "hosted-first",
    );
    expect(result.status).toBe("blocked");
    expect(result.selected).toBeNull();
    expect(hosted.calls).toHaveBeenCalledTimes(4);
  });

  it("rejects reordered or disallowed actions before review", async () => {
    const reversed = { ...good, groups: [...good.groups].reverse() };
    const disallowed = structuredClone(good);
    disallowed.groups[0]!.choices = ["person:think"];
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [reversed, disallowed]);
    const result = await planQualityChannelScene(
      { hosted },
      source,
      profile,
      reference,
      "hosted-first",
    );
    expect(result.status).toBe("blocked");
    expect(result.candidates.map((entry) => entry.reasons)).toEqual([
      ["STRUCTURAL_REJECTION"],
      ["STRUCTURAL_REJECTION"],
    ]);
    expect(hosted.calls).toHaveBeenCalledTimes(2);
  });

  it("never repairs or switches provider after unknown hosted execution", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      new AiError("TIMEOUT", "Unknown."),
    ]);
    await expect(
      planQualityChannelScene(
        { hosted },
        source,
        profile,
        reference,
        "hosted-first",
      ),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(hosted.calls).toHaveBeenCalledTimes(1);
  });

  it("requires configured hosted capability before quality-first execution", async () => {
    const local = fake("gemma4:12b", []);
    await expect(
      planQualityChannelScene(
        { local: local.provider },
        source,
        profile,
        reference,
        "quality-first",
      ),
    ).rejects.toThrow(/authorized hosted/i);
    expect(local.calls).not.toHaveBeenCalled();
  });

  it("blocks inadequate local-only output without paid fallback", async () => {
    const local = fake("gemma4:12b", [bad, positive]);
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, []);
    const result = await planQualityChannelScene(
      { local: local.provider, hosted },
      source,
      profile,
      reference,
      "local-only",
    );
    expect(result.status).toBe("blocked");
    expect(hosted.calls).not.toHaveBeenCalled();
  });
});

it("records length exhaustion separately from compile and review failures", async () => {
  const local = fake("gemma4:12b", [
    new AiError("GENERATION_FAILED", "Length.", undefined, "length"),
  ]);
  const reversed = { ...good, groups: [...good.groups].reverse() };
  const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
    reversed,
    good,
    new AiError("INVALID_JSON", "Invalid review."),
  ]);
  const result = await planQualityChannelScene(
    { local: local.provider, hosted },
    source,
    profile,
    reference,
    "quality-first",
  );
  expect(result.version).toBe("channel-quality-director-1.2.0");
  expect(result.status).toBe("blocked");
  expect(result.candidates.map((entry) => entry.failure)).toEqual([
    {
      stage: "proposal",
      code: "GENERATION_FAILED",
      completionReason: "length",
    },
    { stage: "compile", code: "SCHEMA_INVALID", completionReason: null },
    { stage: "review", code: "INVALID_JSON", completionReason: null },
  ]);
  expect(result.candidates[2]?.plan).toBeDefined();
  const repair = JSON.parse(
    hosted.calls.mock.calls[1]![0].messages[1]!.content,
  );
  expect(repair.previousCandidate.failure.stage).toBe("compile");
});

it("reserves separate hosted structural and semantic repairs", async () => {
  const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
    new AiError("SCHEMA_INVALID", "Invalid.", undefined, undefined, [
      "groups.0.choices (invalid_value)",
    ]),
    good,
    negative,
    good,
    positive,
  ]);
  const result = await planQualityChannelScene(
    { hosted },
    source,
    profile,
    reference,
    "hosted-first",
  );
  expect(result.status).toBe("review-required");
  expect(result.selected).toBe(2);
  expect(hosted.calls).toHaveBeenCalledTimes(5);
  expect(result.candidates[0]?.failure?.issues).toEqual([
    "groups.0.choices (invalid_value)",
  ]);
  expect(result.candidates[1]?.reasons).toContain("COVERAGE:cue-5");
  const repair = JSON.parse(
    hosted.calls.mock.calls[3]![0].messages[1]!.content,
  );
  expect(repair.previousCandidate.review.progression).toBe("incomplete");
  expect(repair.previousCandidate.proposal).toEqual(good);
});

describe("premium director routing", () => {
  it("escalates after a bounded rejected fixture and passes the prior review", async () => {
    const local = fake("gemma4:12b", [bad, negative]);
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      good,
      negative,
      good,
      negative,
    ]);
    const premium = fake(GPT52_DIRECTOR_MODEL, [good, positive]);
    const result = await planQualityChannelScene(
      {
        local: local.provider,
        hosted,
        premium,
      },
      source,
      profile,
      reference,
      "quality-first",
    );
    expect(result.version).toBe("channel-quality-director-1.3.0");
    expect(result.selected).toBe(3);
    expect(result.candidates.map((candidate) => candidate.model)).toEqual([
      "gemma4:12b",
      GPT5_MINI_DIRECTOR_MODEL,
      GPT5_MINI_DIRECTOR_MODEL,
      GPT52_DIRECTOR_MODEL,
    ]);
    const first = premium.calls.mock.calls[0]![0];
    expect(first.think).toBe(true);
    expect(first.maxTokens).toBe(8192);
    expect(
      JSON.parse(first.messages[1]!.content).previousCandidate.review,
    ).toEqual(negative);
    expect(premium.calls).toHaveBeenCalledTimes(2);
  });

  it("does not spend premium tokens when a lower tier passes", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [good, positive]);
    const premium = fake(GPT52_DIRECTOR_MODEL, []);
    const result = await planQualityChannelScene(
      { hosted, premium },
      source,
      profile,
      reference,
      "hosted-first",
    );
    expect(result.selected).toBe(0);
    expect(premium.calls).not.toHaveBeenCalled();
  });

  it("does not escalate after a hosted HTTP failure", async () => {
    const hosted = fake(GPT5_MINI_DIRECTOR_MODEL, [
      new AiError("HTTP_ERROR", "Unknown.", 503),
    ]);
    const premium = fake(GPT52_DIRECTOR_MODEL, []);
    await expect(
      planQualityChannelScene(
        { hosted, premium },
        source,
        profile,
        reference,
        "hosted-first",
      ),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    expect(premium.calls).not.toHaveBeenCalled();
  });

  it("permits explicitly selected premium-first without lower-tier calls", async () => {
    const premium = fake(GPT52_DIRECTOR_MODEL, [good, positive]);
    const result = await planQualityChannelScene(
      { premium },
      source,
      profile,
      reference,
      "premium-first",
    );
    expect(result.selected).toBe(0);
    expect(result.status).toBe("review-required");
    expect(premium.calls).toHaveBeenCalledTimes(2);
  });
});
