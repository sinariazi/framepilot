import { describe, expect, it } from "vitest";
import { VideoManifestSchema } from "@framepilot/schemas";
import typography from "../../../examples/registry/typography.json";
import {
  illustratedMetadata,
  illustrationFileName,
  illustrationLayout,
  validateIllustratedManifest,
} from "./illustration-contracts.ts";
import {
  validateRenderManifest,
  validateNarratedManifest,
} from "./contracts.ts";

function fixture() {
  const value = VideoManifestSchema.parse(typography.manifest);
  value.assets.push({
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
  value.scenes[0]!.assetIds = ["image-1"];
  value.scenes[0]!.illustration = { assetId: "image-1", fit: "contain" };
  return value;
}

describe("isolated illustration composition", () => {
  it("supports verified shape without widening production capability gates", () => {
    const value = fixture();
    expect(validateIllustratedManifest(value)).toEqual(value);
    expect(() => validateRenderManifest(value)).toThrow("asset-free");
    expect(() => validateNarratedManifest(value, "sidecar")).toThrow();
  });

  it("supports the unchanged asset-free fallback", () => {
    expect(validateIllustratedManifest(typography.manifest)).toEqual(
      validateRenderManifest(typography.manifest),
    );
  });

  it("rejects unused images and captioned input", () => {
    const value = fixture();
    value.assets.push({ ...value.assets[0]!, id: "unused" });
    expect(() => validateIllustratedManifest(value)).toThrow("unused");
    const captioned = fixture();
    captioned.scenes[0]!.captions.push({
      id: "cue",
      startMs: 0,
      endMs: 1000,
      text: "caption",
    });
    expect(() => validateIllustratedManifest(captioned)).toThrow("silent");
  });

  it("derives both orientations and bounds the contained image", () => {
    for (const format of [
      { width: 1920, height: 1080, fps: 30 },
      { width: 1080, height: 1920, fps: 30 },
    ] as const) {
      expect(illustratedMetadata({ ...fixture(), format })).toMatchObject({
        ...format,
        durationInFrames: 60,
      });
      const layout = illustrationLayout(format.width, format.height, 512, 512);
      expect(layout.width).toBe(layout.height);
      expect(layout.left).toBeGreaterThanOrEqual(layout.padding);
      expect(layout.top).toBeGreaterThanOrEqual(layout.padding + layout.header);
      expect(layout.top + layout.height).toBeLessThanOrEqual(
        format.height - layout.padding - layout.footer,
      );
    }
    expect(illustrationFileName("image-1")).toBe("illustrations/image-1.png");
    expect(() => illustrationFileName("../secret")).toThrow();
  });
});
