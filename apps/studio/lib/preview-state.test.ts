import { describe, expect, it } from "vitest";
import type { VideoManifest } from "@framepilot/schemas";
import {
  clampPreviewFrame,
  previewSceneIndex,
  previewTime,
  resumePreviewFrame,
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

describe("immutable preview playhead", () => {
  const manifest = {
    id: "manifest-1",
    revisionId: "revision-1",
    durationInFrames: 90,
    scenes: [
      { scene: { id: "a" }, startFrame: 0, durationInFrames: 30 },
      { scene: { id: "b" }, startFrame: 30, durationInFrames: 60 },
    ],
  } as VideoManifest;
  const bookmark = {
    revisionId: manifest.revisionId,
    manifestId: manifest.id,
    frame: 51,
  };

  it("resumes an exact frame inside the selected scene", () => {
    expect(resumePreviewFrame(manifest, "b", bookmark)).toBe(51);
  });
  it("uses the selected scene start after selection changes outside Preview", () => {
    expect(resumePreviewFrame(manifest, "a", bookmark)).toBe(0);
    expect(resumePreviewFrame(manifest, "b", { ...bookmark, frame: 12 })).toBe(
      30,
    );
  });
  it("does not reuse a playhead from a replaced snapshot", () => {
    expect(
      resumePreviewFrame({ ...manifest, id: "manifest-2" }, "b", bookmark),
    ).toBe(30);
  });
  it("does not reuse a playhead from another revision even with a matching manifest ID", () => {
    expect(
      resumePreviewFrame(
        { ...manifest, revisionId: "revision-2" },
        "b",
        bookmark,
      ),
    ).toBe(30);
  });
  it("rejects invalid, fractional and out-of-range bookmarks", () => {
    for (const frame of [-1, 90, NaN, 31.5, Infinity])
      expect(resumePreviewFrame(manifest, "b", { ...bookmark, frame })).toBe(
        30,
      );
  });
  it("keeps the last playable frame and handles missing scene selection", () => {
    expect(resumePreviewFrame(manifest, "b", { ...bookmark, frame: 89 })).toBe(
      89,
    );
    expect(resumePreviewFrame(manifest, undefined, bookmark)).toBe(51);
    expect(resumePreviewFrame(manifest, "removed", bookmark)).toBe(0);
  });
  it("starts at the selected scene when no bookmark exists", () => {
    expect(resumePreviewFrame(manifest, "b", null)).toBe(30);
    expect(resumePreviewFrame(manifest, undefined, null)).toBe(0);
  });
});
