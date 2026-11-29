import { describe, expect, it } from "vitest";
import { artifactHash } from "@framepilot/storage";
import {
  speechCacheKey,
  voicePreviewCacheKey,
  checkedVoicePreview,
  captionCacheKey,
  checkedSpeech,
  checkedCaption,
} from "./artifact-cache.ts";
import type { AssetStore } from "@framepilot/media";
import { SceneSchema } from "@framepilot/schemas";
const speech = {
  sceneId: "a",
  narration: "One small habit.",
  language: "en",
  voiceId: "af_sarah",
  speed: 1,
  provider: "kokoro",
  fingerprint: "model-a",
};
const caption = {
  sceneId: "a",
  narration: speech.narration,
  language: "en",
  audioId: "asset-a",
  audioSha256: "a".repeat(64),
  durationMs: 1000,
  provider: "whisper",
  fingerprint: "model-b",
};
describe("artifact cache", () => {
  it("isolates preview identity and changes it with settings and provider", () => {
    const settings = { voiceId: "af_heart" as const, speed: 1.05 };
    const key = voicePreviewCacheKey(settings, "kokoro", "fingerprint");
    expect(voicePreviewCacheKey({ ...settings }, "kokoro", "fingerprint")).toBe(
      key,
    );
    expect(
      voicePreviewCacheKey({ ...settings, speed: 1 }, "kokoro", "fingerprint"),
    ).not.toBe(key);
    expect(
      voicePreviewCacheKey(
        { ...settings, voiceId: "af_sarah" },
        "kokoro",
        "fingerprint",
      ),
    ).not.toBe(key);
    expect(voicePreviewCacheKey(settings, "other", "fingerprint")).not.toBe(
      key,
    );
    expect(voicePreviewCacheKey(settings, "kokoro", "changed")).not.toBe(key);
    expect(speechCacheKey(speech)).not.toBe(key);
  });
  it("treats missing or corrupt preview bytes as a miss", async () => {
    const store = {
      read: async () => {
        throw Error("Corrupt asset");
      },
    } as unknown as AssetStore;
    expect(
      await checkedVoicePreview(undefined, store, "kokoro"),
    ).toBeUndefined();
    expect(
      await checkedVoicePreview("asset-a", store, "kokoro"),
    ).toBeUndefined();
  });
  it("canonicalizes object ordering but preserves arrays and exact text", () => {
    expect(artifactHash({ a: 1, b: 2 })).toBe(artifactHash({ b: 2, a: 1 }));
    expect(artifactHash([1, 2])).not.toBe(artifactHash([2, 1]));
    expect(speechCacheKey(speech)).not.toBe(
      speechCacheKey({ ...speech, narration: "One  small habit." }),
    );
  });
  it("invalidates speech on every relevant input change", () => {
    for (const change of [
      { sceneId: "b" },
      { narration: "Changed" },
      { language: "en-us" },
      { voiceId: "af_heart" },
      { speed: 1.1 },
      { provider: "other" },
      { fingerprint: "model-c" },
    ])
      expect(speechCacheKey({ ...speech, ...change })).not.toBe(
        speechCacheKey(speech),
      );
  });
  it("invalidates captions for changed audio and model", () => {
    for (const change of [
      { audioId: "asset-b" },
      { audioSha256: "b".repeat(64) },
      { durationMs: 2000 },
      { fingerprint: "model-c" },
      { provider: "other" },
      { narration: "Changed" },
      { language: "en-us" },
      { sceneId: "b" },
    ])
      expect(captionCacheKey({ ...caption, ...change })).not.toBe(
        captionCacheKey(caption),
      );
  });
  it("rejects invalid cached speech before reading files", async () => {
    const scene = SceneSchema.parse({
      id: "a",
      estimatedDurationSec: 1,
      narration: speech.narration,
      type: "typography",
      props: { headline: "Test", animation: "fade-up" },
    });
    const store = {} as AssetStore;
    expect(
      await checkedSpeech({}, scene, "en", "kokoro", "af_sarah", 1, store),
    ).toBeUndefined();
  });
  it("rejects invalid caption data", () => {
    const source = {
      sceneId: "a",
      narrationHash: "a".repeat(64),
      language: "en",
      transcript: "One small habit.",
      asset: {
        schemaVersion: 1 as const,
        id: "asset-a",
        kind: "audio" as const,
        mimeType: "audio/wav" as const,
        sha256: "b".repeat(64),
        sizeBytes: 48044,
        durationMs: 1000,
        createdAt: "2026-11-28T12:00:00.000Z",
        provenance: { source: "generated" as const },
      },
    };
    expect(checkedCaption({}, source, "whisper")).toBeUndefined();
  });
});
