import { describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixtureWav } from "./fixture.ts";
import {
  inspectPcmWav,
  validateKokoroRequest,
  KokoroSpeechProvider,
  synthesizeScene,
  LocalAssetStore,
  type SpeechProvider,
} from "./index.ts";

const request = {
  text: "Small habits matter.",
  language: "en",
  voiceId: "af_sarah",
};
const scene = {
  id: "one",
  type: "typography",
  estimatedDurationSec: 2,
  narration: "Small habits matter.",
  props: { headline: "Small habits", animation: "fade-up" },
};
const settings = { language: "en", voiceId: "af_sarah", speed: 1 };
const provider: SpeechProvider = {
  id: "fixture",
  async synthesize() {
    return {
      bytes: fixtureWav(),
      description: {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 250,
        provenance: { source: "built-in" },
      },
    };
  },
};

describe("PCM WAV and scene speech", () => {
  it("measures exact fixture frames and duration", () => {
    expect(inspectPcmWav(fixtureWav())).toEqual({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      frames: 4000,
      durationMs: 250,
      peak: 0,
    });
  });
  it("detects nonzero samples", () => {
    const bytes = Buffer.from(fixtureWav());
    bytes.writeInt16LE(-1234, 44);
    expect(inspectPcmWav(bytes).peak).toBe(1234);
  });
  it("rejects malformed, truncated and non-PCM WAV", () => {
    expect(() => inspectPcmWav(new Uint8Array(44))).toThrow();
    expect(() => inspectPcmWav(fixtureWav().slice(0, 50))).toThrow();
    const bytes = Buffer.from(fixtureWav());
    bytes.writeUInt16LE(3, 20);
    expect(() => inspectPcmWav(bytes)).toThrow();
  });
  it("rejects incorrect block alignment and empty data", () => {
    const bytes = Buffer.from(fixtureWav());
    bytes.writeUInt16LE(4, 32);
    expect(() => inspectPcmWav(bytes)).toThrow();
    const empty = Buffer.from(fixtureWav().slice(0, 44));
    empty.writeUInt32LE(36, 4);
    empty.writeUInt32LE(0, 40);
    expect(() => inspectPcmWav(empty)).toThrow();
  });
  it("validates voice, speed, language and narration", () => {
    expect(validateKokoroRequest(request).speed).toBe(1);
    expect(
      validateKokoroRequest({
        ...request,
        language: "en-US",
        voiceId: "af_heart",
        speed: 1.2,
      }).language,
    ).toBe("en-us");
    for (const change of [
      { text: " " },
      { text: "a".repeat(2401) },
      { language: "de" },
      { voiceId: "../bad" },
      { speed: 0 },
      { speed: NaN },
      { speed: 1.26 },
    ])
      expect(() => validateKokoroRequest({ ...request, ...change })).toThrow();
  });
  it("rejects relative paths and invalid timeouts", () => {
    const paths = {
      pythonPath: "/python",
      scriptPath: "/script",
      modelPath: "/model",
      voicesPath: "/voices",
    };
    expect(
      () => new KokoroSpeechProvider({ ...paths, pythonPath: "python" }),
    ).toThrow();
    expect(
      () => new KokoroSpeechProvider({ ...paths, timeoutMs: 0 }),
    ).toThrow();
  });
  it("rejects pre-cancelled requests and missing runtime", async () => {
    const p = new KokoroSpeechProvider({
      pythonPath: "/nonexistent-framepilot/python",
      scriptPath: "/script",
      modelPath: "/model",
      voicesPath: "/voices",
    });
    const controller = new AbortController();
    controller.abort();
    await expect(
      p.synthesize({ ...request, signal: controller.signal }),
    ).rejects.toMatchObject({ code: "ABORTED" });
    await expect(p.synthesize(request)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
  });
  it("uses a local subprocess, validates its WAV, and cancels a running process", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-speech-test-"));
    try {
      const modelPath = join(dir, "model"),
        voicesPath = join(dir, "voices"),
        scriptPath = join(dir, "adapter.cjs");
      await writeFile(modelPath, "fixture");
      await writeFile(voicesPath, "fixture");
      const bytes = Buffer.from(fixtureWav());
      bytes.writeUInt32LE(24000, 24);
      bytes.writeUInt32LE(48000, 28);
      bytes.writeInt16LE(1000, 44);
      await writeFile(
        scriptPath,
        "require('node:fs').writeFileSync(process.argv[5], Buffer.from(" +
          JSON.stringify(bytes.toString("base64")) +
          ", 'base64'));",
      );
      const p = new KokoroSpeechProvider({
        pythonPath: process.execPath,
        scriptPath,
        modelPath,
        voicesPath,
      });
      expect((await p.synthesize(request)).description.durationMs).toBe(167);
      await writeFile(scriptPath, "setInterval(() => {}, 1000);");
      const controller = new AbortController();
      const pending = p.synthesize({ ...request, signal: controller.signal });
      const timer = setTimeout(() => controller.abort(), 100);
      try {
        await expect(pending).rejects.toMatchObject({ code: "ABORTED" });
      } finally {
        clearTimeout(timer);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("regenerates only the selected scene, preserving the previous asset and other scene", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-speech-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const first = await synthesizeScene(provider, store, scene, settings);
      const other = await synthesizeScene(
        provider,
        store,
        { ...scene, id: "two" },
        settings,
      );
      const edited = await synthesizeScene(
        provider,
        store,
        { ...scene, narration: "New narration." },
        { ...settings, speed: 1.1 },
      );
      expect(edited.sceneId).toBe(first.sceneId);
      expect(edited.narrationHash).not.toBe(first.narrationHash);
      expect(edited.asset.id).not.toBe(first.asset.id);
      expect(edited.speed).toBe(1.1);
      expect((await store.resolve(other.asset.id)).asset).toEqual(other.asset);
      expect((await store.resolve(first.asset.id)).asset).toEqual(first.asset);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects blank narration and pre-cancelled scene synthesis", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-speech-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      await expect(
        synthesizeScene(
          provider,
          store,
          { ...scene, narration: " " },
          settings,
        ),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
      const controller = new AbortController();
      controller.abort();
      await expect(
        synthesizeScene(provider, store, scene, {
          ...settings,
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ code: "ABORTED" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
