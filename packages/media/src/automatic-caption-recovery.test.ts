import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  eligibleAutomaticCaptionRecovery,
  exactRecognition,
  legacyExactRecognition,
  corroboratedSegmentRecognition,
  reviewAutomaticCaptionRecovery,
  reviewFreshCaptionRecovery,
} from "./automatic-caption-recovery.ts";
import { reviewMeasuredCaption } from "./caption-review.ts";
import type { CaptionRecord, CaptionSource } from "./caption-record.ts";
import { CreateNativeVideoRequestSchema } from "@framepilot/schemas";
import request from "../../../content/systems-of-tomorrow/system-design-15-concepts-v1/storyboard.json" with { type: "json" };

const scene =
  CreateNativeVideoRequestSchema.parse(request).authoredStoryboard!.scenes[9]!;
const raw = [
  "We have added several moving parts.",
  "How do we know which one is responsible when a page becomes",
  "slow?",
  "Matrix describe measure behavior such as latency, error rates,",
  "QH, and resource saturation.",
  "Averages can hide customers who wait much longer.",
  "Logs describe individual events.",
  "A structured log can include the operation identifier and",
  "emitting service without exposing",
  "payment secrets.",
  "Matrix can distinguish a timeout from an explicit rejection or",
  "a successful result that arrives",
  "later.",
  "A distributed trace follows a request across instrumented",
  "components.",
  "Is a browser request reaches the application and the database",
  "call takes most of its time?",
  "The trace helps us decide what to investigate.",
  "It narrows the search.",
  "With correlated telemetry engineers can test a specific",
  "hypothesis and watch whether the",
  "change actually helps, check cache hit rates, observe",
  "replication lag, track all this QH",
  "and verify payment outcomes.",
  "Good monitoring connects system behavior to what customers",
  "experience.",
];
const boundaries = [
  0, 3460, 7970, 8740, 13290, 15660, 18920, 21060, 24900, 27300, 29220, 33140,
  35120, 36120, 39990, 41060, 44490, 46100, 49380, 50980, 54380, 55900, 59960,
  62820, 65660, 69780, 70660,
];
const source: CaptionSource = {
  sceneId: scene.id,
  narrationHash:
    "572be19dccd62981e6786ad4c9d05cf7f4150c317bbc994d93e617caadb895e5",
  language: "en",
  transcript: scene.narration,
  asset: {
    schemaVersion: 1,
    id: "f03fbd4a-efa6-4def-985c-b28161ceb9e0",
    kind: "audio",
    mimeType: "audio/wav",
    sha256: "2bcce0049663f6e2fcb2addf719b96c57d4137cecfa563300e6a8b71360ecbb2",
    sizeBytes: 3404206,
    durationMs: 70921,
    createdAt: "2026-12-30T18:40:44.780Z",
    provenance: {
      source: "generated",
      provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
    },
  },
};
const record: CaptionRecord = {
  schemaVersion: 1,
  sceneId: scene.id,
  language: "en",
  narrationHash: source.narrationHash,
  audioAssetId: source.asset.id,
  audioSha256: source.asset.sha256,
  audioDurationMs: source.asset.durationMs,
  provider: "whisper-cpp-base.en",
  cues: raw.map((text, i) => ({
    id: "cue-" + (i + 1),
    text,
    startMs: boundaries[i]!,
    endMs: boundaries[i + 1]!,
  })),
};
describe("actual observability reconciliation HOLD (metadata only)", () => {
  it("allows a bounded independent recognition without accepting the erroneous primary", () => {
    expect(
      reviewMeasuredCaption({ scene, sceneIndex: 10, source, record }, true)
        .status,
    ).toBe("held");
    expect(eligibleAutomaticCaptionRecovery(record, source)).toBe(true);
    expect(
      reviewAutomaticCaptionRecovery(
        { scene, sceneIndex: 10, source, record },
        { ...record, provider: "whisper-cpp-small.en" },
        true,
      ),
    ).toBeUndefined();
  });
  it("does not bypass protected negations or audio identity", () => {
    const bad = {
      ...record,
      cues: record.cues.map((c, i) =>
        i === 0 ? { ...c, text: "We have not added several moving parts." } : c,
      ),
    };
    expect(eligibleAutomaticCaptionRecovery(bad, source)).toBe(false);
    expect(() =>
      eligibleAutomaticCaptionRecovery(
        { ...record, audioSha256: "0".repeat(64) },
        source,
      ),
    ).toThrow();
  });
});

it("accepts only a different recording with two exact, measured recognitions", () => {
  const freshSource = {
    ...source,
    asset: { ...source.asset, id: "fresh-audio", sha256: "1".repeat(64) },
  };
  const cues = record.cues.map((cue, i) => ({
    ...cue,
    text:
      (
        {
          3: "Metrics describe measured behavior such as latency, error rates,",
          4: "queue age and resource saturation.",
          10: "Engineers can distinguish a timeout from an explicit rejection or",
          11: "a successful result that arrived",
          15: "If a browser request reaches the application and the database",
          16: "call takes most of its time,",
          22: "replication lag, track oldest queue age",
        } as Record<number, string>
      )[i] ?? cue.text,
  }));
  const freshRecord = {
    ...record,
    audioAssetId: freshSource.asset.id,
    audioSha256: freshSource.asset.sha256,
    cues,
  };
  const original = { scene, sceneIndex: 10, source, record };
  const fresh = {
    scene,
    sceneIndex: 10,
    source: freshSource,
    record: freshRecord,
  };
  const independent = { ...freshRecord, provider: "whisper-cpp-small.en" };
  expect(
    reviewFreshCaptionRecovery(original, fresh, independent, true)?.status,
  ).toBe("ready");
  expect(
    reviewFreshCaptionRecovery(original, fresh, freshRecord, true),
  ).toBeUndefined();
  expect(
    reviewFreshCaptionRecovery(
      original,
      fresh,
      { ...independent, cues: record.cues },
      true,
    ),
  ).toBeUndefined();
  expect(
    reviewFreshCaptionRecovery(
      original,
      original,
      { ...record, provider: independent.provider },
      true,
    ),
  ).toBeUndefined();
  expect(() =>
    reviewFreshCaptionRecovery(
      original,
      fresh,
      { ...independent, audioSha256: record.audioSha256 },
      true,
    ),
  ).toThrow();
});

// Text observed in the Short's review panel. Test audio identity/timing are
// fixtures; this does not assert that the original recording was heard.
describe("shared exact scaled-integer recognition", () => {
  function example(approved: string, raw: string) {
    const exampleSource = {
      ...source,
      transcript: approved,
      narrationHash: createHash("sha256").update(approved).digest("hex"),
    };
    const exampleRecord = {
      ...record,
      narrationHash: exampleSource.narrationHash,
      cues: [{ id: "opening", text: raw, startMs: 0, endMs: 4000 }],
    };
    return { source: exampleSource, record: exampleRecord };
  }
  it.each([
    [
      "Your database has ten million records.",
      "Your database has 10 million records.",
    ],
    [
      "The service receives seven thousand requests.",
      "The service receives 7 thousand requests.",
    ],
    [
      "The population is 10 million people.",
      "The population is 10,000,000 people.",
    ],
  ])(
    "matches notation without changing protected values: %s",
    (approved, raw) => {
      const f = example(approved, raw);
      expect(legacyExactRecognition(f.record, f.source)).toBe(false);
      expect(exactRecognition(f.record, f.source)).toBe(true);
      expect(eligibleAutomaticCaptionRecovery(f.record, f.source)).toBe(true);
      expect(
        corroboratedSegmentRecognition(
          f.record,
          { ...f.record, provider: "whisper-cpp-small.en" },
          f.source,
        ),
      ).toBe("dual-exact");
      expect(
        corroboratedSegmentRecognition(f.record, f.record, f.source),
      ).toBeUndefined();
    },
  );
  it.each([
    "11 million",
    "10 thousand",
    "10.5 million",
    "-10 million",
    "10, million",
    "10 billion",
    "10 million more",
    "not 10 million",
  ])("holds incorrect or unsupported quantities: %s", (value) => {
    const approved = "Your database has ten million records.";
    const f = example(approved, `Your database has ${value} records.`);
    const exact = example(approved, approved).record;
    expect(exactRecognition(f.record, f.source)).toBe(false);
    expect(
      corroboratedSegmentRecognition(
        f.record,
        { ...exact, provider: "whisper-cpp-small.en" },
        f.source,
      ),
    ).toBeUndefined();
  });
});
