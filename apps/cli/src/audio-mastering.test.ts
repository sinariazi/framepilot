import { describe, expect, it } from "vitest";
import { checkedAudioMastering } from "./audio-mastering.ts";

const manifest = { format: { width: 1920, height: 1080, fps: 30 } as const, durationInFrames: 3885 };
const stats = (i: string, tp: string) => ({
  input_i: i, input_tp: tp, input_lra: "1.5", input_thresh: "-34.28", target_offset: "0.18",
});
const receipt = {
  policy: "narration-master-v1", targetLufs: -16, filterTruePeakDbtp: -2,
  frames: 3885, fps: 30, sampleRate: 48000, samples: 6216000, channels: 2,
  pictureSha256: "a".repeat(64), videoSha256: "b".repeat(64),
  before: stats("-24.07", "-6.08"), after: stats("-16.03", "-1.90"),
};

describe("final narrated audio mastering receipt", () => {
  it("binds the whole measured timeline and output fingerprint", () => {
    expect(checkedAudioMastering(receipt, manifest, "b".repeat(64))).toEqual(receipt);
  });
  it("fails closed for missing, nonfinite, clipping, quiet or mismatched output", () => {
    for (const bad of [undefined, {...receipt, policy: "legacy"},
      {...receipt, samples: 6215999}, {...receipt, frames: 3884},
      {...receipt, fps: 24}, {...receipt, sampleRate: 24000},
      {...receipt, pictureSha256: "invalid"}, {...receipt, channels: 3},
      {...receipt, after: stats("-24", "-6")}, {...receipt, after: stats("-16", "-0.5")},
      {...receipt, after: stats("-inf", "-1.9")}, {...receipt, after: stats("", "-1.9")}])
      expect(() => checkedAudioMastering(bad, manifest)).toThrow();
    expect(() => checkedAudioMastering(receipt, manifest, "c".repeat(64))).toThrow();
  });
  it("supports different measured orientations and frame rates without a new policy", () => {
    const next = { format: { width: 1080, height: 1920, fps: 24 } as const, durationInFrames: 240 };
    expect(checkedAudioMastering({...receipt, fps: 24, frames: 240, samples: 480000, channels: 1}, next)).toBeDefined();
  });
});
