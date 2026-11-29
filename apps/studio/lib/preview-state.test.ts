import { describe, expect, it } from "vitest";
import type { VideoManifest } from "@framepilot/schemas";
import {
  clampPreviewFrame,
  previewSceneIndex,
  previewTime,
} from "./preview-state";

describe("preview timeline", () => {
  const manifest = {
    durationInFrames: 90,
    scenes: [
      { startFrame: 0, durationInFrames: 30 },
      { startFrame: 30, durationInFrames: 60 },
    ],
  } as VideoManifest;
  it("clamps seeking to actual frames", () => {
    expect(clampPreviewFrame(-10, 90)).toBe(0);
    expect(clampPreviewFrame(90, 90)).toBe(89);
    expect(clampPreviewFrame(12.7, 90)).toBe(13);
    expect(clampPreviewFrame(NaN, 90)).toBe(0);
  });
  it("selects the next scene at the exact frame boundary", () => {
    expect(previewSceneIndex(manifest, 29)).toBe(0);
    expect(previewSceneIndex(manifest, 30)).toBe(1);
    expect(previewSceneIndex(manifest, 90)).toBe(1);
  });
  it("formats frame time using the manifest fps", () => {
    expect(previewTime(30, 30)).toBe("00:01.000");
    expect(previewTime(12, 24)).toBe("00:00.500");
    expect(previewTime(1830, 30)).toBe("01:01.000");
  });
});
