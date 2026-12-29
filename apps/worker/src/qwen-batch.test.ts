import { describe, expect, it, vi } from "vitest";
import {
  QWEN_AUTHORED_PACING_PROFILE_ID,
  MICHAEL_AUTHORED_PACING_PROFILE_ID,
} from "@framepilot/schemas";
import { KOKORO_ID, QWEN_VOICE } from "@framepilot/media";
import { qwenSceneBatches } from "./qwen-batch.ts";
import { narrationProvider } from "./narration-provider.ts";

describe("authored Qwen isolation", () => {
  it("keeps historical provider selection and rejects mismatched profile/voice", () => {
    expect(narrationProvider("/repo", "af_sarah", undefined).id).toBe(
      KOKORO_ID,
    );
    expect(
      narrationProvider(
        "/repo",
        "am_michael",
        MICHAEL_AUTHORED_PACING_PROFILE_ID,
      ).id,
    ).toBe(KOKORO_ID);
    expect(() => narrationProvider("/repo", QWEN_VOICE, undefined)).toThrow();
    expect(() =>
      narrationProvider("/repo", "af_sarah", QWEN_AUTHORED_PACING_PROFILE_ID),
    ).toThrow();
    vi.stubEnv("FRAMEPILOT_ENABLE_QWEN_NARRATION", "0");
    try {
      expect(() =>
        narrationProvider("/repo", QWEN_VOICE, QWEN_AUTHORED_PACING_PROFILE_ID),
      ).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("keeps exact ordered scenes while bounding batch size and text", () => {
    const scenes = Array.from({ length: 19 }, (_, id) => ({
      id,
      scene: { narration: "x".repeat(900) },
    }));
    const batches = qwenSceneBatches(scenes);
    expect(batches.flat()).toEqual(scenes);
    expect(
      batches.every(
        (b) =>
          b.length <= 8 &&
          b.reduce((sum, item) => sum + item.scene.narration.length, 0) <= 4800,
      ),
    ).toBe(true);
    expect(qwenSceneBatches([])).toEqual([]);
  });
});

describe("Qwen durable speech batches", () => {
  it("checkpoints missing scenes once and reuses their exact registered audio on retry", async () => {
    const { LocalAssetStore, QwenSpeechProvider, QWEN_ID, QWEN_SNAPSHOT } =
      await import("@framepilot/media");
    const { SceneSchema } = await import("@framepilot/schemas");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { prepareQwenSpeech } = await import("./qwen-batch.ts");
    const dir = await mkdtemp(join(tmpdir(), "fp-qwen-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const provider = new QwenSpeechProvider({
        pythonPath: "/private/python",
        scriptPath: "/private/script",
        modelPath: "/private/" + QWEN_SNAPSHOT,
        referencePath: "/private/reference.wav",
      });
      const sample = Buffer.alloc(44 + 48000);
      sample.write("RIFF", 0);
      sample.writeUInt32LE(sample.length - 8, 4);
      sample.write("WAVEfmt ", 8);
      sample.writeUInt32LE(16, 16);
      sample.writeUInt16LE(1, 20);
      sample.writeUInt16LE(1, 22);
      sample.writeUInt32LE(24000, 24);
      sample.writeUInt32LE(48000, 28);
      sample.writeUInt16LE(2, 32);
      sample.writeUInt16LE(16, 34);
      sample.write("data", 36);
      sample.writeUInt32LE(48000, 40);
      sample.writeInt16LE(1000, 44);
      const batch = vi
        .spyOn(provider, "synthesizeBatch")
        .mockImplementation(async (requests) =>
          requests.map(() => ({
            bytes: sample,
            description: {
              kind: "audio",
              mimeType: "audio/wav",
              durationMs: 1000,
              provenance: { source: "generated", provider: QWEN_ID },
            },
          })),
        );
      const scenes = ["first", "second"].map((id) =>
        SceneSchema.parse({
          id,
          type: "typography",
          estimatedDurationSec: 5,
          narration: "Test narration " + id + ".",
          props: { headline: id, animation: "fade-up" },
        }),
      );
      const cache = new Map<string, unknown>();
      const registered = new Set<string>();
      const service: Pick<
        import("@framepilot/storage").WorkflowService,
        "cached" | "matchesRegisteredAsset" | "checkpoint"
      > = {
        cached: async (_project, _kind, key) => cache.get(key),
        matchesRegisteredAsset: async (asset) => registered.has(asset.id),
        checkpoint: vi.fn(
          async (_job, _scene, speech, _caption, asset, keys) => {
            if (!keys) throw Error("Missing speech cache key");
            registered.add(asset.id);
            cache.set(keys.speech, speech);
          },
        ),
      };
      const date = "2026-12-29T00:00:00.000Z";
      const job: import("@framepilot/storage").QueueJob = {
        id: "job",
        input: {
          schemaVersion: 1,
          projectId: "project",
          revisionId: "revision",
          kind: "prepare-media",
        },
        status: "running",
        attempt: 1,
        maxAttempts: 1,
        progress: 0,
        availableAt: date,
        createdAt: date,
        updatedAt: date,
      };
      const settings = {
        language: "en",
        voiceId: QWEN_VOICE,
        speed: 1,
        signal: new AbortController().signal,
      };
      const progress = async () => {};
      await prepareQwenSpeech(
        provider,
        store,
        service,
        job,
        scenes,
        settings,
        "a".repeat(64),
        progress,
      );
      expect(batch).toHaveBeenCalledTimes(1);
      expect(service.checkpoint).toHaveBeenCalledTimes(2);
      await prepareQwenSpeech(
        provider,
        store,
        service,
        job,
        scenes,
        settings,
        "a".repeat(64),
        progress,
      );
      expect(batch).toHaveBeenCalledTimes(1);
      expect(service.checkpoint).toHaveBeenCalledTimes(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
