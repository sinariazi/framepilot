import { describe, expect, it } from "vitest";
import { VideoManifestSchema } from "@framepilot/schemas";
import typography from "../../../examples/registry/typography.json";
import {
  narratedIllustratedMetadata,
  splitIllustratedNarration,
} from "./narrated-illustration-contracts.ts";
import { validateNarratedManifest } from "./contracts.ts";

function fixture() {
  const manifest = VideoManifestSchema.parse(typography.manifest);
  manifest.assets.push(
    {
      schemaVersion: 1,
      id: "image-1",
      sha256: "a".repeat(64),
      sizeBytes: 1024,
      createdAt: "2026-12-03T12:19:47Z",
      kind: "image",
      mimeType: "image/png",
      width: 512,
      height: 512,
      provenance: {
        source: "generated",
        provider: "comfyui",
        license: "Fixture only",
      },
    },
    {
      schemaVersion: 1,
      id: "audio-1",
      sha256: "b".repeat(64),
      sizeBytes: 96044,
      createdAt: "2026-12-03T12:19:47Z",
      kind: "audio",
      mimeType: "audio/wav",
      durationMs: 2000,
      provenance: { source: "built-in" },
    },
  );
  const entry = manifest.scenes[0]!;
  entry.assetIds = ["image-1"];
  entry.illustration = { assetId: "image-1", fit: "contain" };
  entry.audioAssetId = "audio-1";
  entry.audioDurationMs = 2000;
  entry.captions = [
    { id: "cue", startMs: 0, endMs: 2000, text: entry.scene.narration },
  ];
  return manifest;
}

describe("isolated narrated illustration contract", () => {
  it("preserves complete source metadata and independently validates projections", () => {
    const value = fixture();
    const snapshot = structuredClone(value);
    const split = splitIllustratedNarration(value, "burned-in");
    expect(value).toEqual(snapshot);
    expect(split.manifest).toEqual(snapshot);
    expect(split.visuals.assets.map((asset) => asset.id)).toEqual(["image-1"]);
    expect(split.narration.assets.map((asset) => asset.id)).toEqual([
      "audio-1",
    ]);
    expect(split.visuals.scenes[0]?.scene).toEqual(value.scenes[0]?.scene);
    expect(split.narration.scenes[0]?.captions).toEqual(
      value.scenes[0]?.captions,
    );
    expect(split.visuals.durationInFrames).toBe(value.durationInFrames);
    expect(split.narration.durationInFrames).toBe(value.durationInFrames);
    expect(() => validateNarratedManifest(value, "burned-in")).toThrow();
  });

  it("keeps camera motion on the visual projection only", () => {
    const value = fixture();
    value.scenes[0]!.illustration!.motion = "pan-right";
    for (const mode of ["burned-in", "sidecar"] as const) {
      const split = splitIllustratedNarration(value, mode);
      expect(split.visuals.scenes[0]?.illustration).toEqual(
        value.scenes[0]?.illustration,
      );
      expect(split.narration.scenes[0]?.illustration).toBeUndefined();
      expect(split.narration.scenes[0]?.captions).toEqual(
        value.scenes[0]?.captions,
      );
      expect(split.manifest).toEqual(value);
    }
  });

  it("supports both caption modes and derives unchanged timing", () => {
    for (const mode of ["burned-in", "sidecar"] as const) {
      expect(narratedIllustratedMetadata(fixture(), mode)).toMatchObject({
        width: 1920,
        height: 1080,
        fps: 30,
        durationInFrames: 60,
        props: { captionMode: mode },
      });
    }
  });

  it("rejects missing narration, missing captions, and non-WAV audio", () => {
    const noAudio = fixture();
    delete noAudio.scenes[0]!.audioAssetId;
    delete noAudio.scenes[0]!.audioDurationMs;
    expect(() => splitIllustratedNarration(noAudio, "burned-in")).toThrow();
    const noCaptions = fixture();
    noCaptions.scenes[0]!.captions = [];
    expect(() => splitIllustratedNarration(noCaptions, "burned-in")).toThrow();
    const wrongAudio = fixture();
    const audio = wrongAudio.assets[1];
    if (!audio || audio.kind !== "audio")
      throw new Error("Missing fixture audio");
    wrongAudio.assets[1] = { ...audio, mimeType: "audio/mpeg" };
    expect(() => splitIllustratedNarration(wrongAudio, "burned-in")).toThrow();
  });

  it("rejects unused assets and unsupported caption text", () => {
    const unused = fixture();
    unused.assets.push({ ...unused.assets[0]!, id: "unused" });
    expect(() => splitIllustratedNarration(unused, "sidecar")).toThrow(
      "unused",
    );
    const bad = fixture();
    bad.scenes[0]!.captions[0]!.text = "<script>";
    expect(() => splitIllustratedNarration(bad, "burned-in")).toThrow(
      "Invalid caption text",
    );
  });

  it("keeps the silent fallback available and does not permit silent omission of audio", () => {
    expect(narratedIllustratedMetadata(typography.manifest)).toMatchObject({
      durationInFrames: 60,
    });
    expect(() => narratedIllustratedMetadata(fixture())).toThrow("silent");
  });
});
