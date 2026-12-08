import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KOKORO_ID, LocalAssetStore, WHISPER_ID } from "@framepilot/media";
import {
  resolveChannelVideoV1,
  type ProjectRevision,
} from "@framepilot/schemas";
import { artifactHash } from "@framepilot/storage";
import { channelSceneFixture } from "../../../packages/storage/src/channel-scene-artifacts.fixture.ts";
import { createChannelNarrationProducer } from "./channel-narration-producer.ts";

let directory: string;
let store: LocalAssetStore;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "fp-channel-producer-"));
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
