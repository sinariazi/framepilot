import { describe, expect, it } from "vitest";
import type { VideoManifest } from "@framepilot/schemas";
import { durationReview } from "./duration-review.ts";

function review(target: number, frames: number, audioMs: number) {
  return durationReview(target, {
    format: { width: 1920, height: 1080, fps: 30 },
    durationInFrames: frames,
    scenes: [{ audioDurationMs: audioMs }] as VideoManifest["scenes"],
  });
}

describe("measured duration review", () => {
  it("separates narration from the measured timeline", () => {
    expect(review(30, 1055, 34000)).toMatchObject({
      targetSec: 30,
      narrationSec: 34,
      timelineSec: 1055 / 30,
      toleranceSec: 3,
      status: "over",
    });
  });
  it("accepts both inclusive tolerance boundaries", () => {
    expect(review(30, 810, 26000).status).toBe("within");
    expect(review(30, 990, 32000).status).toBe("within");
  });
  it("warns about short output and applies a two-second minimum", () => {
    expect(review(10, 239, 7000)).toMatchObject({
      toleranceSec: 2,
      status: "under",
    });
    expect(review(10, 240, 7000).status).toBe("within");
  });
  it("warns when one frame exceeds the upper limit", () => {
    expect(review(30, 991, 32000).status).toBe("over");
  });
});
