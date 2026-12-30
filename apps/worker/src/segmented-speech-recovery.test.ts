import { createHash } from "node:crypto";
import { mkdtemp, rm, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CreateNativeVideoRequestSchema } from "@framepilot/schemas";
import {
  LocalAssetStore,
  QWEN_ID,
  QWEN_VOICE,
  assemblePcmSegments,
  planSpeechSegments,
  splitFailedSpeechSegment,
  reviewFreshCaptionRecovery,
  generateCaptionRecord,
  type CaptionProvider,
  type SpeechProvider,
  type CaptionSource,
} from "@framepilot/media";
import { recoverSegmentedSpeech } from "./segmented-speech-recovery.ts";
import request from "../../../content/systems-of-tomorrow/system-design-15-concepts-v1/storyboard.json" with { type: "json" };

const scene =
  CreateNativeVideoRequestSchema.parse(request).authoredStoryboard!.scenes[9]!;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
// Test-only PCM; these recognition outputs are synthetic, not listening evidence.
function wav(frames = 24000 * 6 + 1, tone = 1000) {
  const b = Buffer.alloc(44 + frames * 2);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(frames * 2, 40);
  b.writeInt16LE(tone, 44);
  return b;
}
const pcmDescription = {
  kind: "audio" as const,
  mimeType: "audio/wav" as const,
  durationMs: 6001,
  provenance: { source: "generated" as const, provider: QWEN_ID },
};
function cues(text: string) {
  const words = text.split(/\s+/);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 8)
    chunks.push(words.slice(i, i + 8).join(" "));
  return chunks.map((text, i) => ({
    id: "cue-" + i,
    text,
    startMs: i * 1000,
    endMs: (i + 1) * 1000,
  }));
}
async function fixture(dir: string, persistentFailure = false) {
  const store = await LocalAssetStore.create(dir);
  const asset = await store.put(wav(24000 * 70 + 1), {
    ...pcmDescription,
    durationMs: 70001,
  });
  if (asset.kind !== "audio") throw Error("fixture");
  const source: CaptionSource = {
    sceneId: scene.id,
    transcript: scene.narration,
    language: "en-us",
    narrationHash: hash(scene.narration),
    asset,
  };
  const full = {
    id: "whisper-cpp-base.en",
    align: async () =>
      cues(scene.narration.replace("oldest queue age", "all this queue age")),
  };
  const record = await generateCaptionRecord(full, store, source);
  let count = 0;
  let active = 0;
  const synthesize = vi.fn<SpeechProvider["synthesize"]>(async () => {
    expect(active++).toBe(0);
    try {
      return {
        bytes: wav(undefined, 1000 + ++count),
        description: pcmDescription,
      };
    } finally {
      active--;
    }
  });
  const provider: SpeechProvider = { id: QWEN_ID, synthesize };
  const recognition = (id: string): CaptionProvider => ({
    id,
    async align({ transcript }) {
      expect(active++).toBe(0);
      try {
        const bad =
          transcript.includes("oldest queue age") &&
          (persistentFailure || transcript.includes("Check cache hit rates"));
        return cues(
          bad
            ? transcript.replace("oldest queue age", "all this queue age")
            : transcript,
        );
      } finally {
        active--;
      }
    },
  });
  const signal = new AbortController().signal;
  const input = { scene, sceneIndex: 10, source, record };
  const options = {
    dataDir: dir,
    revisionId: "revision",
    store,
    provider,
    primary: recognition("whisper-cpp-base.en"),
    alternate: recognition("whisper-cpp-small.en"),
    settings: { language: "en-us", voiceId: QWEN_VOICE, speed: 1, signal },
    fingerprints: {
      speech: "a".repeat(64),
      caption: "b".repeat(64),
      alternate: "c".repeat(64),
    },
    signal,
    beforeInference: vi.fn(async () => {}),
  };
  return { input, options, synthesize };
}

describe("shared segmented Qwen recovery", () => {
  it("plans the actual observed failing phrase without modifying approved words", () => {
    const plan = planSpeechSegments(scene.narration);
    expect(plan.join(" ")).toBe(scene.narration);
    const failed = plan.find((t) => t.includes("oldest queue age"))!;
    expect(splitFailedSpeechSegment(failed)).toEqual([
      "Check cache hit rates, observe replication lag,",
      "track oldest queue age and verify payment outcomes.",
    ]);
    const other =
      "This payment is not accepted. The budget is 100 milliseconds; retries must never charge twice.";
    expect(planSpeechSegments(other).join(" ")).toBe(other);
  });
  it("uses exact sample offsets, not guessed timings", () => {
    const output = assemblePcmSegments([wav(25), wav(49)]);
    expect(output.offsetsMs).toEqual([0, 102]);
    expect(output.durationMs).toBe(105);
    expect(output.bytes.readInt16LE(44 + 102 * 48)).toBe(1000);
  });
  it("retries only failed passages and reuses durable verified segment receipts", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-segments-"));
    try {
      const f = await fixture(dir);
      const result = await recoverSegmentedSpeech(f.input, f.options);
      expect(result).toBeDefined();
      expect(f.synthesize).toHaveBeenCalledTimes(
        planSpeechSegments(scene.narration).length + 2,
      );
      expect(result!.speech.asset.id).not.toBe(f.input.source.asset.id);
      expect(result!.input.record.audioSha256).toBe(
        result!.speech.asset.sha256,
      );
      expect(
        reviewFreshCaptionRecovery(
          f.input,
          result!.input,
          result!.independent,
          true,
        )?.status,
      ).toBe("ready");
      const calls = f.synthesize.mock.calls.length;
      const again = await recoverSegmentedSpeech(f.input, f.options);
      expect(again!.speech.asset.sha256).toBe(result!.speech.asset.sha256);
      expect(f.synthesize).toHaveBeenCalledTimes(calls);
      await expect(
        recoverSegmentedSpeech(f.input, {
          ...f.options,
          fingerprints: { ...f.options.fingerprints, speech: "d".repeat(64) },
        }),
      ).rejects.toThrow("identity mismatch");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("resumes staged speech and primary recognition after alternate interruption", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-segments-interrupted-"));
    try {
      const f = await fixture(dir);
      const alternate = f.options.alternate;
      const primary = vi.spyOn(f.options.primary, "align");
      const align = vi
        .spyOn(alternate, "align")
        .mockRejectedValueOnce(new Error("interrupted"));
      await expect(recoverSegmentedSpeech(f.input, f.options)).rejects.toThrow(
        "interrupted",
      );
      expect(f.synthesize).toHaveBeenCalledTimes(1);
      expect(primary).toHaveBeenCalledTimes(1);
      const result = await recoverSegmentedSpeech(f.input, f.options);
      expect(result).toBeDefined();
      expect(f.synthesize).toHaveBeenCalledTimes(
        planSpeechSegments(scene.narration).length + 2,
      );
      expect(primary).toHaveBeenCalledTimes(f.synthesize.mock.calls.length);
      expect(align).toHaveBeenCalledTimes(primary.mock.calls.length + 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects changed receipt payload before more inference", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-segments-corrupt-"));
    try {
      const f = await fixture(dir, true);
      expect(await recoverSegmentedSpeech(f.input, f.options)).toBeUndefined();
      const root = join(dir, "caption-segment-recovery");
      const sub = (await readdir(root))[0]!;
      const path = join(root, sub, hash("0") + ".json");
      const envelope = JSON.parse(await readFile(path, "utf8"));
      envelope.payload.accepted = false;
      await writeFile(path, JSON.stringify(envelope));
      const calls = f.synthesize.mock.calls.length;
      await expect(recoverSegmentedSpeech(f.input, f.options)).rejects.toThrow(
        "checksum mismatch",
      );
      expect(f.synthesize).toHaveBeenCalledTimes(calls);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("holds recurring mismatches without repeating synthesis on retry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-segments-held-"));
    try {
      const f = await fixture(dir, true);
      expect(await recoverSegmentedSpeech(f.input, f.options)).toBeUndefined();
      const calls = f.synthesize.mock.calls.length;
      expect(await recoverSegmentedSpeech(f.input, f.options)).toBeUndefined();
      expect(f.synthesize).toHaveBeenCalledTimes(calls);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
