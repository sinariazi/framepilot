import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  CreateNativeVideoRequestSchema,
  ProjectRevisionSchema,
  ThemeSchema,
} from "@framepilot/schemas";
import { RevisionRepository, WorkflowService } from "@framepilot/storage";
import {
  LocalAssetStore,
  captionRecoveryEvidence,
  readCaptionRecovery,
  type CaptionRecord,
  type CaptionSource,
} from "@framepilot/media";
import { createLocalApi } from "./local-api.ts";
import board from "../../../content/systems-of-tomorrow/api-retry-crash-gap-qwen-short-v1/storyboard.json";
import theme from "../../../examples/theme.json";

it("allows only explicitly verified exact-script recovery on a failed unfrozen revision", async () => {
  const request = CreateNativeVideoRequestSchema.parse(board);
  const scene = request.authoredStoryboard!.scenes[1]!;
  const revision = ProjectRevisionSchema.parse({
    schemaVersion: 1,
    id: "revision",
    projectId: "project",
    revisionNumber: 1,
    status: "approved",
    brief: request.brief,
    storyboard: request.authoredStoryboard,
    createdAt: "2026-12-29T22:00:00Z",
    approvedAt: "2026-12-29T22:00:00Z",
  });
  const dir = await mkdtemp(join(tmpdir(), "caption-recovery-api-"));
  try {
    const store = await LocalAssetStore.create(dir);
    // Original synthetic non-silent PCM fixture, not a real spoken recording.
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
    bytes.writeInt16LE(1000, 44);
    const asset = await store.put(bytes, {
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 12000,
      provenance: {
        source: "generated",
        provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
      },
    });
    if (asset.kind !== "audio") throw new Error("expected audio");
    const narrationHash = createHash("sha256")
      .update(scene.narration)
      .digest("hex");
    const source: CaptionSource = {
      sceneId: scene.id,
      narrationHash,
      asset,
      language: revision.brief.language,
      transcript: scene.narration,
    };
    const record: CaptionRecord = {
      schemaVersion: 1,
      sceneId: scene.id,
      narrationHash,
      audioAssetId: asset.id,
      audioSha256: asset.sha256,
      audioDurationMs: asset.durationMs,
      language: source.language,
      provider: "whisper-cpp-base.en",
      cues: [
        {
          id: "cue-1",
          startMs: 0,
          endMs: 4000,
          text: "The fix starts before you send a request.",
        },
        {
          id: "cue-2",
          startMs: 4000,
          endMs: 8000,
          text: "Generate and add the Importancy key.",
        },
        {
          id: "cue-3",
          startMs: 8000,
          endMs: 12000,
          text: "When you retry, send the same key with the same payment details.",
        },
      ],
    };
    vi.spyOn(RevisionRepository.prototype, "get").mockResolvedValue(revision);
    const state = {
      revision,
      revisionId: revision.id,
      projectId: revision.projectId,
      editVersion: 1,
      provenance: {},
      theme: ThemeSchema.parse(theme),
      sourceRevisionId: null,
      generation: null,
      media: {
        id: "failed-job",
        status: "failed" as const,
        attempt: 1,
        maxAttempts: 1,
        progress: 90,
        errorCode: "PERMANENT_FAILURE",
        cancelRequestedAt: undefined,
        finishedAt: undefined,
      },
      generationSelection: undefined,
      pacingProfileId: undefined,
      narrationSettings: undefined,
      render: null,
      generationResult: undefined,
      manifestId: null,
      exportId: null,
      preparedScenes: request.authoredStoryboard!.scenes.length,
      preparedSpeechScenes: request.authoredStoryboard!.scenes.length,
    } satisfies Awaited<ReturnType<WorkflowService["get"]>>;
    const get = vi
      .spyOn(WorkflowService.prototype, "get")
      .mockResolvedValue(state);
    vi.spyOn(WorkflowService.prototype, "mediaRecord").mockImplementation(
      async (_rev, id) =>
        id === scene.id
          ? {
              speech: {
                schemaVersion: 1,
                sceneId: scene.id,
                language: source.language,
                narrationHash,
                asset,
              },
              captions: record,
            }
          : undefined,
    );
    vi.spyOn(
      WorkflowService.prototype,
      "matchesRegisteredAsset",
    ).mockResolvedValue(true);
    const db = {
      query: vi.fn().mockResolvedValue({ rowCount: 0 }),
    } as unknown as ConstructorParameters<typeof WorkflowService>[0];
    const api = createLocalApi(
      () => db,
      () => dir,
    );
    const route = ["revisions", revision.id, "caption-recovery"];
    const { rawCues, ...evidence } = captionRecoveryEvidence(record, source);
    expect(rawCues).toEqual(record.cues);
    const body = {
      ...evidence,
      sceneId: scene.id,
      confirmed: true,
      texts: [
        "The fix starts before you send the request.",
        "Generate an idempotency key.",
        "When you retry, send the same key with the same payment details.",
      ],
    };
    const post = (body: unknown) =>
      api(
        new Request("http://127.0.0.1:3000/api/v1/" + route.join("/"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
        route,
      );
    expect((await post({ ...body, confirmed: false })).status).toBe(400);
    expect((await post({ ...body, rawSha256: "b".repeat(64) })).status).toBe(
      409,
    );
    expect(
      (await post({ ...body, texts: ["An unrelated script."] })).status,
    ).toBe(400);
    get.mockResolvedValueOnce({ ...state, manifestId: "frozen" });
    expect((await post(body)).status).toBe(409);
    expect(
      await readCaptionRecovery(dir, revision.id, record, source),
    ).toBeUndefined();
    expect((await post(body)).status).toBe(201);
    expect(
      await readCaptionRecovery(dir, revision.id, record, source),
    ).toMatchObject({ texts: body.texts, rawRecord: record });
    const detailRoute = ["revisions", revision.id];
    const detail = await api(
      new Request("http://127.0.0.1:3000/api/v1/" + detailRoute.join("/")),
      detailRoute,
    );
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      captionRecoveredScenes: [scene.id],
    });
  } finally {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  }
});

it("offers an explicit successor only for a verified authored caption hold", async () => {
  const { suggestNarrationReformulation, QWEN_AUTHORED_PACING_PROFILE_ID } =
    await import("@framepilot/schemas");
  const documentary = (
    await import("../../../content/systems-of-tomorrow/system-design-15-concepts-v1/storyboard.json")
  ).default;
  const request = CreateNativeVideoRequestSchema.parse(documentary);
  const scene = request.authoredStoryboard!.scenes[9]!;
  const proposal = suggestNarrationReformulation(scene)!;
  const revision = ProjectRevisionSchema.parse({
    schemaVersion: 1,
    id: "original",
    projectId: "project",
    revisionNumber: 1,
    status: "approved",
    brief: request.brief,
    storyboard: request.authoredStoryboard,
    createdAt: "2026-12-30T17:00:00Z",
    approvedAt: "2026-12-30T17:00:00Z",
  });
  const dir = await mkdtemp(join(tmpdir(), "fp-fork-reformulation-"));
  try {
    const store = await LocalAssetStore.create(dir);
    const bytes = Buffer.alloc(44 + 48000 * 12);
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
    bytes.writeInt16LE(1000, 44);
    const asset = await store.put(bytes, {
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 12000,
      provenance: {
        source: "generated",
        provider: "qwen3-tts-1.7b-base-4bit-mlx-v1",
      },
    });
    if (asset.kind !== "audio") throw Error("fixture");
    const narrationHash = createHash("sha256")
      .update(scene.narration)
      .digest("hex");
    const speech = {
      schemaVersion: 1,
      sceneId: scene.id,
      language: revision.brief.language,
      narrationHash,
      asset,
    };
    const captions: CaptionRecord = {
      schemaVersion: 1,
      sceneId: scene.id,
      narrationHash,
      language: revision.brief.language,
      audioAssetId: asset.id,
      audioSha256: asset.sha256,
      audioDurationMs: 12000,
      provider: "whisper-cpp-base.en",
      cues: [
        {
          id: "cue-1",
          startMs: 0,
          endMs: 12000,
          text: "Track all this QH and verify payment outcomes.",
        },
      ],
    };
    vi.spyOn(RevisionRepository.prototype, "get").mockResolvedValue(revision);
    const state = {
      revision,
      revisionId: revision.id,
      projectId: revision.projectId,
      editVersion: 1,
      provenance: {},
      theme: ThemeSchema.parse(theme),
      sourceRevisionId: null,
      generation: null,
      authoredStoryboard: true as const,
      authoredPacingProfileId: QWEN_AUTHORED_PACING_PROFILE_ID,
      media: {
        id: "failed-job",
        status: "failed" as const,
        attempt: 1,
        maxAttempts: 1,
        progress: 90,
        errorCode: "PERMANENT_FAILURE",
        cancelRequestedAt: undefined,
        finishedAt: undefined,
      },
      generationSelection: undefined,
      pacingProfileId: undefined,
      narrationSettings: { voiceId: "sina_clone_v1", speed: 1 },
      render: null,
      generationResult: undefined,
      manifestId: null,
      exportId: null,
      preparedScenes: 12,
      preparedSpeechScenes: 12,
    } satisfies Awaited<ReturnType<WorkflowService["get"]>>;
    const get = vi
      .spyOn(WorkflowService.prototype, "get")
      .mockResolvedValue(state);
    vi.spyOn(WorkflowService.prototype, "mediaRecord").mockResolvedValue({
      speech,
      captions,
    });
    const registered = vi
      .spyOn(WorkflowService.prototype, "matchesRegisteredAsset")
      .mockResolvedValue(true);
    const fork = vi
      .spyOn(WorkflowService.prototype, "fork")
      .mockResolvedValue({
        projectId: "project",
        revisionId: "successor",
        sourceRevisionId: "original",
        editVersion: 1,
      });
    const db = {
      query: vi.fn().mockResolvedValue({ rowCount: 0 }),
    } as unknown as ConstructorParameters<typeof WorkflowService>[0];
    const api = createLocalApi(
      () => db,
      () => dir,
    );
    const route = ["revisions", "original", "fork"];
    const body = { sceneId: scene.id, ...proposal };
    const post = (reformulation: unknown) =>
      api(
        new Request("http://127.0.0.1:3000/api/v1/" + route.join("/"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reformulation }),
        }),
        route,
      );
    expect(
      (await post({ ...body, proposed: "Unreviewed replacement." })).status,
    ).toBe(409);
    get.mockResolvedValueOnce({ ...state, manifestId: "frozen" });
    expect((await post(body)).status).toBe(409);
    registered.mockResolvedValueOnce(false);
    expect((await post(body)).status).toBe(409);
    expect(fork).not.toHaveBeenCalled();
    const response = await post(body);
    expect(response.status).toBe(201);
    expect(fork).toHaveBeenCalledExactlyOnceWith("original", undefined, body);
  } finally {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  }
});
