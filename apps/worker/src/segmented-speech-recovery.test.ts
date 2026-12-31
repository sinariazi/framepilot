import { createHash } from "node:crypto";
import {
  mkdtemp,
  rm,
  readdir,
  readFile,
  writeFile,
  mkdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CreateNativeVideoRequestSchema,
  SceneSchema,
  type Scene,
} from "@framepilot/schemas";
import {
  LocalAssetStore,
  QWEN_ID,
  QWEN_VOICE,
  assemblePcmSegments,
  planSpeechSegments,
  splitFailedSpeechSegment,
  reviewFreshCaptionRecovery,
  reviewSegmentedCaptionRecovery,
  reviewMeasuredCaption,
  corroboratedSegmentRecognition,
  legacyExactRecognition,
  SPEECH_SEGMENT_POLICY,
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
async function fixture(
  dir: string,
  persistentFailure = false,
  testScene: Scene = scene,
) {
  const store = await LocalAssetStore.create(dir);
  const asset = await store.put(wav(24000 * 70 + 1), {
    ...pcmDescription,
    durationMs: 70001,
  });
  if (asset.kind !== "audio") throw Error("fixture");
  const source: CaptionSource = {
    sceneId: testScene.id,
    transcript: testScene.narration,
    language: "en-us",
    narrationHash: hash(testScene.narration),
    asset,
  };
  const full = {
    id: "whisper-cpp-base.en",
    align: async () =>
      cues(
        testScene.narration.replace("oldest queue age", "all this queue age"),
      ),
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
  const input = { scene: testScene, sceneIndex: 10, source, record };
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
      expect(again!.speech.asset).toEqual(result!.speech.asset);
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

// Actual observed Base/Small transcript differences (text only); PCM/timing
// in this fixture are synthetic. Seed the *old* immutable receipt format.
it("reuses v1 receipts, accepts corroborated recognition, and retries only the last ambiguous clause", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-segments-native-evidence-"));
  try {
    const f = await fixture(dir);
    const plan = planSpeechSegments(scene.narration);
    const options = f.options;
    const key = hash(
      JSON.stringify([
        SPEECH_SEGMENT_POLICY,
        options.revisionId,
        scene.id,
        f.input.source.asset.sha256,
      ]),
    );
    const root = join(dir, "caption-segment-recovery", key);
    await mkdir(root, { recursive: true });
    const fingerprint = hash(
      JSON.stringify({
        policy: SPEECH_SEGMENT_POLICY,
        revision: options.revisionId,
        original: f.input.source.asset.sha256,
        narration: f.input.source.narrationHash,
        provider: QWEN_ID,
        voice: options.settings.voiceId,
        language: options.settings.language,
        speed: options.settings.speed,
        primary: options.primary.id,
        alternate: options.alternate.id,
        fingerprints: options.fingerprints,
      }),
    );
    const actual: Record<string, [string, string]> = {
      "1": [
        "metrics describe measured behavior such as latency, error rates, queue, age, and resource saturation.",
        "Metrics describe measured behavior, such as latency, error rates, Q, age, and resource saturation.",
      ],
      "1.0": [
        "Metrics describe measure behavior such as latency.",
        "Metrics describe measured behavior such as latency.",
      ],
      "1.1": [
        "error rates, Q, H, and resource saturation.",
        "Error rates, Q, age and resource saturation.",
      ],
      "6": [
        "If a browser requests reached the application and the database call takes most of its time, the trace helps us decide what to investigate.",
        "If a browser request reaches the application and the database call takes most of its time, the trace helps us decide what to investigate.",
      ],
      "6.0": [
        "If a browser requests reaches the application, and the database call takes most of its time.",
        "If a browser request reaches the application and the database call takes most of its time,",
      ],
      "7": [
        "It narrows the search, which correlated telemetry engineers can test a specific hypothesis and watch whether the change actually helps.",
        "It narrows the search. With correlated telemetry, engineers can test a specific hypothesis and watch whether the change actually helps.",
      ],
      "8": [
        "Check cache hit rates, observe replication lag, track oldest QH and verify payment outcomes.",
        "Check cash hit rates. Observe replication lag. Track oldest QH and verify payment outcomes.",
      ],
      "8.0": [
        "Check cache hit rates, observe replication lag,",
        "check cash hit rates, observe replication lag.",
      ],
      "8.1": [
        "track all this QH and verify payment outcomes.",
        "track all the QH and verify payment outcomes.",
      ],
    };
    let n = 0;
    async function seed(position: string, transcript: string) {
      const asset = await options.store.put(
        wav(undefined, 1400 + n++),
        pcmDescription,
      );
      if (asset.kind !== "audio") throw Error("fixture");
      const source = {
        ...f.input.source,
        asset,
        transcript,
        narrationHash: hash(transcript),
      };
      const recognition = actual[position] ?? [transcript, transcript];
      const primary = await generateCaptionRecord(
        { id: options.primary.id, align: async () => cues(recognition[0]!) },
        options.store,
        source,
      );
      const alternate = await generateCaptionRecord(
        { id: options.alternate.id, align: async () => cues(recognition[1]!) },
        options.store,
        source,
      );
      const payload = {
        identity: hash(JSON.stringify([fingerprint, position, transcript])),
        source,
        primary,
        alternate,
        accepted:
          legacyExactRecognition(primary, source) &&
          legacyExactRecognition(alternate, source),
      };
      await writeFile(
        join(root, hash(position) + ".json"),
        JSON.stringify({ payload, sha256: hash(JSON.stringify(payload)) }) +
          "\n",
      );
    }
    for (const [i, transcript] of plan.entries()) {
      await seed(String(i), transcript);
      if ([1, 6, 7, 8].includes(i)) {
        for (const [j, part] of splitFailedSpeechSegment(
          transcript,
        ).entries()) {
          await seed(i + "." + j, part);
        }
      }
    }
    expect(n).toBe(18);
    const baseline = await readFile(join(root, hash("1") + ".json"), "utf8");
    const result = await recoverSegmentedSpeech(f.input, options);
    expect(result).toBeDefined();
    expect(f.synthesize.mock.calls.map(([r]) => r.text)).toEqual([
      "track oldest queue age",
      "and verify payment outcomes.",
    ]);
    expect(await readFile(join(root, hash("1") + ".json"), "utf8")).toBe(
      baseline,
    );
    expect(result!.provenance.receipts.map((r) => r.decision)).toContain(
      "primary-exact-corroborated",
    );
    expect(result!.provenance.receipts.map((r) => r.decision)).toContain(
      "alternate-exact-corroborated",
    );
    expect(result!.input.record.provider).toBe(options.primary.id);
    expect(
      result!.input.record.cues.some((cue) =>
        cue.text.includes("requests reached"),
      ),
    ).toBe(true);
    expect(reviewMeasuredCaption(result!.input, true).status).toBe("ready");
    expect(
      reviewSegmentedCaptionRecovery(
        f.input,
        result!.input,
        result!.independent,
        result!.provenance.receipts,
        true,
      )?.status,
    ).toBe("ready");
    const invalid = result!.provenance.receipts.map((r, i) =>
      i === 1 ? { ...r, offsetMs: r.offsetMs + 1 } : r,
    );
    expect(
      reviewSegmentedCaptionRecovery(
        f.input,
        result!.input,
        result!.independent,
        invalid,
        true,
      ),
    ).toBeUndefined();
    const restored = await recoverSegmentedSpeech(f.input, options);
    expect(restored!.speech.asset).toEqual(result!.speech.asset);
    expect(f.synthesize).toHaveBeenCalledTimes(2);
    // Altered primary aggregate cannot borrow accepted constituent evidence.
    const tampered = {
      ...result!.input,
      record: {
        ...result!.input.record,
        cues: result!.input.record.cues.map((cue, i) =>
          i === 0 ? { ...cue, text: "Incorrect replacement text." } : cue,
        ),
      },
    };
    expect(
      reviewSegmentedCaptionRecovery(
        f.input,
        tampered,
        result!.independent,
        result!.provenance.receipts,
        true,
      ),
    ).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("requires at least one exact recognizer; refuses omissions, changed meaning, numbers and negation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-segments-guard-"));
  try {
    const f = await fixture(dir);
    async function check(
      transcript: string,
      primary: string,
      alternate: string,
    ) {
      const source = {
        ...f.input.source,
        transcript,
        narrationHash: hash(transcript),
      };
      const rec = async (id: string, text: string) =>
        generateCaptionRecord(
          { id, align: async () => cues(text) },
          f.options.store,
          source,
        );
      return corroboratedSegmentRecognition(
        await rec(f.options.primary.id, primary),
        await rec(f.options.alternate.id, alternate),
        source,
      );
    }
    expect(
      await check(
        "Monitor queue age alongside latency.",
        "Monitor queue age alongside latency.",
        "Monitor Q age alongside latency.",
      ),
    ).toBe("primary-exact-corroborated");
    expect(
      await check(
        "Check cache hit rates before scaling.",
        "Check cash hit rates before scaling.",
        "Check cache hit rates before scaling.",
      ),
    ).toBe("alternate-exact-corroborated");
    expect(
      await check(
        "Track oldest queue age and verify payment outcomes.",
        "Track all this QH and verify payment outcomes.",
        "Track all the QH and verify payment outcomes.",
      ),
    ).toBeUndefined();
    expect(
      await check(
        "The database rejects duplicate writes.",
        "The database accepts duplicate writes.",
        "The database rejects duplicate writes.",
      ),
    ).toBeUndefined();
    expect(
      await check(
        "Never retry after five minutes.",
        "Retry after five minutes.",
        "Never retry after five minutes.",
      ),
    ).toBeUndefined();
    expect(
      await check(
        "Wait five seconds before retrying.",
        "Wait nine seconds before retrying.",
        "Wait five seconds before retrying.",
      ),
    ).toBeUndefined();
    expect(
      await check(
        "Monitor queue age alongside latency.",
        "Monitor QH alongside latency.",
        "Monitor queue age alongside latency.",
      ),
    ).toBeUndefined();
    expect(
      await check(
        "Read this cue for the next scene.",
        "Read this queue for the next scene.",
        "Read this cue for the next scene.",
      ),
    ).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("recovers two separated held passages in context and resumes with no inference", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-context-"));
  try {
    const f = await fixture(dir);
    const plan = planSpeechSegments(scene.narration);
    const held = [plan[1]!, plan.at(-1)!];
    const calls: string[] = [];
    for (const model of [f.options.primary, f.options.alternate]) {
      model.align = async ({ audio, transcript }) => {
        calls.push(model.id);
        const isolated = held.some((line) => line.includes(transcript));
        return cues(
          isolated && audio.asset.durationMs === 6001
            ? "Completely unrelated words."
            : transcript,
        );
      };
    }
    const result = await recoverSegmentedSpeech(f.input, f.options);
    expect(result).toBeDefined();
    const receipts = result!.provenance.receipts;
    expect(
      receipts.filter((r) => r.source.asset.durationMs > 6001),
    ).toHaveLength(2);
    expect(receipts.map((r) => r.source.transcript).join(" ")).toBe(
      scene.narration,
    );
    expect(
      reviewSegmentedCaptionRecovery(
        f.input,
        result!.input,
        result!.independent,
        receipts,
        true,
      )?.status,
    ).toBe("ready");
    expect(
      f.synthesize.mock.calls.every(
        ([req]) =>
          !held.some((line) => req.text.includes(line) && req.text !== line),
      ),
    ).toBe(true);
    const before = [calls.length, f.synthesize.mock.calls.length];
    const retry = await recoverSegmentedSpeech(f.input, f.options);
    expect(retry!.speech.asset.id).toBe(result!.speech.asset.id);
    expect([calls.length, f.synthesize.mock.calls.length]).toEqual(before);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("keeps a missing negation held in context and caches both negative decisions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-context-negative-"));
  try {
    const f = await fixture(dir, true);
    const long = vi.fn();
    for (const model of [f.options.primary, f.options.alternate]) {
      model.align = async ({ audio, transcript }) => {
        if (audio.asset.durationMs > 6001) long();
        return cues(
          transcript.replace("oldest queue age", "not oldest queue age"),
        );
      };
    }
    expect(await recoverSegmentedSpeech(f.input, f.options)).toBeUndefined();
    const count = long.mock.calls.length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(12);
    expect(await recoverSegmentedSpeech(f.input, f.options)).toBeUndefined();
    expect(long).toHaveBeenCalledTimes(count);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("reuses unique verified parent passages after a successor hold without transferring the changed ending", async () => {
  const dir = await mkdtemp(join(tmpdir(), "successor-segments-"));
  try {
    const f = await fixture(dir, true);
    const parent = { revisionId: "parent", source: f.input.source };
    const exact: CaptionProvider["align"] = async ({ transcript }) =>
      cues(transcript);
    const original = await recoverSegmentedSpeech(f.input, {
      ...f.options,
      revisionId: parent.revisionId,
      primary: { ...f.options.primary, align: exact },
      alternate: { ...f.options.alternate, align: exact },
    });
    expect(original).toBeDefined();
    const transcript = scene.narration.replace(
      "customers experience.",
      "customers see.",
    );
    expect(transcript).not.toBe(scene.narration);
    const asset = await f.options.store.put(wav(24000 * 70 + 1, 2077), {
      ...pcmDescription,
      durationMs: 70001,
    });
    if (asset.kind !== "audio") throw Error("fixture");
    const source = {
      ...parent.source,
      asset,
      transcript,
      narrationHash: hash(transcript),
    };
    const input = {
      ...f.input,
      scene: { ...scene, narration: transcript },
      source,
      record: await generateCaptionRecord(
        f.options.primary,
        f.options.store,
        source,
      ),
    };
    expect(await recoverSegmentedSpeech(input, f.options)).toBeUndefined();
    f.synthesize.mockClear();
    const result = await recoverSegmentedSpeech(input, {
      ...f.options,
      parent,
    });
    expect(result).toBeDefined();
    expect(
      result!.provenance.receipts.some(
        (r) =>
          r.inheritedFrom?.revisionId === "parent" &&
          r.source.transcript.includes("oldest queue age"),
      ),
    ).toBe(true);
    expect(result!.provenance.receipts.at(-1)?.inheritedFrom).toBeUndefined();
    expect(
      reviewSegmentedCaptionRecovery(
        input,
        result!.input,
        result!.independent,
        result!.provenance.receipts,
        true,
      )?.status,
    ).toBe("ready");
    expect(f.synthesize).not.toHaveBeenCalled();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("re-evaluates unchanged v1 numeric segment receipts without synthesis or recognition", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-scaled-segments-"));
  try {
    const testScene = SceneSchema.parse({
      id: "numeric-opening",
      estimatedDurationSec: 8,
      type: "typography",
      props: { headline: "Database indexes", animation: "fade-up" },
      narration:
        "Your database has ten million records. You need to find just one customer.",
    });
    const f = await fixture(dir, false, testScene);
    const { options } = f;
    const key = hash(
      JSON.stringify([
        SPEECH_SEGMENT_POLICY,
        options.revisionId,
        testScene.id,
        f.input.source.asset.sha256,
      ]),
    );
    const root = join(dir, "caption-segment-recovery", key);
    await mkdir(root, { recursive: true });
    const fingerprint = hash(
      JSON.stringify({
        policy: SPEECH_SEGMENT_POLICY,
        revision: options.revisionId,
        original: f.input.source.asset.sha256,
        narration: f.input.source.narrationHash,
        provider: QWEN_ID,
        voice: options.settings.voiceId,
        language: options.settings.language,
        speed: options.settings.speed,
        primary: options.primary.id,
        alternate: options.alternate.id,
        fingerprints: options.fingerprints,
      }),
    );
    const stored = new Map<string, string>();
    for (const [i, transcript] of planSpeechSegments(
      testScene.narration,
    ).entries()) {
      const asset = await options.store.put(
        wav(undefined, 1400 + i),
        pcmDescription,
      );
      if (asset.kind !== "audio") throw Error("fixture");
      const source = {
        ...f.input.source,
        asset,
        transcript,
        narrationHash: hash(transcript),
      };
      const recognize = (id: string) =>
        generateCaptionRecord(
          {
            id,
            align: async () =>
              cues(transcript.replace("ten million", "10 million")),
          },
          options.store,
          source,
        );
      const primary = await recognize(options.primary.id);
      const alternate = await recognize(options.alternate.id);
      const payload = {
        identity: hash(JSON.stringify([fingerprint, String(i), transcript])),
        source,
        primary,
        alternate,
        accepted:
          legacyExactRecognition(primary, source) &&
          legacyExactRecognition(alternate, source),
      };
      if (i === 0) expect(payload.accepted).toBe(false);
      const path = join(root, hash(String(i)) + ".json");
      const bytes =
        JSON.stringify({ payload, sha256: hash(JSON.stringify(payload)) }) +
        "\n";
      await writeFile(path, bytes);
      stored.set(path, bytes);
    }
    const primary = vi.spyOn(options.primary, "align");
    const alternate = vi.spyOn(options.alternate, "align");
    const result = await recoverSegmentedSpeech(f.input, options);
    expect(result).toBeDefined();
    expect(result!.provenance.receipts[0]!.decision).toBe("dual-exact");
    expect(
      reviewSegmentedCaptionRecovery(
        f.input,
        result!.input,
        result!.independent,
        result!.provenance.receipts,
        true,
      )?.status,
    ).toBe("ready");
    expect(
      (await recoverSegmentedSpeech(f.input, options))!.speech.asset,
    ).toEqual(result!.speech.asset);
    expect(f.synthesize).not.toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(alternate).not.toHaveBeenCalled();
    for (const [path, bytes] of stored)
      expect(await readFile(path, "utf8")).toBe(bytes);
    // Even re-sealing an inconsistent historical decision is rejected.
    const path = join(root, hash("0") + ".json");
    const envelope = JSON.parse(await readFile(path, "utf8"));
    envelope.payload.accepted = true;
    envelope.sha256 = hash(JSON.stringify(envelope.payload));
    await writeFile(path, JSON.stringify(envelope));
    await expect(recoverSegmentedSpeech(f.input, options)).rejects.toThrow(
      "decision mismatch",
    );
    expect(f.synthesize).not.toHaveBeenCalled();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
