import { describe, expect, it } from "vitest";
import { previewIllustrationPath } from "./illustration-contracts.ts";
import { previewCompositionKind } from "./preview-composition.ts";
import typography from "../../../examples/registry/typography.json";
import { VideoManifestSchema } from "@framepilot/schemas";

function fixture() {
  const value = VideoManifestSchema.parse(typography.manifest);
  value.assets.push({
    schemaVersion: 1,
    id: "audio-1",
    sha256: "a".repeat(64),
    sizeBytes: 96044,
    createdAt: "2026-12-03T00:00:00Z",
    kind: "audio",
    mimeType: "audio/wav",
    durationMs: 2000,
    provenance: { source: "built-in" },
  });
  const entry = value.scenes[0]!;
  entry.audioAssetId = "audio-1";
  entry.audioDurationMs = 2000;
  entry.captions = [{ id: "cue", startMs: 0, endMs: 1000, text: "Fixture" }];
  return value;
}

function illustrated() {
  const value = fixture();
  value.assets.push({
    schemaVersion: 1,
    id: "image-1",
    sha256: "b".repeat(64),
    sizeBytes: 1024,
    createdAt: "2026-12-03T00:00:00Z",
    kind: "image",
    mimeType: "image/png",
    width: 256,
    height: 256,
    provenance: {
      source: "generated",
      provider: "comfyui",
      license: "Fixture",
    },
  });
  value.scenes[0]!.assetIds = ["image-1"];
  value.scenes[0]!.illustration = { assetId: "image-1", fit: "contain" };
  return value;
}

describe("illustrated preview routing", () => {
  it("uses only an explicit local asset ID and frozen digest", () => {
    const hash = "a".repeat(64);
    expect(previewIllustrationPath("image-1", hash)).toBe(
      "/api/v1/assets/image-1/illustration/" + hash,
    );
    for (const id of ["../private", "https://example.com", "a/b", "a?b", ""])
      expect(() => previewIllustrationPath(id, hash)).toThrow();
    for (const invalid of ["", "A".repeat(64), "a".repeat(63), "../file"])
      expect(() => previewIllustrationPath("image-1", invalid)).toThrow();
  });

  it("preserves standard audio preview and selects valid illustrated input", () => {
    expect(previewCompositionKind(fixture())).toBe("standard");
    expect(previewCompositionKind(illustrated())).toBe("illustrated");
  });

  it("rejects a broken illustrated manifest instead of falling back", () => {
    const value = illustrated();
    value.assets.pop();
    expect(() => previewCompositionKind(value)).toThrow();
    const missingAudio = illustrated();
    delete missingAudio.scenes[0]!.audioAssetId;
    delete missingAudio.scenes[0]!.audioDurationMs;
    expect(() => previewCompositionKind(missingAudio)).toThrow();
  });
});
