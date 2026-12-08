import { describe, expect, it } from "vitest";
import { compileChannelSceneArtifactV1 } from "@framepilot/schemas";
import { artifactHash } from "./cache.ts";
import { channelSceneFixture } from "./channel-scene-artifacts.fixture.ts";
import { decodeChannelSceneRow } from "./channel-scene-artifacts.ts";

function row() {
  const { artifact } = channelSceneFixture();
  return {
    id: artifact.id,
    project_id: artifact.projectId,
    revision_id: artifact.source.revisionId,
    scene_id: artifact.source.sceneId,
    preset_id: artifact.reference.presetId,
    version: artifact.reference.presetVersion,
    audio_asset_id: artifact.source.audioAssetId,
    artifact,
    sha256: artifactHash(artifact),
    created_at: new Date("2026-12-08T10:00:00Z"),
  };
}

describe("immutable channel scene artifact", () => {
  it("preserves exact source, caption order and deterministic compiled timing", () => {
    const original = row();
    const saved = decodeChannelSceneRow(original);
    expect(saved.artifact).toEqual(original.artifact);
    const { compiled } = compileChannelSceneArtifactV1(saved.artifact);
    expect(compiled.at(30).action).toBe("wait");
    expect(compiled.at(45).action).toBe("send");
    saved.artifact.source.captions[0]!.text = "Changed.";
    expect(original.artifact.source.captions[0]!.text).toBe(
      "A packet is lost.",
    );
  });

  it("rejects changes in action order, model, caption or attempt count", () => {
    for (const change of [
      (a: ReturnType<typeof row>["artifact"]) =>
        a.director.decisions[1]!.choices.reverse(),
      (a: ReturnType<typeof row>["artifact"]) =>
        (a.director.decisions[0]!.model = "alibaba/qwen4-35b-a3b"),
      (a: ReturnType<typeof row>["artifact"]) =>
        (a.director.decisions[0]!.captionId = "other"),
      (a: ReturnType<typeof row>["artifact"]) => (a.director.attempts = 2),
    ]) {
      const original = row();
      change(original.artifact);
      expect(() => compileChannelSceneArtifactV1(original.artifact)).toThrow(
        /decision/,
      );
    }
  });

  it("rejects different audio digest, duration, fps or locked voice", () => {
    for (const change of [
      (a: ReturnType<typeof row>["artifact"]) =>
        (a.source.audioSha256 = "b".repeat(64)),
      (a: ReturnType<typeof row>["artifact"]) =>
        (a.source.audioDurationMs = 1999),
      (a: ReturnType<typeof row>["artifact"]) => (a.format.fps = 60),
      (a: ReturnType<typeof row>["artifact"]) =>
        (a.narrationSettings.voiceId = "af_heart"),
    ]) {
      const original = row();
      change(original.artifact);
      expect(() => compileChannelSceneArtifactV1(original.artifact)).toThrow();
    }
  });

  it("rejects a modified caption even with a recomputed record digest", () => {
    const original = row();
    original.artifact.source.captions[0]!.text = "A packet arrives.";
    original.sha256 = artifactHash(original.artifact);
    expect(() => decodeChannelSceneRow(original)).toThrow(/fingerprint/);
  });

  it("rejects a changed profile snapshot even with a recomputed record digest", () => {
    const original = row();
    original.artifact.profileSnapshot.theme.accent = "#FFFFFF";
    original.sha256 = artifactHash(original.artifact);
    expect(() => decodeChannelSceneRow(original)).toThrow(/fingerprint/);
  });

  it("rejects mismatched row identity and record digest", () => {
    for (const patch of [
      { revision_id: "other" },
      { scene_id: "other" },
      { audio_asset_id: "other" },
      { version: 2 },
      { sha256: "0".repeat(64) },
    ])
      expect(() => decodeChannelSceneRow({ ...row(), ...patch })).toThrow(
        /identity or digest/,
      );
  });

  it("accepts canonical JSONB key reordering", () => {
    const original = row();
    const artifact = Object.fromEntries(
      Object.entries(original.artifact).reverse(),
    );
    expect(decodeChannelSceneRow({ ...original, artifact }).sha256).toBe(
      original.sha256,
    );
  });

  it("rejects ambiguous duplicate identities despite matching raw choices", () => {
    const { artifact } = row();
    artifact.plan.objects.push({ kind: "browser", label: "Second browser" });
    artifact.plan.beats[1]![1]!.object = 3;
    expect(() => compileChannelSceneArtifactV1(artifact)).toThrow(
      /identity is ambiguous/,
    );
  });

  it("preserves historical prompt identity without claiming new channel inference", () => {
    const { artifact } = row();
    artifact.origin = "replayed-qualification";
    expect(() => compileChannelSceneArtifactV1(artifact)).toThrow(/origin/);
    artifact.director.promptVersion = "illustrated-director-2.0.0";
    expect(compileChannelSceneArtifactV1(artifact).artifact).toEqual(artifact);
    artifact.origin = "director-output";
    expect(() => compileChannelSceneArtifactV1(artifact)).toThrow(/origin/);
  });

  it("rejects unknown fields that imply approval, files or paid authorization", () => {
    const { artifact } = row();
    for (const patch of [
      { approved: true },
      { audioPath: "/tmp/audio.wav" },
      { authorized: true },
    ])
      expect(() =>
        compileChannelSceneArtifactV1({ ...artifact, ...patch }),
      ).toThrow();
  });
});
