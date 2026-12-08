import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalAssetStore } from "@framepilot/media";
import { artifactHash } from "@framepilot/storage";
import { channelSceneFixture } from "../../../packages/storage/src/channel-scene-artifacts.fixture.ts";
import { prepareChannelScenePreview } from "./channel-scene-preview.ts";

let directory: string;
let store: LocalAssetStore;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "fp-channel-preview-"));
  store = await LocalAssetStore.create(directory);
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

// Two seconds of test PCM, not synthesized narration.
function wav() {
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

async function setup(bytes = wav(), durationMs = 2000) {
  const asset = await store.put(bytes, {
    kind: "audio",
    mimeType: "audio/wav",
    durationMs,
    provenance: { source: "built-in" },
  });
  const { artifact } = channelSceneFixture();
  artifact.audioAsset = asset;
  artifact.source.audioAssetId = asset.id;
  artifact.source.audioSha256 = asset.sha256;
  artifact.source.audioDurationMs = durationMs;
  const saved = {
    artifact,
    sha256: artifactHash(artifact),
    createdAt: asset.createdAt,
  };
  const request = {
    id: artifact.id,
    revisionId: artifact.source.revisionId,
    sha256: saved.sha256,
  };
  const repository = { get: async () => saved };
  return { asset, saved, request, repository };
}

describe("channel scene preview preparation", () => {
  it("reads exact frozen inputs and owned measured PCM bytes", async () => {
    const { request, repository } = await setup();
    const result = await prepareChannelScenePreview(repository, store, request);
    expect(result.audio.bytes).toEqual(wav());
    expect(result.audio.measured).toMatchObject({
      sampleRate: 24000,
      frames: 48000,
      durationMs: 2000,
    });
    expect(result.artifact.reference.presetVersion).toBe(1);
    expect(result.artifact.origin).toBe("qualification-fixture");
    expect(result.sha256).toBe(request.sha256);
  });

  it("rejects cross-revision and conflicting digest requests", async () => {
    const { request, repository } = await setup();
    await expect(
      prepareChannelScenePreview(repository, store, {
        ...request,
        revisionId: "another-revision",
      }),
    ).rejects.toThrow(/identity or fingerprint/);
    await expect(
      prepareChannelScenePreview(repository, store, {
        ...request,
        sha256: "b".repeat(64),
      }),
    ).rejects.toThrow(/identity or fingerprint/);
  });

  it("rejects modified audio bytes even at the same size", async () => {
    const { asset, request, repository } = await setup();
    const { path } = await store.resolve(asset.id);
    const changed = wav();
    changed[44] = 1;
    await writeFile(path, changed);
    await expect(
      prepareChannelScenePreview(repository, store, request),
    ).rejects.toMatchObject({ code: "CORRUPT" });
  });

  it("rejects silent PCM and falsely declared duration", async () => {
    const silent = wav();
    silent.writeInt16LE(0, 44);
    const first = await setup(silent);
    await expect(
      prepareChannelScenePreview(first.repository, store, first.request),
    ).rejects.toThrow(/measurement mismatch or silent/);
    const second = await setup(wav(), 2001);
    second.saved.artifact.source.durationInFrames = 61;
    second.saved.sha256 = artifactHash(second.saved.artifact);
    second.request.sha256 = second.saved.sha256;
    await expect(
      prepareChannelScenePreview(second.repository, store, second.request),
    ).rejects.toThrow(/measurement mismatch/);
  });

  it("rejects cancellation and missing persisted artifacts", async () => {
    const { request, repository } = await setup();
    const controller = new AbortController();
    controller.abort();
    await expect(
      prepareChannelScenePreview(repository, store, request, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(
      prepareChannelScenePreview(
        { get: async () => undefined },
        store,
        request,
      ),
    ).rejects.toThrow(/not found/);
  });
});
