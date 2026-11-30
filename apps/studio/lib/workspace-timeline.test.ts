import { describe, expect, it } from "vitest";
import type { VideoManifest } from "@framepilot/schemas";
import {
  measuredTimeline,
  timelinePercent,
  timelineSeekFrame,
  timelineTicks,
  timelineWidth,
} from "./workspace-timeline";

const manifest = {
  format: { fps: 30 },
  durationInFrames: 90,
  scenes: [
    {
      scene: { id: "a" },
      startFrame: 0,
      durationInFrames: 30,
      audioAssetId: "audio",
      audioDurationMs: 850,
      captions: [{ id: "cue", text: "First", startMs: 100, endMs: 650 }],
    },
    {
      scene: { id: "b" },
      startFrame: 30,
      durationInFrames: 60,
      audioAssetId: "audio",
      audioDurationMs: 1500,
      captions: [{ id: "cue", text: "Second", startMs: 51, endMs: 750 }],
    },
  ],
} as VideoManifest;

describe("measured workspace timeline", () => {
  it("uses actual contiguous scene ranges", () => {
    expect(
      measuredTimeline(manifest).scenes.map(({ start, end }) => [start, end]),
    ).toEqual([
      [0, 30],
      [30, 90],
    ]);
  });
  it("preserves fractional audio boundaries and trailing silence", () => {
    expect(
      measuredTimeline(manifest).narration.map(({ start, end }) => [
        start,
        end,
      ]),
    ).toEqual([
      [0, 25.5],
      [30, 75],
    ]);
  });
  it("offsets scene-local captions and seeks to the first visible frame", () => {
    const clips = measuredTimeline(manifest).captions;
    expect(clips[0]).toMatchObject({ start: 3, end: 19.5, seekFrame: 3 });
    expect(clips[1]?.start).toBeCloseTo(31.53);
    expect(clips[1]).toMatchObject({ end: 52.5, seekFrame: 32 });
    expect(clips.map((c) => c.id)).toEqual(["a:cue", "b:cue"]);
  });
  it("does not fabricate narration or cues for a silent scene", () => {
    const silent = {
      ...manifest,
      scenes: [
        {
          ...manifest.scenes[0]!,
          audioAssetId: undefined,
          audioDurationMs: undefined,
          captions: [],
        },
      ],
    };
    const tracks = measuredTimeline(silent);
    expect(tracks.scenes).toHaveLength(1);
    expect(tracks.narration).toEqual([]);
    expect(tracks.captions).toEqual([]);
  });
  it("uses the manifest frame rate rather than assuming 30 fps", () => {
    const tracks = measuredTimeline({
      ...manifest,
      format: { ...manifest.format, fps: 24 },
    });
    expect(tracks.narration[0]?.end).toBeCloseTo(20.4);
    expect(tracks.captions[1]?.seekFrame).toBe(32);
  });
  it("shares proportional geometry and clamps seek at the exclusive end", () => {
    expect(timelinePercent(30, 90)).toBeCloseTo(100 / 3);
    expect(timelinePercent(90, 90)).toBe(100);
    expect(timelinePercent(-1, 90)).toBe(0);
    expect(timelineSeekFrame(90, 90)).toBe(89);
    expect(timelineSeekFrame(31.53, 90)).toBe(32);
  });
  it("provides a scrollable but bounded width", () => {
    expect(timelineWidth(90, 30)).toBe(560);
    expect(timelineWidth(1800, 30)).toBe(4320);
    expect(timelineWidth(108000, 60)).toBe(24000);
  });
  it("uses ordered ruler ticks including the exact end for short and long videos", () => {
    expect(timelineTicks(90, 30)).toEqual([0, 30, 60, 90]);
    expect(timelineTicks(1, 30)).toEqual([0, 1]);
    expect(timelineTicks(95, 30)).toEqual([0, 30, 60, 95]);
    const long = timelineTicks(108000, 60);
    expect(long[0]).toBe(0);
    expect(long.at(-1)).toBe(108000);
    expect(long.every((v, i) => i === 0 || v > long[i - 1]!)).toBe(true);
    expect(long.length).toBeLessThan(400);
  });
});
