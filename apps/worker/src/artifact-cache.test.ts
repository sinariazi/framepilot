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
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalAssetStore,
  type AssetStore,
  type CaptionRecord,
  type SceneSpeechRecord,
} from "@framepilot/media";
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

async function cachedFixture(
  run: (fixture: {
    store: LocalAssetStore;
    scene: ReturnType<typeof SceneSchema.parse>;
    record: SceneSpeechRecord;
    bytes: Buffer;
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "framepilot-cache-hit-"));
  try {
    const store = await LocalAssetStore.create(root);
    const scene = SceneSchema.parse({
      id: "a",
      estimatedDurationSec: 1,
      narration: speech.narration,
      type: "typography",
      props: { headline: "Test", animation: "fade-up" },
    });
    const bytes = Buffer.alloc(44 + 48000);
    bytes.write("RIFF", 0);
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write("WAVEfmt ", 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(24000, 24);
    bytes.writeUInt32LE(48000, 28);
    bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write("data", 36);
    bytes.writeUInt32LE(48000, 40);
    bytes.writeInt16LE(1234, 44);
    const asset = await store.put(bytes, {
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 1000,
      provenance: { source: "generated", provider: "kokoro" },
    });
    if (asset.kind !== "audio") throw new Error("Expected audio fixture");
    const record: SceneSpeechRecord = {
      schemaVersion: 1,
      sceneId: scene.id,
      narrationHash: createHash("sha256").update(scene.narration).digest("hex"),
      language: "en",
      provider: "kokoro",
      voiceId: "af_sarah",
      speed: 1,
      asset,
      elapsedMs: 1,
    };
    await run({ store, scene, record, bytes });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("cache hits backed by verified local assets", () => {
  it("returns matching speech and preview assets without writing new files", async () =>
    cachedFixture(async ({ store, scene, record }) => {
      const source = await checkedSpeech(
        record,
        scene,
        "en",
        "kokoro",
        "af_sarah",
        1,
        store,
      );
      expect(source).toEqual({
        sceneId: scene.id,
        narrationHash: record.narrationHash,
        language: "en",
        asset: record.asset,
        transcript: scene.narration,
      });
      expect(
        await checkedVoicePreview(record.asset.id, store, "kokoro"),
      ).toEqual(record.asset);
    }));

  it("invalidates cached speech on changed scene, text, language, voice, speed or provider", async () =>
    cachedFixture(async ({ store, scene, record }) => {
      expect(
        await checkedSpeech(
          record,
          { ...scene, id: "other" },
          "en",
          "kokoro",
          "af_sarah",
          1,
          store,
        ),
      ).toBeUndefined();
      expect(
        await checkedSpeech(
          record,
          { ...scene, narration: "Changed narration." },
          "en",
          "kokoro",
          "af_sarah",
          1,
          store,
        ),
      ).toBeUndefined();
      expect(
        await checkedSpeech(
          record,
          scene,
          "en-us",
          "kokoro",
          "af_sarah",
          1,
          store,
        ),
      ).toBeUndefined();
      expect(
        await checkedSpeech(
          record,
          scene,
          "en",
          "kokoro",
          "af_heart",
          1,
          store,
        ),
      ).toBeUndefined();
      expect(
        await checkedSpeech(
          record,
          scene,
          "en",
          "kokoro",
          "af_sarah",
          1.1,
          store,
        ),
      ).toBeUndefined();
      expect(
        await checkedSpeech(record, scene, "en", "other", "af_sarah", 1, store),
      ).toBeUndefined();
      expect(
        await checkedVoicePreview(record.asset.id, store, "other"),
      ).toBeUndefined();
    }));

  it("rejects same-size corrupted bytes in both speech and preview cache paths", async () =>
    cachedFixture(async ({ store, scene, record, bytes }) => {
      const { path } = await store.resolve(record.asset.id);
      bytes.writeInt16LE(2345, 44);
      await writeFile(path, bytes);
      expect(
        await checkedSpeech(
          record,
          scene,
          "en",
          "kokoro",
          "af_sarah",
          1,
          store,
        ),
      ).toBeUndefined();
      expect(
        await checkedVoicePreview(record.asset.id, store, "kokoro"),
      ).toBeUndefined();
    }));

  it("rejects silent, wrong-rate and duration-mismatched WAV assets despite valid stored hashes", async () =>
    cachedFixture(async ({ store, scene, record, bytes }) => {
      const silent = Buffer.from(bytes);
      silent.writeInt16LE(0, 44);
      const wrongRate = Buffer.from(bytes);
      wrongRate.writeUInt32LE(16000, 24);
      wrongRate.writeUInt32LE(32000, 28);
      for (const input of [
        { bytes: silent, durationMs: 1000 },
        { bytes: wrongRate, durationMs: 1500 },
        { bytes, durationMs: 999 },
      ]) {
        const asset = await store.put(input.bytes, {
          kind: "audio",
          mimeType: "audio/wav",
          durationMs: input.durationMs,
          provenance: { source: "generated", provider: "kokoro" },
        });
        expect(
          await checkedSpeech(
            { ...record, asset },
            scene,
            "en",
            "kokoro",
            "af_sarah",
            1,
            store,
          ),
        ).toBeUndefined();
        expect(
          await checkedVoicePreview(asset.id, store, "kokoro"),
        ).toBeUndefined();
      }
    }));

  it("reuses captions only with matching source, provider and valid cue boundaries", async () =>
    cachedFixture(async ({ store, scene, record }) => {
      const source = await checkedSpeech(
        record,
        scene,
        "en",
        "kokoro",
        "af_sarah",
        1,
        store,
      );
      expect(source).toBeDefined();
      if (!source) throw new Error("Expected verified speech source");
      const captions: CaptionRecord = {
        schemaVersion: 1,
        sceneId: source.sceneId,
        narrationHash: source.narrationHash,
        language: source.language,
        audioAssetId: source.asset.id,
        audioSha256: source.asset.sha256,
        audioDurationMs: source.asset.durationMs,
        provider: "whisper",
        cues: [{ id: "cue-1", startMs: 0, endMs: 1000, text: scene.narration }],
      };
      expect(checkedCaption(captions, source, "whisper")).toEqual(captions);
      for (const patch of [
        { sceneId: "other" },
        { narrationHash: "b".repeat(64) },
        { language: "en-us" },
        { audioAssetId: "other" },
        { audioSha256: "b".repeat(64) },
        { audioDurationMs: 999 },
        { provider: "other" },
        { cues: [{ ...captions.cues[0]!, endMs: 1001 }] },
      ])
        expect(
          checkedCaption({ ...captions, ...patch }, source, "whisper"),
        ).toBeUndefined();
    }));
});
