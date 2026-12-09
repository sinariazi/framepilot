import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KOKORO_ID, LocalAssetStore, WHISPER_ID } from "@framepilot/media";
import type { AiProvider, GenerationRequest } from "@framepilot/ai";
import {
  compileChannelSceneArtifactV1,
  resolveChannelVideoV1,
  type ProjectRevision,
} from "@framepilot/schemas";
import {
  artifactHash,
  projectChannelStoryboardRevision,
  validateChannelNarrationBinding,
} from "@framepilot/storage";
import { channelSceneFixture } from "../../../packages/storage/src/channel-scene-artifacts.fixture.ts";
import { createChannelNarrationProducer } from "./channel-narration-producer.ts";
import { createChannelNarrationWorkflow } from "./channel-narration-workflow.ts";
import { createChannelDirectorWorkflow } from "./channel-director-workflow.ts";
import { openNarrationJournal } from "./channel-narration-journal.ts";

let directory: string;
let store: LocalAssetStore;
beforeEach(async () => {
  directory = await realpath(
    await mkdtemp(join(tmpdir(), "fp-channel-producer-")),
  );
  store = await LocalAssetStore.create(directory);
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function pcm() {
  const bytes = Buffer.alloc(96044);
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
  bytes.writeUInt32LE(96000, 40);
  bytes.writeInt16LE(1000, 44);
  return bytes;
}

function setup() {
  const { artifact } = channelSceneFixture();
  const profile = artifact.profileSnapshot;
  const { brief } = resolveChannelVideoV1(profile, {
    profile: artifact.reference,
    topic: "Packet loss",
    kind: "short",
    format: artifact.format,
  });
  const revision: ProjectRevision = {
    schemaVersion: 1,
    id: artifact.source.revisionId,
    projectId: artifact.projectId,
    revisionNumber: 1,
    status: "draft",
    createdAt: "2026-12-08T10:00:00Z",
    brief,
    storyboard: {
      schemaVersion: 1,
      title: "Packet loss",
      themeId: profile.theme.id,
      format: artifact.format,
      scenes: [
        {
          id: artifact.source.sceneId,
          type: "typography",
          estimatedDurationSec: 2,
          narration: "A packet is lost. Wait, then retry.",
          props: { headline: "Packet loss", animation: "fade-up" },
        },
      ],
    },
  };
  const cues = structuredClone(artifact.source.captions);
  // Mock adapters only. Neither provider is executed by these tests.
  const synthesize = vi.fn(async () => ({
    bytes: pcm(),
    description: {
      kind: "audio" as const,
      mimeType: "audio/wav" as const,
      durationMs: 2000,
      provenance: { source: "generated" as const, provider: KOKORO_ID },
    },
  }));
  const align = vi.fn(async () => structuredClone(cues));
  const fingerprints = vi.fn(async () => ({
    speech: "a".repeat(64),
    caption: "b".repeat(64),
  }));
  const producer = createChannelNarrationProducer({
    store,
    speech: { id: KOKORO_ID, synthesize },
    captions: { id: WHISPER_ID, align },
    fingerprints,
  });
  const signal = new AbortController().signal;
  const issue = () =>
    producer.issue(
      revision,
      profile,
      artifact.profileSha256,
      artifact.source.sceneId,
      signal,
    );
  return {
    artifact,
    profile,
    revision,
    producer,
    synthesize,
    align,
    fingerprints,
    issue,
    signal,
  };
}

async function prepared() {
  const fixture = setup();
  const issued = await fixture.issue();
  const { artifact } = fixture;
  artifact.origin = "director-output";
  artifact.source = structuredClone(issued.receipt.source);
  artifact.audioAsset = structuredClone(issued.receipt.audioAsset);
  artifact.captionSha256 = artifactHash(artifact.source.captions);
  const verify = (handle = issued.handle) =>
    fixture.producer.verify(
      handle,
      artifact,
      fixture.revision,
      fixture.profile,
      fixture.signal,
    );
  return { ...fixture, issued, verify };
}

describe("process-local channel narration producer", () => {
  it("uses locked narration and validates the exact issued scene", async () => {
    const f = await prepared();
    expect(f.synthesize).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "A packet is lost. Wait, then retry.",
        voiceId: "af_sarah",
        speed: 1,
        language: "en",
      }),
    );
    expect(f.align).toHaveBeenCalledTimes(1);
    expect(f.fingerprints).toHaveBeenCalledTimes(2);
    const verified = await f.verify();
    expect(verified.audio.bytes).toEqual(pcm());
    expect(verified.receiptSha256).toBe(artifactHash(verified.receipt));
  });

  it("rejects forged handles and ignores mutation of exported receipts", async () => {
    const f = await prepared();
    await expect(f.verify({})).rejects.toThrow(/Unknown channel narration/);
    const other = setup();
    const issued = await other.issue();
    await expect(f.verify(issued.handle)).rejects.toThrow(/Unknown channel/);
    f.issued.receipt.source.captions[0]!.text = "Changed.";
    expect((await f.verify()).receipt.source.captions[0]!.text).toBe(
      "A packet is lost.",
    );
  });

  it("rejects changed storyboard, profile and caption identity", async () => {
    const f = await prepared();
    const scene = f.revision.storyboard!.scenes[0]!;
    scene.narration += " Changed.";
    await expect(f.verify()).rejects.toThrow(/producer-issued narration/);
    scene.narration = "A packet is lost. Wait, then retry.";
    f.profile.theme.accent = "#FFFFFF";
    await expect(f.verify()).rejects.toThrow(/Exact channel storyboard/);
    f.profile.theme.accent = "#6ED4DF";
    f.artifact.source.captions[0]!.text = "Changed.";
    f.artifact.captionSha256 = artifactHash(f.artifact.source.captions);
    await expect(f.verify()).rejects.toThrow(/producer-issued narration/);
  });

  it("rejects replay or fixture origin and modified audio", async () => {
    const f = await prepared();
    f.artifact.origin = "qualification-fixture";
    await expect(f.verify()).rejects.toThrow(/producer-issued narration/);
    f.artifact.origin = "director-output";
    const { path } = await store.resolve(f.artifact.audioAsset.id);
    const changed = pcm();
    changed[44] = 1;
    await writeFile(path, changed);
    await expect(f.verify()).rejects.toMatchObject({ code: "CORRUPT" });
  });

  it("recovers authenticated receipts in a new producer without synthesis", async () => {
    const f = await prepared();
    const dir = join(directory, "receipts");
    await mkdir(dir, { mode: 0o700 });
    const key = Buffer.alloc(32, 7);
    const sha = await f.producer.persist(f.issued.handle, dir, key);
    const other = setup();
    const recovered = await other.producer.recover(
      dir,
      key,
      sha,
      f.revision,
      f.profile,
    );
    expect(recovered.receipt).toEqual(f.issued.receipt);
    expect(other.synthesize).not.toHaveBeenCalled();
    expect(other.align).not.toHaveBeenCalled();
    expect(recovered.audio.bytes).toEqual(pcm());
    expect(
      (
        await other.producer.verify(
          recovered.handle,
          f.artifact,
          f.revision,
          f.profile,
        )
      ).receiptSha256,
    ).toBe(sha);
    await expect(
      f.producer.persist(f.issued.handle, dir, key),
    ).rejects.toMatchObject({ code: "EEXIST" });
  });

  it("rejects tampered, forged and cross-revision durable receipts", async () => {
    const f = await prepared();
    const dir = join(directory, "receipts");
    await mkdir(dir, { mode: 0o700 });
    const key = Buffer.alloc(32, 7);
    const sha = await f.producer.persist(f.issued.handle, dir, key);
    const recover = (secret = key) =>
      f.producer.recover(dir, secret, sha, f.revision, f.profile);
    await expect(recover(Buffer.alloc(32, 8))).rejects.toThrow(
      /authentication failed/,
    );
    f.revision.revisionNumber++;
    await expect(recover()).rejects.toThrow(/exact channel revision/);
    f.revision.revisionNumber--;
    const path = join(dir, sha + ".json");
    const envelope = JSON.parse(await readFile(path, "utf8")) as {
      payload: string;
    };
    envelope.payload = envelope.payload.replace("af_sarah", "af_heart");
    await writeFile(path, JSON.stringify(envelope));
    await expect(recover()).rejects.toThrow(/authentication failed/);
    await expect(f.producer.persist({}, dir, key)).rejects.toThrow(
      /Unknown channel narration/,
    );
  });

  it("rejects provider fingerprint drift and missing storyboard before issue", async () => {
    const f = setup();
    f.fingerprints.mockResolvedValueOnce({
      speech: "c".repeat(64),
      caption: "b".repeat(64),
    });
    await expect(f.issue()).rejects.toThrow(/producer changed/);
    delete f.revision.storyboard;
    await expect(f.issue()).rejects.toThrow(/Exact channel storyboard/);
    expect(f.synthesize).toHaveBeenCalledTimes(1);
  });
});

describe("durable workflow narration binding", () => {
  it("recovers the exact receipt after database timestamp serialization", async () => {
    const f = await prepared();
    const dir = join(directory, "receipts");
    await mkdir(dir, { mode: 0o700 });
    const key = Buffer.alloc(32, 7);
    const sha = await f.producer.persist(f.issued.handle, dir, key);
    const { storyboard, ...draft } = f.revision;
    const dbDraft = {
      ...draft,
      createdAt: new Date(draft.createdAt).toISOString(),
    };
    expect(dbDraft.createdAt).toBe("2026-12-08T10:00:00.000Z");
    const projected = projectChannelStoryboardRevision(dbDraft, storyboard);
    expect(projected.createdAt).toBe(f.revision.createdAt);
    const other = setup();
    const recovered = await other.producer.recover(
      dir,
      key,
      sha,
      projected,
      f.profile,
    );
    expect(recovered.receipt).toEqual(f.issued.receipt);
    expect(other.synthesize).not.toHaveBeenCalled();
    expect(other.align).not.toHaveBeenCalled();

    const changed = projectChannelStoryboardRevision(
      { ...dbDraft, createdAt: "2026-12-08T10:00:00.001Z" },
      storyboard,
    );
    expect(changed.createdAt).toBe("2026-12-08T10:00:00.001Z");
    await expect(
      other.producer.recover(dir, key, sha, changed, f.profile),
    ).rejects.toThrow(/exact channel revision/);
  });

  it("binds only the exact receipt, revision, profile, scene and audio", async () => {
    const f = await prepared();
    const receipt = f.issued.receipt;
    const sha = artifactHash(receipt);
    const selected = {
      revision: f.revision,
      profile: f.profile,
      profileSha256: receipt.profileSha256,
      revisionSha256: receipt.revisionSha256,
      editVersion: 1,
    };
    expect(
      validateChannelNarrationBinding(
        receipt,
        sha,
        selected,
        receipt.source.sceneId,
      ),
    ).toEqual(receipt);
    for (const changed of [
      { ...receipt, projectId: "other" },
      { ...receipt, narrationSha256: "c".repeat(64) },
      { ...receipt, settings: { ...receipt.settings, speed: 1.1 } },
      {
        ...receipt,
        audioAsset: {
          ...receipt.audioAsset,
          provenance: { source: "imported" },
        },
      },
    ])
      expect(() =>
        validateChannelNarrationBinding(
          changed,
          artifactHash(changed),
          selected,
          receipt.source.sceneId,
        ),
      ).toThrow(/storyboard/);
    expect(() =>
      validateChannelNarrationBinding(receipt, sha, selected, "other"),
    ).toThrow(/storyboard/);
  });

  it("reauthenticates a persisted scene and rejects fixture origin or digest drift", async () => {
    const f = await prepared();
    const dir = join(directory, "receipts");
    await mkdir(dir, { mode: 0o700 });
    const key = Buffer.alloc(32, 7);
    const sha = await f.producer.persist(f.issued.handle, dir, key);
    const receipt = f.issued.receipt;
    const snapshot = {
      revision: f.revision,
      profile: f.profile,
      profileSha256: receipt.profileSha256,
      revisionSha256: receipt.revisionSha256,
      editVersion: 1,
    };
    const scope = {
      projectId: receipt.projectId,
      revisionId: receipt.source.revisionId,
      sceneId: receipt.source.sceneId,
    };
    const workflow = createChannelNarrationWorkflow(
      {
        bind: async () => ({ snapshot, receipt, sha256: sha }),
        get: async (_scope, expected, authenticate) => {
          expect(await authenticate(snapshot, expected)).toEqual(receipt);
          return { snapshot, receipt, sha256: sha };
        },
      },
      f.producer,
      dir,
      key,
    );
    const scenes = {
      get: async () => ({
        artifact: f.artifact,
        sha256: artifactHash(f.artifact),
        createdAt: "2026-12-08T10:00:00Z",
      }),
    };
    const verify = (sceneSha256 = artifactHash(f.artifact)) =>
      workflow.verifyScene(scenes, scope, {
        id: f.artifact.id,
        sceneSha256,
        receiptSha256: sha,
      });
    // The test director output is synthetic; this asserts narration only.
    expect((await verify()).receiptSha256).toBe(sha);
    await expect(verify("0".repeat(64))).rejects.toThrow(
      /frozen channel scene/,
    );
    f.artifact.origin = "qualification-fixture";
    await expect(verify()).rejects.toThrow(/producer-issued narration/);
  });
});

async function directorSetup() {
  const f = await prepared();
  const dir = join(directory, "director-receipts");
  const narrationDir = join(directory, "narration-receipts");
  await mkdir(dir, { mode: 0o700 });
  await mkdir(narrationDir, { mode: 0o700 });
  const key = Buffer.alloc(32, 7);
  const sha = await f.producer.persist(f.issued.handle, narrationDir, key);
  const receipt = f.issued.receipt;
  const snapshot = {
    revision: f.revision,
    profile: f.profile,
    profileSha256: receipt.profileSha256,
    revisionSha256: receipt.revisionSha256,
    editVersion: 1,
  };
  const scope = {
    projectId: receipt.projectId,
    revisionId: receipt.source.revisionId,
    sceneId: receipt.source.sceneId,
  };
  const narration = createChannelNarrationWorkflow(
    {
      bind: async () => ({ snapshot, receipt, sha256: sha }),
      get: async (_scope, expected, authenticate) => {
        expect(await authenticate(snapshot, expected)).toEqual(receipt);
        return { snapshot, receipt, sha256: sha };
      },
    },
    f.producer,
    narrationDir,
    key,
  );
  const modelDigest = "d".repeat(64);
  const listModels = vi.fn(async () => [
    { name: "qwen3:4b", digest: modelDigest },
  ]);
  let calls = 0;
  const provider: AiProvider = {
    listModels,
    async unload() {
      return;
    },
    async generate<T>(request: GenerationRequest<T>) {
      calls++;
      expect(request.model).toBe("qwen3:4b");
      expect(request.maxAttempts).toBe(1);
      return {
        data: request.validator.parse({
          choices: ["browser:lose:server"],
        }),
        model: "qwen3:4b",
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  const freeze = vi.fn(async (input: unknown) => {
    const { artifact } = compileChannelSceneArtifactV1({
      ...(input as object),
      profileSnapshot: f.profile,
      audioAsset: receipt.audioAsset,
      format: receipt.format,
      captionSha256: artifactHash(receipt.source.captions),
    });
    return {
      artifact,
      sha256: artifactHash(artifact),
      createdAt: "2026-12-08T10:00:00Z",
    };
  });
  const scenes = {
    freeze,
    get: async () => {
      const result = freeze.mock.results.at(-1);
      return result?.type === "return" ? await result.value : undefined;
    },
  };
  const workflow = createChannelDirectorWorkflow(
    narration,
    scenes,
    provider,
    dir,
    key,
  );
  const request = { id: f.artifact.id, narrationReceiptSha256: sha };
  const issue = () =>
    workflow.issue(
      scope,
      request,
      { provider: "ollama" },
      modelDigest,
      f.signal,
    );
  return {
    ...f,
    dir,
    key,
    scope,
    request,
    narration,
    provider,
    listModels,
    modelDigest,
    scenes,
    freeze,
    workflow,
    issue,
    calls: () => calls,
  };
}

describe("authenticated local channel director workflow", () => {
  it("seals actual adapter results before scene publication and verifies after reopen", async () => {
    const f = await directorSetup();
    const ref = await f.issue();
    expect(f.calls()).toBe(2);
    expect(f.freeze).not.toHaveBeenCalled();
    const saved = await f.workflow.publish(f.scope, ref);
    expect(saved.artifact.origin).toBe("director-output");
    expect(saved.evidence.modelDigest).toBe(f.modelDigest);
    expect(saved.receiptSha256).toBe(ref.narrationReceiptSha256);
    expect(saved.audio.bytes).toEqual(pcm());
    const reopened = createChannelDirectorWorkflow(
      f.narration,
      f.scenes,
      f.provider,
      f.dir,
      f.key,
    );
    expect((await reopened.verify(f.scope, ref)).directorSha256).toBe(
      ref.directorSha256,
    );
    expect(f.calls()).toBe(2);
    expect(f.listModels).toHaveBeenCalledTimes(2);
    expect(f.freeze).toHaveBeenCalledTimes(1);
  });

  it("rejects paid selection and incorrect model digest before generation", async () => {
    const f = await directorSetup();
    await expect(
      f.workflow.issue(
        f.scope,
        f.request,
        {
          provider: "vercel-ai-gateway",
          model: "alibaba/qwen4-35b-a3b",
          upstream: "alibaba",
          authorized: true,
          budgetNanoUsd: 50000000,
          rates: {
            inputNanoUsd: 60,
            outputNanoUsd: 480,
            verifiedDate: "2026-12-06",
          },
        },
        f.modelDigest,
        f.signal,
      ),
    ).rejects.toThrow(/explicit local/);
    await expect(
      f.workflow.issue(
        f.scope,
        f.request,
        { provider: "ollama" },
        "0".repeat(64),
        f.signal,
      ),
    ).rejects.toThrow(/model digest mismatch/);
    expect(f.calls()).toBe(0);
    expect(f.freeze).not.toHaveBeenCalled();
  });

  it("rejects model drift before publishing a director receipt", async () => {
    const f = await directorSetup();
    f.listModels.mockResolvedValueOnce([
      { name: "qwen3:4b", digest: f.modelDigest },
    ]);
    f.listModels.mockResolvedValueOnce([
      { name: "qwen3:4b", digest: "e".repeat(64) },
    ]);
    await expect(f.issue()).rejects.toThrow(/model changed/);
    expect(f.calls()).toBe(2);
    expect(f.freeze).not.toHaveBeenCalled();
  });

  it("rejects wrong scope, digest, signing domain and tampered journal", async () => {
    const f = await directorSetup();
    const ref = await f.issue();
    await expect(
      f.workflow.publish({ ...f.scope, sceneId: "other-scene" }, ref),
    ).rejects.toThrow(/exact authenticated narration/i);
    await expect(
      f.workflow.publish(f.scope, { ...ref, sceneSha256: "0".repeat(64) }),
    ).rejects.toThrow(/exact channel scene/);
    const narrationJournal = await openNarrationJournal(f.dir, f.key);
    await expect(narrationJournal.read(ref.directorSha256)).rejects.toThrow(
      /authentication failed/,
    );
    const path = join(f.dir, ref.directorSha256 + ".json");
    const envelope = JSON.parse(await readFile(path, "utf8")) as {
      mac: string;
    };
    envelope.mac = "0".repeat(64);
    await writeFile(path, JSON.stringify(envelope));
    await expect(f.workflow.publish(f.scope, ref)).rejects.toThrow(
      /authentication failed/,
    );
    expect(f.freeze).not.toHaveBeenCalled();
    expect(f.calls()).toBe(2);
  });
});
