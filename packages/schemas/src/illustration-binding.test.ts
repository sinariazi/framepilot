import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AssetSchema, VideoManifestSchema } from "./index.ts";

const original = () =>
  VideoManifestSchema.parse(
    JSON.parse(
      readFileSync(
        new URL("../../../examples/registry/typography.json", import.meta.url),
        "utf8",
      ),
    ).manifest,
  );

const image = () =>
  AssetSchema.parse({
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
  });

function illustrated() {
  const value = original();
  value.assets.push(image());
  value.scenes[0]!.assetIds = ["image-1"];
  value.scenes[0]!.illustration = {
    assetId: "image-1",
    fit: "contain",
  };
  return value;
}

describe("explicit illustration manifest binding", () => {
  it("preserves the historical asset-free fixture without new defaults", () => {
    const value = original();
    expect(value.scenes[0]).not.toHaveProperty("illustration");
    expect(VideoManifestSchema.parse(value)).toEqual(value);
  });

  it("preserves the original scene as fallback in both orientations", () => {
    for (const format of [
      { width: 1920, height: 1080, fps: 30 },
      { width: 1080, height: 1920, fps: 30 },
    ] as const) {
      const value = { ...illustrated(), format };
      const checked = VideoManifestSchema.parse(value);
      expect(checked.scenes[0]?.scene).toEqual(original().scenes[0]?.scene);
      expect(checked.scenes[0]?.illustration).toEqual({
        assetId: "image-1",
        fit: "contain",
      });
      expect(checked.durationInFrames).toBe(original().durationInFrames);
    }
  });

  it("requires the exact sole scene asset reference and existing asset", () => {
    for (const assetIds of [[], ["other"], ["image-1", "image-1"]]) {
      const value = illustrated();
      value.scenes[0]!.assetIds = assetIds;
      expect(VideoManifestSchema.safeParse(value).success).toBe(false);
    }
    const value = illustrated();
    value.assets = [];
    expect(VideoManifestSchema.safeParse(value).success).toBe(false);
  });

  it("rejects remote sources, executable fields and unsupported fit", () => {
    for (const illustration of [
      { assetId: "../private", fit: "contain" },
      { assetId: "image-1", fit: "cover" },
      { assetId: "image-1", fit: "contain", url: "https://example.com/a.png" },
      { assetId: "image-1", fit: "contain", code: "arbitrary" },
    ]) {
      const value = illustrated();
      expect(
        VideoManifestSchema.safeParse({
          ...value,
          scenes: [{ ...value.scenes[0], illustration }],
        }).success,
      ).toBe(false);
    }
  });

  it("rejects unsupported image metadata and non-image assets", () => {
    for (const change of [
      { mimeType: "image/jpeg" },
      { width: 8192 },
      { height: 513 },
      { provenance: { source: "imported", license: "Fixture only" } },
      { provenance: { source: "generated", provider: "comfyui" } },
      { provenance: { source: "generated", provider: "other", license: "x" } },
      {
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 1000,
        width: undefined,
        height: undefined,
      },
    ]) {
      const value = illustrated();
      expect(
        VideoManifestSchema.safeParse({
          ...value,
          assets: [{ ...value.assets[0], ...change }],
        }).success,
      ).toBe(false);
    }
  });

  it("does not allow illustrations to replace existing chart semantics", () => {
    const value = illustrated();
    value.scenes[0]!.scene = {
      id: "intro",
      type: "bar-chart",
      narration: "Keep the chart visible.",
      estimatedDurationSec: 2,
      props: {
        title: "Test chart",
        xLabel: "Year",
        yLabel: "Value",
        values: [1, 2],
        animation: "grow-bars",
      },
    };
    expect(VideoManifestSchema.safeParse(value).success).toBe(false);
  });
});
