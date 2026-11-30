import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalAssetStore,
  parseWhisperCaptions,
  validateCaptions,
  serializeSrt,
  serializeVtt,
  loadCaptionSource,
  generateCaptionRecord,
  validateCaptionRecord,
  WhisperCaptionProvider,
  type CaptionProvider,
} from "./index.ts";
import { fixtureWav } from "./fixture.ts";

const cues = [
  { id: "cue-1", startMs: 0, endMs: 100, text: "Small & steady." },
  { id: "cue-2", startMs: 100, endMs: 250, text: "Keep going." },
];
const whisper = {
  transcription: [
    { offsets: { from: 0, to: 100 }, text: " Small & steady. " },
    { offsets: { from: 100, to: 260 }, text: " Keep going." },
  ],
};
const scene = {
  id: "one",
  type: "typography",
  estimatedDurationSec: 2,
  narration: "Small habits matter.",
  props: { headline: "Small habits", animation: "fade-up" },
};

describe("caption timing and alignment", () => {
  it("reads actual Whisper millisecond offsets and clamps small end rounding", () => {
    expect(parseWhisperCaptions(whisper, 250)).toEqual(cues);
  });
  it("merges the observed zero-duration trailing word without changing timestamps", () => {
    const normalized = parseWhisperCaptions(
      {
        transcription: [
          {
            offsets: { from: 0, to: 4440 },
            text: " Good feedback, like correct or wrong, helps AI understand",
          },
          { offsets: { from: 4440, to: 4440 }, text: " better." },
          {
            offsets: { from: 4440, to: 6800 },
            text: " It uses this to refine its learning process.",
          },
        ],
      },
      7027,
    );
    expect(normalized).toEqual([
      {
        id: "cue-1",
        startMs: 0,
        endMs: 4440,
        text: "Good feedback, like correct or wrong, helps AI understand better.",
      },
      {
        id: "cue-2",
        startMs: 4440,
        endMs: 6800,
        text: "It uses this to refine its learning process.",
      },
    ]);
    expect(serializeSrt(normalized, 7027)).toContain("understand better.");
    expect(serializeVtt(normalized, 7027)).toContain("understand better.");
  });
  it("rejects zero-duration fragments away from a preceding cue boundary", () => {
    for (const at of [50, 101, 251]) {
      expect(() =>
        parseWhisperCaptions(
          {
            transcription: [
              { offsets: { from: 0, to: 100 }, text: "First" },
              { offsets: { from: at, to: at }, text: "word" },
            ],
          },
          250,
        ),
      ).toThrow();
    }
  });
  it("retains strict text and timing validation after normalization", () => {
    for (const text of ["<bad>", "x".repeat(301), "-->"]) {
      expect(() =>
        parseWhisperCaptions(
          {
            transcription: [
              { offsets: { from: 0, to: 100 }, text: "First" },
              { offsets: { from: 100, to: 100 }, text },
            ],
          },
          250,
        ),
      ).toThrow();
    }
    expect(() =>
      validateCaptions(
        [{ id: "zero", startMs: 100, endMs: 100, text: "word" }],
        250,
      ),
    ).toThrow();
  });
  it("rejects missing, invalid or out-of-bounds transcription", () => {
    for (const input of [
      {},
      { transcription: [] },
      { transcription: [{ offsets: { from: 0, to: 501 }, text: "Bad" }] },
      { transcription: [{ offsets: { from: -1, to: 100 }, text: "Bad" }] },
      { transcription: [{ offsets: { from: 10, to: 10 }, text: "Bad" }] },
    ])
      expect(() => parseWhisperCaptions(input, 250)).toThrow();
  });
  it("rejects duplicate IDs, overlap and invalid ordering", () => {
    expect(() =>
      validateCaptions([cues[0], { ...cues[1], id: "cue-1" }], 250),
    ).toThrow();
    expect(() =>
      validateCaptions([cues[0], { ...cues[1], startMs: 90 }], 250),
    ).toThrow();
    expect(() => validateCaptions([...cues].reverse(), 250)).toThrow();
  });
  it("rejects excessive, blank and unsafe cue text", () => {
    for (const text of [
      " ",
      "<b>bad</b>",
      "hello\nworld",
      "hello --> world",
      "x".repeat(301),
    ])
      expect(() => validateCaptions([{ ...cues[0], text }], 250)).toThrow();
    expect(() => validateCaptions([{ ...cues[0], endMs: 251 }], 250)).toThrow();
  });
  it("serializes exact SRT and WebVTT timestamps and escapes ampersands", () => {
    expect(serializeSrt(cues, 250)).toBe(
      "1\n00:00:00,000 --> 00:00:00,100\nSmall & steady.\n\n2\n00:00:00,100 --> 00:00:00,250\nKeep going.\n",
    );
    expect(serializeVtt(cues, 250)).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:00.100\nSmall &amp; steady.\n\n00:00:00.100 --> 00:00:00.250\nKeep going.\n",
    );
  });
  it("supports manual corrections without moving timings", () => {
    const edited = [{ ...cues[0], text: "Small and steady." }, cues[1]];
    expect(validateCaptions(edited, 250)).toEqual(edited);
    expect(serializeSrt(edited, 250)).toContain("Small and steady.");
  });
  it("rejects invalid Whisper configuration", () => {
    expect(
      () =>
        new WhisperCaptionProvider({
          whisperPath: "",
          ffmpegPath: "ffmpeg",
          modelPath: "/model",
        }),
    ).toThrow();
    expect(
      () =>
        new WhisperCaptionProvider({
          whisperPath: "whisper-cli",
          ffmpegPath: "ffmpeg",
          modelPath: "relative",
        }),
    ).toThrow();
  });
  it("rejects pre-cancelled requests", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-caption-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const asset = await store.put(fixtureWav(), {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 250,
        provenance: { source: "built-in" },
      });
      if (asset.kind !== "audio") throw Error();
      const controller = new AbortController();
      controller.abort();
      const p = new WhisperCaptionProvider({
        whisperPath: "whisper-cli",
        ffmpegPath: "ffmpeg",
        modelPath: "/model",
      });
      await expect(
        p.align({
          audio: { asset, bytes: fixtureWav() },
          language: "en",
          transcript: "test",
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ code: "ABORTED" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("binds editable captions to exact narration and audio asset", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-caption-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const asset = await store.put(fixtureWav(), {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 250,
        provenance: { source: "built-in" },
      });
      const speech = {
        schemaVersion: 1,
        sceneId: "one",
        language: "en",
        narrationHash: createHash("sha256")
          .update(scene.narration)
          .digest("hex"),
        asset,
      };
      const source = await loadCaptionSource(scene, speech, "en", store);
      const provider: CaptionProvider = {
        id: "fixture",
        async align() {
          return cues;
        },
      };
      const record = await generateCaptionRecord(provider, store, source);
      expect(record.audioAssetId).toBe(asset.id);
      expect(record.cues).toEqual(cues);
      expect(
        validateCaptionRecord(
          { ...record, cues: [{ ...cues[0], text: "Corrected." }, cues[1]] },
          source,
        ).cues[0]?.text,
      ).toBe("Corrected.");
      await expect(
        loadCaptionSource(
          { ...scene, narration: "Changed." },
          speech,
          "en",
          store,
        ),
      ).rejects.toMatchObject({ code: "STALE" });
      const another = await store.put(fixtureWav(), {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 250,
        provenance: { source: "built-in" },
      });
      const newer = await loadCaptionSource(
        scene,
        { ...speech, asset: another },
        "en",
        store,
      );
      expect(() => validateCaptionRecord(record, newer)).toThrow(
        "different narration or audio",
      );
      expect(() =>
        validateCaptionRecord({ ...record, audioSha256: "wrong" }, source),
      ).toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects silent PCM before invoking Whisper", async () => {
    const dir = await mkdtemp(join(tmpdir(), "framepilot-caption-test-"));
    try {
      const store = await LocalAssetStore.create(dir);
      const asset = await store.put(fixtureWav(), {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 250,
        provenance: { source: "built-in" },
      });
      if (asset.kind !== "audio") throw Error();
      const p = new WhisperCaptionProvider({
        whisperPath: "whisper-cli",
        ffmpegPath: "ffmpeg",
        modelPath: "/model",
      });
      await expect(
        p.align({
          audio: { asset, bytes: fixtureWav() },
          language: "en",
          transcript: "test",
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
