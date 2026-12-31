import { createHash } from "node:crypto";
import {
  mkdtemp,
  rm,
  readdir,
  readFile,
  mkdir,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  CreateNativeVideoRequestSchema,
  resolveCaptionAnchors,
} from "@framepilot/schemas";
import {
  LocalAssetStore,
  KOKORO_ID,
  QWEN_ID,
  QWEN_VOICE,
  captionRecoveryEvidence,
  aggregateSegmentRecognition,
  SEGMENT_RECOGNITION_POLICY,
  makeCaptionRecovery,
  saveCaptionRecovery,
  eligibleAutomaticCaptionRecovery,
  reviewAutomaticCaptionRecovery,
  type CaptionRecord,
  type CaptionSource,
} from "@framepilot/media";
import { preserveMediaRetryCheckpoints } from "../../../packages/storage/src/workflow.ts";
import type { QueueJob, WorkflowService } from "@framepilot/storage";
import { compileAudioTimeline } from "../../../packages/timeline/src/audio.ts";
import { captionCacheKey, speechCacheKey } from "./artifact-cache.ts";
import { restoreCaptionCheckpoints } from "./caption-checkpoints.ts";
import { reviewCaptionsWithAutomaticRecovery } from "./automatic-caption-recovery.ts";
import request from "../../../content/systems-of-tomorrow/api-retry-crash-gap-qwen-short-v1/storyboard.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };

const board = CreateNativeVideoRequestSchema.parse(request).authoredStoryboard!;
const sha = (s: string | Uint8Array) =>
  createHash("sha256").update(s).digest("hex");
const date = "2026-12-29T00:00:00.000Z";
const job: QueueJob = {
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

async function fixture(provider: string, dir: string, ownerScenes = [1, 5]) {
  const store = await LocalAssetStore.create(dir);
  const bytes = Buffer.alloc(44 + 24000 * 2 * 12);
  bytes.write("RIFF");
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
  bytes.writeUInt32LE(bytes.length - 44, 40);
  const options = {
    dataDir: dir,
    language: "en-us",
    voiceId: provider === QWEN_ID ? QWEN_VOICE : "af_sarah",
    speed: 1,
    speechProvider: provider,
    captionProvider: "whisper-cpp-base.en",
    fingerprints: { speech: "a".repeat(64), caption: "b".repeat(64) },
    signal: new AbortController().signal,
  };
  type Row = NonNullable<Awaited<ReturnType<WorkflowService["mediaRecord"]>>>;
  const rows = new Map<string, Row>();
  const cache = new Map<string, unknown>();
  const sources: CaptionSource[] = [];
  const records: CaptionRecord[] = [];
  const approvedTexts: string[][] = [];
  for (const [i, scene] of board.scenes.entries()) {
    bytes.writeInt16LE(1000 + i, 44);
    const asset = await store.put(bytes, {
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 12000,
      provenance: { source: "generated", provider },
    });
    if (asset.kind !== "audio" || scene.type !== "diagram")
      throw Error("fixture");
    const approved =
      i === 1
        ? [
            "The fix starts before you send the request.",
            "Generate an idempotency key.",
            "When you retry, send the same key with the same payment details.",
          ]
        : scene.authoredMotion!.anchors.map((a) => a.phrase);
    const raw =
      i === 1
        ? [
            "The fix starts before you send a request.",
            "Generate and add the Importancy key.",
            approved[2]!,
          ]
        : i === 5
          ? [
              "To request one charge within the provider's documented retry guarantees,",
              "that is idempotency repeat delivery without repeating the intended effect.",
            ]
          : approved;
    const source: CaptionSource = {
      sceneId: scene.id,
      narrationHash: sha(scene.narration),
      transcript: scene.narration,
      language: options.language,
      asset,
    };
    const speech = {
      schemaVersion: 1,
      sceneId: scene.id,
      narrationHash: source.narrationHash,
      language: options.language,
      provider,
      voiceId: options.voiceId,
      speed: 1,
      elapsedMs: 10,
      asset,
    };
    const record: CaptionRecord = {
      schemaVersion: 1,
      sceneId: scene.id,
      narrationHash: source.narrationHash,
      language: options.language,
      audioAssetId: asset.id,
      audioSha256: asset.sha256,
      audioDurationMs: 12000,
      provider: options.captionProvider,
      cues: raw.map((text, n) => ({
        id: "cue-" + n,
        startMs: 4000 * n,
        endMs: 4000 * (n + 1),
        text,
      })),
    };
    cache.set(
      speechCacheKey({
        sceneId: scene.id,
        narration: scene.narration,
        language: options.language,
        provider,
        voiceId: options.voiceId,
        speed: 1,
        fingerprint: options.fingerprints.speech,
      }),
      speech,
    );
    cache.set(
      captionCacheKey({
        sceneId: scene.id,
        narration: scene.narration,
        language: options.language,
        audioId: asset.id,
        audioSha256: asset.sha256,
        durationMs: 12000,
        provider: options.captionProvider,
        fingerprint: options.fingerprints.caption,
      }),
      record,
    );
    sources.push(source);
    records.push(record);
    approvedTexts.push(approved);
    if (ownerScenes.includes(i)) {
      const { rawSha256, audioAssetId, audioSha256 } = captionRecoveryEvidence(
        record,
        source,
      );
      const receipt = makeCaptionRecovery("revision", record, source, {
        sceneId: scene.id,
        rawSha256,
        audioAssetId,
        audioSha256,
        confirmed: true,
        texts: approved,
      });
      await saveCaptionRecovery(dir, "revision", record, source, receipt);
    }
  }
  const service = {
    mediaRecord: vi.fn(async (_revision: string, id: string) => rows.get(id)),
    cached: vi.fn(async (_project: string, _kind: string, key: string) =>
      cache.get(key),
    ),
    matchesRegisteredAsset: vi.fn(async (asset: CaptionSource["asset"]) =>
      sources.some(
        (s) => s.asset.id === asset.id && s.asset.sha256 === asset.sha256,
      ),
    ),
    checkpoint: vi.fn(
      async (
        _job: QueueJob,
        id: string,
        speech: unknown,
        captions: unknown,
      ) => {
        rows.set(id, { speech, captions });
      },
    ),
  } satisfies Pick<
    WorkflowService,
    "mediaRecord" | "cached" | "matchesRegisteredAsset" | "checkpoint"
  >;
  return {
    store,
    options,
    service,
    rows,
    cache,
    sources,
    records,
    approvedTexts,
  };
}

describe.each([QWEN_ID, KOKORO_ID])("six-scene recovery: %s", (provider) => {
  it("restores deleted checkpoints and recompiles timeline and anchors; subsequent retry needs no cache", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-caption-checkpoints-"));
    try {
      const f = await fixture(provider, dir);
      const original = JSON.stringify(f.records);
      expect(f.rows.size).toBe(0);
      const inputs = await restoreCaptionCheckpoints(
        f.service,
        job,
        board.scenes,
        f.store,
        f.options,
      );
      expect(f.service.checkpoint).toHaveBeenCalledTimes(6);
      expect(f.rows.size).toBe(6);
      const alternate = vi.fn(async () => undefined);
      const reviewed = await reviewCaptionsWithAutomaticRecovery(inputs, true, {
        ...f.options,
        store: f.store,
        revisionId: "revision",
        alternate,
      });
      expect(reviewed.map((e) => e.result.status)).toEqual(
        Array(6).fill("ready"),
      );
      expect(alternate).not.toHaveBeenCalled();
      const manifest = compileAudioTimeline(
        board,
        { ...theme, id: board.themeId },
        reviewed.map(({ input, result }, i) => {
          if (result.status !== "ready") throw Error("held");
          if (input.scene.type === "diagram" && input.scene.authoredMotion)
            expect(
              resolveCaptionAnchors(
                result.cues,
                input.scene.authoredMotion.anchors,
              ).length,
            ).toBeGreaterThan(0);
          return {
            sceneId: input.scene.id,
            asset: input.source.asset,
            captions: result.cues,
            pauseAfterMs: i === 5 ? 0 : 250,
          };
        }),
        {
          manifestId: "manifest",
          projectId: "project",
          revisionId: "revision",
          componentVersion: "1",
          seed: 42,
        },
      );
      expect(manifest.scenes.map((s) => s.audioAssetId)).toEqual(
        f.sources.map((s) => s.asset.id),
      );
      expect(manifest.durationInFrames).toBe(
        Math.ceil(((72000 + 1250) * 30) / 1000),
      );
      expect(JSON.stringify(f.records)).toBe(original);
      for (const [i, input] of inputs.entries()) {
        expect(input.source.asset.sha256).toBe(f.sources[i]!.asset.sha256);
        expect(f.rows.get(input.scene.id)?.captions).toEqual(f.records[i]);
        expect(sha((await f.store.read(input.source.asset.id)).bytes)).toBe(
          input.source.asset.sha256,
        );
      }
      f.cache.clear();
      f.service.cached.mockClear();
      await restoreCaptionCheckpoints(
        f.service,
        job,
        board.scenes,
        f.store,
        f.options,
      );
      expect(f.service.cached).not.toHaveBeenCalled();
      expect(f.service.checkpoint).toHaveBeenCalledTimes(6);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("fails closed before any writes if an exact receipt cannot be matched", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-caption-stale-"));
    try {
      const f = await fixture(provider, dir);
      f.records[5]!.cues[0]!.text += " changed";
      await expect(
        restoreCaptionCheckpoints(
          f.service,
          job,
          board.scenes,
          f.store,
          f.options,
        ),
      ).rejects.toMatchObject({ code: "owner-receipt-coverage-mismatch" });
      expect(f.service.checkpoint).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
it("keeps checkpoints only for same-settings unfrozen retries", () => {
  const voice = { voiceId: QWEN_VOICE, speed: 1 } as const;
  expect(preserveMediaRetryCheckpoints(voice, voice, false)).toBe(true);
  expect(
    preserveMediaRetryCheckpoints(
      voice,
      { voiceId: "af_sarah", speed: 1 },
      false,
    ),
  ).toBe(false);
  expect(preserveMediaRetryCheckpoints(voice, voice, true)).toBe(false);
  expect(preserveMediaRetryCheckpoints(undefined, voice, false)).toBe(false);
});
it.each([QWEN_ID, KOKORO_ID])(
  "automatic exact-script second pass uses saved audio and preserves raw evidence (%s)",
  async (provider) => {
    const dir = await mkdtemp(join(tmpdir(), "fp-caption-automatic-"));
    try {
      const f = await fixture(provider, dir, [5]);
      f.records[1]!.cues[1]!.text = "Generate the importance phrase.";
      const inputs = await restoreCaptionCheckpoints(
        f.service,
        job,
        board.scenes,
        f.store,
        f.options,
      );
      const align = vi.fn(async () =>
        f.records[1]!.cues.map((cue, i) => ({
          ...cue,
          text: f.approvedTexts[1]![i]!,
        })),
      );
      const alternate = vi.fn(async () => ({
        provider: { id: "whisper-cpp-small.en", align },
        modelSha256: "c".repeat(64),
      }));
      const reviewed = await reviewCaptionsWithAutomaticRecovery(inputs, true, {
        ...f.options,
        store: f.store,
        revisionId: "revision",
        alternate,
      });
      expect(reviewed.map((e) => e.result.status)).toEqual(
        Array(6).fill("ready"),
      );
      expect(align).toHaveBeenCalledTimes(1);
      expect(f.rows.get(board.scenes[1]!.id)?.captions).toEqual(f.records[1]);
      const evidenceDir = join(
        dir,
        "caption-automatic-recovery",
        sha("revision"),
      );
      const files = await readdir(evidenceDir);
      expect(files).toHaveLength(1);
      const evidence = JSON.parse(
        await readFile(join(evidenceDir, files[0]!), "utf8"),
      );
      expect(evidence.primary).toEqual(f.records[1]);
      expect(evidence.candidate.audioSha256).toBe(f.sources[1]!.asset.sha256);
      expect(evidence.accepted).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
it("does not automatically authorize missing numerals, negation, or an inexact alternate", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-caption-protection-"));
  try {
    const f = await fixture(QWEN_ID, dir);
    expect(eligibleAutomaticCaptionRecovery(f.records[5]!, f.sources[5]!)).toBe(
      false,
    );
    const original = f.records[1]!,
      source = f.sources[1]!;
    original.cues[1]!.text = "Generate the importance phrase.";
    expect(eligibleAutomaticCaptionRecovery(original, source)).toBe(true);
    const input = {
      scene: board.scenes[1]!,
      sceneIndex: 2,
      source,
      record: original,
    };
    const exact = {
      ...original,
      provider: "whisper-cpp-small.en",
      cues: original.cues.map((cue, i) => ({
        ...cue,
        text: f.approvedTexts[1]![i]!,
      })),
    };
    expect(reviewAutomaticCaptionRecovery(input, exact, true)?.status).toBe(
      "ready",
    );
    expect(
      reviewAutomaticCaptionRecovery(
        input,
        { ...exact, provider: original.provider },
        true,
      ),
    ).toBeUndefined();
    expect(
      reviewAutomaticCaptionRecovery(
        input,
        {
          ...exact,
          cues: exact.cues.map((cue, i) =>
            i === 1 ? { ...cue, text: "Generate an unrelated key." } : cue,
          ),
        },
        true,
      ),
    ).toBeUndefined();
    const wrongNegation = {
      ...original,
      cues: original.cues.map((cue, i) =>
        i === 1 ? { ...cue, text: "Do not generate an idempotency key." } : cue,
      ),
    };
    expect(eligibleAutomaticCaptionRecovery(wrongNegation, source)).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("reports missing cache or corrupt retained records before restoring any rows", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-caption-missing-"));
  try {
    const f = await fixture(QWEN_ID, dir);
    const speechKey = [...f.cache.keys()][0]!,
      speech = f.cache.get(speechKey);
    f.cache.delete(speechKey);
    await expect(
      restoreCaptionCheckpoints(
        f.service,
        job,
        board.scenes,
        f.store,
        f.options,
      ),
    ).rejects.toMatchObject({
      sceneId: "charge-01",
      code: "speech-cache-missing-or-invalid",
    });
    expect(f.service.checkpoint).not.toHaveBeenCalled();
    f.cache.set(speechKey, speech);
    f.rows.set("charge-01", {
      speech,
      captions: { ...f.records[0], audioSha256: "0".repeat(64) },
    });
    await expect(
      restoreCaptionCheckpoints(
        f.service,
        job,
        board.scenes,
        f.store,
        f.options,
      ),
    ).rejects.toMatchObject({
      sceneId: "charge-01",
      code: "retained-caption-invalid",
    });
    expect(f.service.checkpoint).not.toHaveBeenCalled();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("reuses complete registered revision rows without receipts or cache aliases after runtime change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fp-caption-retained-"));
  try {
    const f = await fixture(QWEN_ID, dir, []);
    // Populate the authoritative rows from the exact previous production cache.
    for (const [i, scene] of board.scenes.entries()) {
      const speech = f.cache.get(
        speechCacheKey({
          sceneId: scene.id,
          narration: scene.narration,
          language: f.options.language,
          provider: QWEN_ID,
          voiceId: QWEN_VOICE,
          speed: 1,
          fingerprint: f.options.fingerprints.speech,
        }),
      );
      f.rows.set(scene.id, { speech, captions: f.records[i] });
    }
    f.cache.clear();
    const options = {
      ...f.options,
      retainedOnly: true,
      fingerprints: { speech: "c".repeat(64), caption: "d".repeat(64) },
    };
    const inputs = await restoreCaptionCheckpoints(
      f.service,
      job,
      board.scenes,
      f.store,
      options,
    );
    expect(inputs.map((input) => input.source.asset.id)).toEqual(
      f.sources.map((s) => s.asset.id),
    );
    expect(f.service.cached).not.toHaveBeenCalled();
    expect(f.service.checkpoint).not.toHaveBeenCalled();
    f.rows.delete(board.scenes[0]!.id);
    await expect(
      restoreCaptionCheckpoints(f.service, job, board.scenes, f.store, options),
    ).rejects.toMatchObject({ code: "retained-checkpoint-missing" });
    expect(f.service.checkpoint).not.toHaveBeenCalled();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it.each([true, false])(
  "fresh speech recovery is lease-published only after dual recognition, and reserved once (%s)",
  async (accept) => {
    const dir = await mkdtemp(join(tmpdir(), "fp-fresh-caption-"));
    try {
      const f = await fixture(QWEN_ID, dir, []);
      const record = f.records[1]!;
      record.cues[1]!.text = "Generate the importance phrase.";
      const source = f.sources[1]!;
      const original = {
        scene: board.scenes[1]!,
        sceneIndex: 2,
        source,
        record,
      };
      // Two distinct stored fixture assets; synthetic recognition, no real TTS.
      const freshSource = { ...source, asset: f.sources[0]!.asset };
      const exact = {
        ...record,
        audioAssetId: freshSource.asset.id,
        audioSha256: freshSource.asset.sha256,
        cues: record.cues.map((cue, i) => ({
          ...cue,
          text: f.approvedTexts[1]![i]!,
        })),
      };
      const commit = vi.fn(async () => {});
      const regenerate = vi.fn(async () => ({
        input: { ...original, source: freshSource, record: exact },
        independent: {
          ...exact,
          provider: "whisper-cpp-small.en",
          cues: accept ? exact.cues : record.cues,
        },
        speech: { asset: freshSource.asset },
        commit,
      }));
      const options = {
        ...f.options,
        store: f.store,
        revisionId: "revision",
        regenerate,
        alternate: async () => ({
          provider: {
            id: "whisper-cpp-small.en",
            align: async () => record.cues,
          },
          modelSha256: "c".repeat(64),
        }),
      };
      const first = await reviewCaptionsWithAutomaticRecovery(
        [original],
        true,
        options,
      );
      expect(first[0]!.result.status).toBe(accept ? "ready" : "held");
      expect(first[0]!.input.source.asset.id).toBe(
        accept ? freshSource.asset.id : source.asset.id,
      );
      expect(commit).toHaveBeenCalledTimes(accept ? 1 : 0);
      // Previous attempt is durable even if the caller retries with the old row.
      await reviewCaptionsWithAutomaticRecovery([original], true, options);
      expect(regenerate).toHaveBeenCalledTimes(1);
      expect(commit).toHaveBeenCalledTimes(accept ? 1 : 0);
      expect(
        (
          await readdir(
            join(dir, "caption-automatic-recovery", sha("revision")),
          )
        ).filter((p) => p.endsWith(".attempt")),
      ).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])(
  "segmented recovery verifies fresh audio (accept=%s, primary ineligible=%s)",
  async (accept, ineligible) => {
    const dir = await mkdtemp(join(tmpdir(), "fp-segment-review-"));
    try {
      const f = await fixture(QWEN_ID, dir, []);
      const record = f.records[1]!;
      record.cues[1]!.text = "Generate the importance phrase.";
      const source = f.sources[1]!;
      if (ineligible) record.cues[1]!.text += " 999";
      expect(eligibleAutomaticCaptionRecovery(record, source)).toBe(
        !ineligible,
      );
      const original = {
        scene: board.scenes[1]!,
        sceneIndex: 2,
        source,
        record,
      };
      const evidence = join(dir, "caption-automatic-recovery", sha("revision"));
      await mkdir(evidence, { recursive: true });
      const old = join(
        evidence,
        sha("fresh-v1:" + original.scene.id + ":" + source.asset.sha256) +
          ".attempt",
      );
      await writeFile(old, "reserved\n");
      const freshSource = { ...source, asset: f.sources[0]!.asset };
      const exact = {
        ...record,
        audioAssetId: freshSource.asset.id,
        audioSha256: freshSource.asset.sha256,
        cues: record.cues.map((cue, i) => ({
          ...cue,
          text: f.approvedTexts[1]![i]!,
        })),
      };
      const commit = vi.fn(async () => {});
      const receipts = [
        {
          source: freshSource,
          primary: exact,
          alternate: {
            ...exact,
            provider: "whisper-cpp-small.en",
            cues: accept ? exact.cues : record.cues,
          },
          offsetMs: 0,
        },
      ];
      const segmented = vi.fn(async () => ({
        input: {
          ...original,
          source: freshSource,
          record: aggregateSegmentRecognition(
            receipts,
            freshSource,
            "primary",
            exact.provider,
          ),
        },
        independent: aggregateSegmentRecognition(
          receipts,
          freshSource,
          "alternate",
          receipts[0]!.alternate.provider,
        ),
        speech: { asset: freshSource.asset },
        provenance: {
          policy: "english-segments-v1",
          decisionPolicy: SEGMENT_RECOGNITION_POLICY,
          receipts,
        } as const,
        commit,
      }));
      const result = await reviewCaptionsWithAutomaticRecovery(
        [original],
        true,
        {
          ...f.options,
          store: f.store,
          revisionId: "revision",
          segmented,
          alternate: async () => ({
            provider: {
              id: "whisper-cpp-small.en",
              align: async () => record.cues,
            },
            modelSha256: "c".repeat(64),
          }),
        },
      );
      expect(segmented).toHaveBeenCalledTimes(1);
      expect(commit).toHaveBeenCalledTimes(accept ? 1 : 0);
      expect(result[0]!.result.status).toBe(accept ? "ready" : "held");
      expect(await readFile(old, "utf8")).toBe("reserved\n");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);

describe("approved authored successor checkpoints", () => {
  it("retains unchanged registered and reconciled media without relabeling cache keys", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fp-successor-"));
    try {
      const { retainSuccessorCheckpoints, parentSegmentSource } =
        await import("./successor-checkpoints.ts");
      const { QWEN_AUTHORED_PACING_PROFILE_ID } =
        await import("@framepilot/schemas");
      const f = await fixture(QWEN_ID, dir, []);
      const parentRows = new Map<
        string,
        NonNullable<Awaited<ReturnType<WorkflowService["mediaRecord"]>>>
      >();
      for (const [i, scene] of board.scenes.entries()) {
        const source = f.sources[i]!;
        const speech = [...f.cache.values()].find(
          (value) =>
            (value as { asset?: { id?: string } }).asset?.id ===
            source.asset.id,
        );
        if (scene.type !== "diagram") throw Error("fixture");
        const texts = scene.authoredMotion!.anchors.map((a) => a.phrase);
        const record = {
          ...f.records[i]!,
          cues: texts.map((text, index) => ({
            id: "cue-" + index,
            startMs: 6000 * index,
            endMs: 6000 * (index + 1),
            text,
          })),
        };
        parentRows.set(scene.id, { speech, captions: record });
      }
      const parent = {
        projectId: "project",
        revision: {
          id: "parent",
          projectId: "project",
          status: "approved",
          brief: { language: "en-us" },
          storyboard: board,
        },
        authoredPacingProfileId: QWEN_AUTHORED_PACING_PROFILE_ID,
        media: { status: "failed" },
        narrationSettings: { voiceId: QWEN_VOICE, speed: 1 },
      } as Awaited<ReturnType<WorkflowService["get"]>>;
      const get = vi.fn(async () => parent);
      const service = {
        ...f.service,
        get,
        mediaRecord: vi.fn(async (revision: string, id: string) =>
          revision === "parent" ? parentRows.get(id) : f.rows.get(id),
        ),
      };
      const scenes = board.scenes.map((scene, i) =>
        i === 1
          ? { ...scene, narration: scene.narration + " Changed." }
          : scene,
      );
      const options = { ...f.options, authoredReview: true };
      const inherited = await retainSuccessorCheckpoints(
        service,
        job,
        "parent",
        scenes,
        f.store,
        options,
      );
      const lookup = () =>
        parentSegmentSource(
          service,
          job,
          "parent",
          scenes[1]!.id,
          f.store,
          options,
        );
      expect((await lookup())?.source.transcript).toBe(
        board.scenes[1]!.narration,
      );
      get.mockResolvedValueOnce({ ...parent, projectId: "unrelated" });
      expect(await lookup()).toBeUndefined();
      expect(inherited.size).toBe(scenes.length - 1);
      expect(inherited.has(scenes[1]!.id)).toBe(false);
      expect(f.service.checkpoint).toHaveBeenCalledTimes(scenes.length - 1);
      expect(
        f.service.checkpoint.mock.calls.every(
          (args) => (args as unknown[]).length === 5,
        ),
      ).toBe(true);
      expect(f.service.cached).not.toHaveBeenCalled();
      const again = await retainSuccessorCheckpoints(
        service,
        job,
        "parent",
        scenes,
        f.store,
        options,
      );
      expect(again.size).toBe(inherited.size);
      expect(f.service.checkpoint).toHaveBeenCalledTimes(inherited.size);
      expect(
        (
          await retainSuccessorCheckpoints(
            service,
            job,
            "parent",
            scenes,
            f.store,
            { ...options, speed: 1.1 },
          )
        ).size,
      ).toBe(0);
      get.mockResolvedValueOnce({ ...parent, projectId: "another-project" });
      expect(
        (
          await retainSuccessorCheckpoints(
            service,
            job,
            "parent",
            scenes,
            f.store,
            options,
          )
        ).size,
      ).toBe(0);
      service.matchesRegisteredAsset.mockResolvedValue(false);
      expect(
        (
          await retainSuccessorCheckpoints(
            service,
            job,
            "parent",
            scenes,
            f.store,
            options,
          )
        ).size,
      ).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
