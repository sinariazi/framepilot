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
  ChannelVideoManifestV1Schema,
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
import { createChannelVideoAssembly } from "./channel-video-assembly.ts";
import {
  prepareChannelEditorialVideo,
  renderChannelEditorialVideo,
} from "./channel-editorial-video.ts";
import {
  runChannelQualityDirector,
  runChannelSemanticDirector,
  runChannelEditorialDirector,
  recoverChannelEditorialScene,
} from "./channel-quality-director.ts";
import {
  openChannelQualityJournal,
  openChannelSemanticJournal,
  openNarrationJournal,
} from "./channel-narration-journal.ts";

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
    { name: "gemma4:12b", digest: modelDigest },
  ]);
  let calls = 0;
  const provider: AiProvider = {
    listModels,
    async unload() {
      return;
    },
    async generate<T>(request: GenerationRequest<T>) {
      calls++;
      expect(request.model).toBe("gemma4:12b");
      expect(request.maxAttempts).toBe(1);
      return {
        data: request.validator.parse({
          choices: ["browser:lose:server"],
        }),
        model: "gemma4:12b",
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
      { name: "gemma4:12b", digest: f.modelDigest },
    ]);
    f.listModels.mockResolvedValueOnce([
      { name: "gemma4:12b", digest: "e".repeat(64) },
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

async function assemblySetup() {
  const f = await directorSetup();
  const reference = await f.issue();
  await f.workflow.publish(f.scope, reference);
  const scope = {
    projectId: f.scope.projectId,
    revisionId: f.scope.revisionId,
  };
  const references = [{ ...reference, sceneId: f.scope.sceneId }];
  const receipt = f.issued.receipt;
  const snapshot = {
    revision: f.revision,
    profile: f.profile,
    profileSha256: receipt.profileSha256,
    revisionSha256: receipt.revisionSha256,
    editVersion: 1,
  };
  const getStoryboard = vi.fn(async () => structuredClone(snapshot));
  const verify = vi.fn(f.workflow.verify);
  const dir = join(directory, "approval-receipts");
  await mkdir(dir, { mode: 0o700 });
  const key = Buffer.alloc(32, 9);
  const assembly = createChannelVideoAssembly(
    { getStoryboard },
    { verify },
    dir,
    key,
  );
  return {
    ...f,
    scope,
    references,
    snapshot,
    getStoryboard,
    verify,
    approvalDir: dir,
    approvalKey: key,
    assembly,
  };
}

describe("complete channel video assembly and private approval", () => {
  it("binds a deterministic measured timeline and recovers explicit approval", async () => {
    const f = await assemblySetup();
    const prepared = await f.assembly.prepare(
      f.scope,
      f.references,
      "burned-in",
    );
    expect(prepared.manifest.durationInFrames).toBe(60);
    expect(prepared.manifest.totalAudioSamples).toBe(48000);
    expect(prepared.manifest.scenes[0]).toMatchObject({
      startFrame: 0,
      durationInFrames: 60,
      audioStartSample: 0,
      audioSamples: 48000,
      silenceSamples: 0,
    });
    expect(
      await f.assembly.prepare(f.scope, f.references, "burned-in"),
    ).toEqual(prepared);
    const approved = await f.assembly.approve(
      f.scope,
      f.references,
      "burned-in",
      prepared.sha256,
      "qualification-operator",
    );
    const reopened = createChannelVideoAssembly(
      { getStoryboard: f.getStoryboard },
      { verify: f.verify },
      f.approvalDir,
      f.approvalKey,
    );
    expect(
      await reopened.verifyApproved(
        f.scope,
        approved.approvalSha256,
        prepared.sha256,
      ),
    ).toEqual(approved);
    expect(f.calls()).toBe(2);
    expect(f.freeze).toHaveBeenCalledTimes(1);
    expect(f.synthesize).toHaveBeenCalledTimes(1);
    expect(f.align).toHaveBeenCalledTimes(1);
  });

  it("rejects incomplete or reordered references before director verification", async () => {
    const f = await assemblySetup();
    const first = f.references[0]!;
    for (const refs of [
      [],
      [{ ...first, sceneId: "other-scene" }],
      [first, first],
    ])
      await expect(
        f.assembly.prepare(f.scope, refs, "sidecar"),
      ).rejects.toThrow(/complete ordered/i);
    expect(f.verify).not.toHaveBeenCalled();
    const snapshot = structuredClone(f.snapshot);
    const board = snapshot.revision.storyboard!;
    board.scenes.push({ ...board.scenes[0]!, id: "second" });
    snapshot.revisionSha256 = artifactHash(snapshot.revision);
    f.getStoryboard.mockResolvedValue(snapshot);
    await expect(
      f.assembly.prepare(
        f.scope,
        [{ ...first, sceneId: "second", id: "second-artifact" }, first],
        "sidecar",
      ),
    ).rejects.toThrow(/complete ordered/i);
    expect(f.verify).not.toHaveBeenCalled();
  });

  it("rejects changed review digest, caption mode, key and current storyboard", async () => {
    const f = await assemblySetup();
    const prepared = await f.assembly.prepare(f.scope, f.references, "sidecar");
    await expect(
      f.assembly.approve(
        f.scope,
        f.references,
        "burned-in",
        prepared.sha256,
        "qualification-operator",
      ),
    ).rejects.toThrow(/reviewed channel video fingerprint/i);
    const approved = await f.assembly.approve(
      f.scope,
      f.references,
      "sidecar",
      prepared.sha256,
      "qualification-operator",
    );
    await expect(
      f.assembly.verifyApproved(
        f.scope,
        approved.approvalSha256,
        "0".repeat(64),
      ),
    ).rejects.toThrow(/exact approved channel video/i);
    const wrongKey = createChannelVideoAssembly(
      { getStoryboard: f.getStoryboard },
      { verify: f.verify },
      f.approvalDir,
      Buffer.alloc(32),
    );
    await expect(
      wrongKey.verifyApproved(
        f.scope,
        approved.approvalSha256,
        prepared.sha256,
      ),
    ).rejects.toThrow(/authentication failed/);
    const altered = structuredClone(f.snapshot);
    altered.editVersion++;
    f.getStoryboard.mockResolvedValueOnce(f.snapshot);
    f.getStoryboard.mockResolvedValueOnce(altered);
    await expect(
      f.assembly.prepare(f.scope, f.references, "sidecar"),
    ).rejects.toThrow(/storyboard changed/);
    expect(f.calls()).toBe(2);
  });

  it("validates multi-scene frame continuity and exact sample padding", async () => {
    const f = await assemblySetup();
    const { manifest } = await f.assembly.prepare(
      f.scope,
      f.references,
      "sidecar",
    );
    const first = manifest.scenes[0]!;
    const second = {
      ...first,
      id: "second-artifact",
      sceneId: "second-scene",
      startFrame: 60,
      durationInFrames: 61,
      audioStartSample: 48000,
      audioSamples: 48001,
      silenceSamples: 799,
    };
    const multi = {
      ...manifest,
      durationInFrames: 121,
      totalAudioSamples: 96800,
      scenes: [first, second],
    };
    expect(ChannelVideoManifestV1Schema.parse(multi)).toEqual(multi);
    for (const change of [
      { startFrame: 59 },
      { audioStartSample: 47999 },
      { silenceSamples: 800 },
      { id: first.id },
      { sceneId: first.sceneId },
    ])
      expect(
        ChannelVideoManifestV1Schema.safeParse({
          ...multi,
          scenes: [first, { ...second, ...change }],
        }).success,
      ).toBe(false);
  });
});

it("assembles two independently authenticated scenes in storyboard order", async () => {
  const f = setup();
  const storyboard = f.revision.storyboard!;
  const firstScene = storyboard.scenes[0]!;
  storyboard.scenes.push({ ...firstScene, id: "second-scene" });
  const dir = join(directory, "multi-director");
  const narrationDir = join(directory, "multi-narration");
  const approvalDir = join(directory, "multi-approval");
  for (const path of [dir, narrationDir, approvalDir])
    await mkdir(path, { mode: 0o700 });
  const key = Buffer.alloc(32, 7);
  const receipts = new Map<string, Awaited<ReturnType<typeof f.issue>>>();
  for (const scene of storyboard.scenes) {
    const issued = await f.producer.issue(
      f.revision,
      f.profile,
      f.artifact.profileSha256,
      scene.id,
      f.signal,
    );
    const sha256 = await f.producer.persist(issued.handle, narrationDir, key);
    receipts.set(sha256, issued);
  }
  const snapshot = {
    revision: f.revision,
    profile: f.profile,
    profileSha256: f.artifact.profileSha256,
    revisionSha256: artifactHash(JSON.parse(JSON.stringify(f.revision))),
    editVersion: 1,
  };
  const getStoryboard = async () => structuredClone(snapshot);
  const narration = createChannelNarrationWorkflow(
    {
      async bind() {
        throw new Error("Binding is not part of this mock test.");
      },
      async get(scope, sha256, authenticate) {
        const issued = receipts.get(sha256);
        if (!issued || issued.receipt.source.sceneId !== scope.sceneId)
          return undefined;
        expect(await authenticate(snapshot, sha256)).toEqual(issued.receipt);
        return { snapshot, receipt: issued.receipt, sha256 };
      },
    },
    f.producer,
    narrationDir,
    key,
  );
  const modelDigest = "d".repeat(64);
  let calls = 0;
  const provider: AiProvider = {
    async listModels() {
      return [{ name: "gemma4:12b", digest: modelDigest }];
    },
    async unload() {
      return;
    },
    async generate<T>(request: GenerationRequest<T>) {
      calls++;
      return {
        data: request.validator.parse({ choices: ["browser:lose:server"] }),
        model: "gemma4:12b",
        metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
      };
    },
  };
  const savedScenes = new Map<
    string,
    {
      artifact: typeof f.artifact;
      sha256: string;
      createdAt: string;
    }
  >();
  const director = createChannelDirectorWorkflow(
    narration,
    {
      async freeze(input) {
        const candidate = input as { source: { sceneId: string } };
        const issued = [...receipts.values()].find(
          (entry) => entry.receipt.source.sceneId === candidate.source.sceneId,
        )!;
        const { artifact } = compileChannelSceneArtifactV1({
          ...(input as object),
          profileSnapshot: f.profile,
          audioAsset: issued.receipt.audioAsset,
          format: issued.receipt.format,
          captionSha256: artifactHash(issued.receipt.source.captions),
        });
        const saved = {
          artifact,
          sha256: artifactHash(artifact),
          createdAt: "2026-12-08T10:00:00Z",
        };
        savedScenes.set(artifact.id, saved);
        return saved;
      },
      async get(id) {
        return savedScenes.get(id);
      },
    },
    provider,
    dir,
    key,
  );
  const scope = {
    projectId: f.revision.projectId,
    revisionId: f.revision.id,
  };
  const refs = [];
  for (const [sha256, issued] of receipts) {
    const sceneId = issued.receipt.source.sceneId;
    const sceneScope = { ...scope, sceneId };
    const ref = await director.issue(
      sceneScope,
      { id: "artifact-" + sceneId, narrationReceiptSha256: sha256 },
      { provider: "ollama" },
      modelDigest,
      f.signal,
    );
    await director.publish(sceneScope, ref);
    refs.push({ ...ref, sceneId });
  }
  const assembly = createChannelVideoAssembly(
    { getStoryboard },
    director,
    approvalDir,
    Buffer.alloc(32, 9),
  );
  const prepared = await assembly.prepare(scope, refs, "sidecar");
  expect(prepared.manifest.durationInFrames).toBe(120);
  expect(prepared.manifest.totalAudioSamples).toBe(96000);
  expect(prepared.manifest.scenes.map((entry) => entry.startFrame)).toEqual([
    0, 60,
  ]);
  expect(
    prepared.manifest.scenes.map((entry) => entry.audioStartSample),
  ).toEqual([0, 48000]);
  expect(
    prepared.manifest.scenes.map((entry) => entry.narrationReceiptSha256),
  ).toEqual(refs.map((entry) => entry.narrationReceiptSha256));
  expect(calls).toBe(4);
  expect(f.synthesize).toHaveBeenCalledTimes(2);
  expect(f.align).toHaveBeenCalledTimes(2);
});

it("assembles selected editorial candidates with one locked profile and frame clock", async () => {
  const f = setup();
  f.profile.revision++;
  f.profile.channel.preferredVisualModel = "openai/gpt-6.2-sol";
  f.profile.channel.visual.editorialPack = {
    version: 1,
    allowedAssets: ["ai-agent", "tool", "memory"],
  };
  const storyboard = f.revision.storyboard!;
  const first = storyboard.scenes[0]!;
  storyboard.scenes.push({ ...first, id: "another-scene" });
  const snapshot = {
    revision: f.revision,
    profile: f.profile,
    profileSha256: artifactHash(f.profile),
    revisionSha256: artifactHash(JSON.parse(JSON.stringify(f.revision))),
    editVersion: 1,
  };
  const key = Buffer.alloc(32, 19);
  const narrationDir = await mkdtemp(join(directory, "narration-"));
  const receipts = new Map<string, Awaited<ReturnType<typeof f.issue>>>();
  const narration = createChannelNarrationWorkflow(
    {
      async bind() {
        throw new Error("No database writes in this test.");
      },
      async get(scope, sha256, authenticate) {
        const issued = receipts.get(sha256);
        if (!issued || issued.receipt.source.sceneId !== scope.sceneId)
          return undefined;
        return {
          snapshot: structuredClone(snapshot),
          receipt: validateChannelNarrationBinding(
            await authenticate(snapshot, sha256),
            sha256,
            snapshot,
            scope.sceneId,
          ),
          sha256,
        };
      },
    },
    f.producer,
    narrationDir,
    key,
  );
  const { projectId, id: revisionId } = f.revision;
  const scope = { projectId, revisionId };
  const modelDigest = "d".repeat(64);
  const refs = [];
  for (const [index, scene] of storyboard.scenes.entries()) {
    const issued = await f.producer.issue(
      f.revision,
      f.profile,
      snapshot.profileSha256,
      scene.id,
      f.signal,
    );
    const narrationReceiptSha256 = await f.producer.persist(
      issued.handle,
      narrationDir,
      key,
    );
    receipts.set(narrationReceiptSha256, issued);
    const directoryForScene = await mkdtemp(join(directory, "director-"));
    const ids = issued.receipt.source.captions.map(({ id }) => id);
    const proposal = {
      title: index === 0 ? "Tool call" : "Retry loop",
      objects: [
        { kind: "ai-agent", label: "Controller" },
        { kind: "tool", label: "Tool" },
        { kind: "clock", label: "Timer" },
      ],
      cues: ids.map((captionId, cueIndex) => ({
        captionId,
        updates: [],
        event:
          cueIndex === 0
            ? { kind: "lost", from: 0, to: 1, label: "Tool request" }
            : { kind: "none" },
        annotation: null,
        framing:
          cueIndex === 0
            ? { kind: "wide" }
            : {
                kind: "feedback-loop",
                order: [0, 1, 2],
                trace: true,
                spaciousLoop: true,
                personAppearance: null,
              },
      })),
    };
    const positive = {
      progression: "coherent",
      captions: ids.map((captionId) => ({
        captionId,
        verdict: "covered",
        reason: "Synthetic review.",
      })),
    };
    let attempts = 0;
    const result = await runChannelEditorialDirector({
      narration,
      scope: { ...scope, sceneId: scene.id },
      narrationReceiptSha256,
      directory: directoryForScene,
      key,
      mode: "local-only",
      localModelDigest: modelDigest,
      localProvider: {
        async listModels() {
          return [{ name: "gemma4:12b", digest: modelDigest }];
        },
        async unload() {
          return;
        },
        async generate<T>(request: GenerationRequest<T>) {
          expect(request.model).toBe("gemma4:12b");
          return {
            model: "gemma4:12b",
            data: request.validator.parse(
              attempts++ === 0 ? proposal : positive,
            ),
            metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
          };
        },
      },
    });
    expect(result.result.status).toBe("review-required");
    refs.push({
      sceneId: scene.id,
      directory: directoryForScene,
      narrationReceiptSha256,
      runSha256: result.sha256,
    });
  }
  const input = {
    scope,
    narration,
    key,
    scenes: refs,
    captionMode: "burned-in" as const,
    boards: {
      async getStoryboard() {
        return structuredClone(snapshot);
      },
    },
  };
  const prepared = await prepareChannelEditorialVideo(input);
  expect(prepared.profileSha256).toBe(snapshot.profileSha256);
  expect(prepared.durationInFrames).toBe(120);
  expect(
    prepared.items.map(({ startFrame, props }) => [
      startFrame,
      props.plan.title,
    ]),
  ).toEqual([
    [0, "Tool call"],
    [60, "Retry loop"],
  ]);
  expect(prepared.captions.map(({ startMs }) => startMs)).toEqual([
    0, 1000, 2000, 3000,
  ]);
  await expect(
    prepareChannelEditorialVideo({ ...input, scenes: [...refs].reverse() }),
  ).rejects.toThrow("Complete ordered editorial scene references required");
  const renderTarget = process.env.FP060_TEST_EDITORIAL_VIDEO_TARGET;
  if (renderTarget) {
    const report = await renderChannelEditorialVideo(
      input,
      store,
      renderTarget,
    );
    expect(report).toMatchObject({
      frames: 120,
      samples: 96000,
      captionMode: "burned-in",
    });
  }
}, 180000);

describe("authenticated budgeted quality director", () => {
  const selection = () => ({
    provider: "vercel-ai-gateway",
    model: "openai/gpt-oss-120b",
    upstream: "gateway-default",
    authorized: true,
    budgetNanoUsd: 40_000_000,
    rates: {
      inputNanoUsd: 350,
      outputNanoUsd: 750,
      verifiedDate: new Date().toISOString().slice(0, 10),
    },
  });

  it("rejects funded retired selections before creating a usage journal", async () => {
    const f = await directorSetup();
    const dir = join(directory, "retired-selection");
    await mkdir(dir, { mode: 0o700 });
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(
      runChannelQualityDirector({
        narration: f.narration,
        scope: f.scope,
        narrationReceiptSha256: f.request.narrationReceiptSha256,
        mode: "hosted-first",
        selection: {
          ...selection(),
          model: "alibaba/qwen4-35b-a3b",
          upstream: "alibaba",
        },
        apiKey: "test-key-not-real",
        directory: dir,
        key: Buffer.alloc(32, 11),
        fetchImpl,
      }),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(readFile(join(dir, "quality-run.json"))).rejects.toMatchObject(
      {
        code: "ENOENT",
      },
    );
  });

  it("seals hosted candidate and settled usage before permitting review", async () => {
    const f = await directorSetup();
    const dir = join(directory, "quality-run");
    await mkdir(dir, { mode: 0o700 });
    const key = Buffer.alloc(32, 11);
    const ids = f.issued.receipt.source.captions.map((cue) => cue.id);
    const responses = [
      {
        title: "Packet loss and retry",
        groups: ids.map((captionId, i) => ({
          captionId,
          choices: [i === 0 ? "browser:lose:server" : "browser:send:server"],
        })),
      },
      {
        progression: "coherent",
        captions: ids.map((captionId) => ({
          captionId,
          verdict: "covered",
          reason: "Synthetic review.",
        })),
      },
    ];
    let count = 0;
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      const journal = await readFile(join(dir, "quality-usage.jsonl"), "utf8");
      const last = JSON.parse(journal.trimEnd().split("\n").at(-1)!);
      expect(last).toMatchObject({ event: "reserved", request: count + 1 });
      return new Response(
        JSON.stringify({
          model: "openai/gpt-oss-120b",
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify(responses[count++]),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
      );
    });
    const input = {
      narration: f.narration,
      scope: f.scope,
      narrationReceiptSha256: f.request.narrationReceiptSha256,
      mode: "hosted-first",
      selection: selection(),
      apiKey: "test-key-not-real",
      directory: dir,
      key,
      fetchImpl,
    };
    const result = await runChannelQualityDirector(input);
    expect(result.result.status).toBe("review-required");
    expect(result.summary).toMatchObject({
      requests: 2,
      estimatedReportedUsageNanoUsd: 100000,
      unknownRequests: 0,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const journal = await openChannelQualityJournal(dir, key);
    expect(await journal.read(result.sha256)).toEqual(result.evidence);
    expect(JSON.stringify(result.evidence)).not.toContain(input.apiKey);
    await expect(runChannelQualityDirector(input)).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(f.freeze).not.toHaveBeenCalled();
  });

  it("retains a failed hosted reservation and prevents reissue", async () => {
    const f = await directorSetup();
    const dir = join(directory, "quality-failure");
    await mkdir(dir, { mode: 0o700 });
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error("Synthetic connection loss.");
    });
    const input = {
      narration: f.narration,
      scope: f.scope,
      narrationReceiptSha256: f.request.narrationReceiptSha256,
      mode: "hosted-first",
      selection: selection(),
      apiKey: "test-key-not-real",
      directory: dir,
      key: Buffer.alloc(32, 11),
      fetchImpl,
    };
    await expect(runChannelQualityDirector(input)).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    const usage = (await readFile(join(dir, "quality-usage.jsonl"), "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(usage.map((event) => event.event)).toEqual(["reserved", "unknown"]);
    await expect(runChannelQualityDirector(input)).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(f.freeze).not.toHaveBeenCalled();
  });
});

describe("authenticated premium director", () => {
  it("binds explicit premium authorization, separate usage and exact combined cap", async () => {
    const f = await directorSetup();
    const dir = join(directory, "premium-run");
    await mkdir(dir, { mode: 0o700 });
    const key = Buffer.alloc(32, 12);
    const ids = f.issued.receipt.source.captions.map((cue) => cue.id);
    const responses = [
      {
        title: "Packet loss and retry",
        groups: ids.map((captionId, i) => ({
          captionId,
          choices: [i === 0 ? "browser:lose:server" : "browser:send:server"],
        })),
      },
      {
        progression: "coherent",
        captions: ids.map((captionId) => ({
          captionId,
          verdict: "covered",
          reason: "Synthetic premium review.",
        })),
      },
    ];
    let count = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const journal = await readFile(join(dir, "premium-usage.jsonl"), "utf8");
      const last = JSON.parse(journal.trimEnd().split("\n").at(-1)!);
      expect(last).toMatchObject({ event: "reserved", request: count + 1 });
      const request = JSON.parse(String(init?.body));
      expect(request).toMatchObject({ model: "openai/gpt-5.2" });
      expect(request).not.toHaveProperty("providerOptions");
      return new Response(
        JSON.stringify({
          model: "openai/gpt-5.2",
          choices: [
            {
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify(responses[count++]),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
      );
    });
    const input = {
      narration: f.narration,
      scope: f.scope,
      narrationReceiptSha256: f.request.narrationReceiptSha256,
      mode: "premium-first",
      premiumSelection: {
        provider: "vercel-ai-gateway",
        model: "openai/gpt-5.2",
        upstream: "gateway-default",
        authorized: true,
        budgetNanoUsd: 400_000_000,
        rates: {
          inputNanoUsd: 1750,
          outputNanoUsd: 14000,
          verifiedDate: new Date().toISOString().slice(0, 10),
        },
      },
      combinedBudgetNanoUsd: 400_000_000,
      apiKey: "test-key-not-real",
      directory: dir,
      key,
      fetchImpl,
    };
    await expect(
      runChannelQualityDirector({ ...input, combinedBudgetNanoUsd: 1 }),
    ).rejects.toThrow(/combined scene budget/i);
    expect(fetchImpl).not.toHaveBeenCalled();
    const result = await runChannelQualityDirector(input);
    expect(result.result.status).toBe("review-required");
    expect(result.summary).toBeNull();
    expect(result.premiumSummary).toMatchObject({
      model: "openai/gpt-5.2",
      requests: 2,
      reservedNanoUsd: 344064000,
      estimatedReportedUsageNanoUsd: 910000,
      unknownRequests: 0,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const journal = await openChannelQualityJournal(dir, key);
    expect(await journal.read(result.sha256)).toEqual(result.evidence);
    expect(result.evidence.usage).toEqual([]);
    expect(result.evidence.premiumUsage).toHaveLength(4);
    expect(JSON.stringify(result.evidence)).not.toContain(input.apiKey);
    await expect(runChannelQualityDirector(input)).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(f.freeze).not.toHaveBeenCalled();
  });
});

describe("authenticated semantic director", () => {
  it.each([false, true])(
    "binds a semantic candidate to exact narration (editorial: %s)",
    async (editorial) => {
      const f = await directorSetup();
      const dir = join(directory, editorial ? "editorial-run" : "semantic-run");
      await mkdir(dir, { mode: 0o700 });
      const key = Buffer.alloc(32, 13);
      const ids = f.issued.receipt.source.captions.map((cue) => cue.id);
      const responses = [
        {
          title: "Packet loss and retry",
          objects: [
            { kind: "browser", label: "Sender" },
            { kind: "server", label: "Receiver" },
          ],
          cues: ids.map((captionId, i) => ({
            captionId,
            updates: [],
            event: {
              kind: i === 0 ? "lost" : "delivered",
              from: 0,
              to: 1,
              label: "Packet",
            },
            annotation: null,
            ...(editorial
              ? {
                  framing:
                    i === 0 ? { kind: "wide" } : { kind: "focus", object: 1 },
                }
              : {}),
          })),
        },
        {
          progression: "coherent",
          captions: ids.map((captionId) => ({
            captionId,
            verdict: "covered",
            reason: "Synthetic review.",
          })),
        },
      ];
      let count = 0;
      const localProvider: AiProvider = {
        listModels: f.listModels,
        async unload() {
          return;
        },
        async generate<T>(request: GenerationRequest<T>) {
          return {
            model: "gemma4:12b",
            data: request.validator.parse(responses[count++]),
            metrics: { elapsedMs: 1, attempts: 1, reasoningRemoved: false },
          };
        },
      };
      const input = {
        narration: f.narration,
        scope: f.scope,
        narrationReceiptSha256: f.request.narrationReceiptSha256,
        mode: "local-only",
        localModelDigest: f.modelDigest,
        localProvider,
        directory: dir,
        key,
      };
      const run = editorial
        ? runChannelEditorialDirector
        : runChannelSemanticDirector;
      const result = await run(input);
      expect(result.result.status).toBe("review-required");
      expect(result.evidence.kind).toBe("channel-semantic-run");
      expect(result.evidence.identity.contract).toBe(
        editorial ? "editorial-v1" : "semantic-v1",
      );
      expect(result.evidence.identity.narrationReceiptSha256).toBe(
        f.request.narrationReceiptSha256,
      );
      const journal = await openChannelSemanticJournal(dir, key);
      expect(await journal.read(result.sha256)).toEqual(result.evidence);
      const candidate = await journal.read(result.evidence.candidateSha256s[0]);
      expect(candidate).toMatchObject({
        kind: "channel-semantic-candidate",
        candidate: { plan: { kind: "channel-semantic-composition" } },
      });
      const legacy = await openChannelQualityJournal(dir, key);
      await expect(legacy.read(result.sha256)).rejects.toThrow(
        /authentication/,
      );
      await expect(run(input)).rejects.toMatchObject({
        code: "EEXIST",
      });
      const recover = { ...input, runSha256: result.sha256 };
      if (editorial) {
        const selected = await recoverChannelEditorialScene(recover);
        expect(selected.candidateSha256).toBe(
          result.evidence.candidateSha256s[0],
        );
        expect(selected.props).toMatchObject({
          source: f.issued.receipt.source,
          format: f.issued.receipt.format,
          presentation: "editorial-v1",
          choreography: {
            cues: [
              { captionId: ids[0], shot: "event", focus: null },
              ...ids
                .slice(1)
                .map((captionId) => ({ captionId, shot: "focus", focus: 1 })),
            ],
          },
        });
        await expect(
          recoverChannelEditorialScene({
            ...recover,
            runSha256: selected.candidateSha256,
          }),
        ).rejects.toThrow("Complete selected editorial director run required");
        await expect(
          recoverChannelEditorialScene({
            ...recover,
            scope: { ...input.scope, sceneId: "another-scene" },
          }),
        ).rejects.toThrow("Complete selected editorial director run required");
      } else {
        await expect(recoverChannelEditorialScene(recover)).rejects.toThrow(
          "Complete selected editorial director run required",
        );
      }
      expect(count).toBe(2);
      expect(f.freeze).not.toHaveBeenCalled();
    },
  );
});
