import { describe, expect, it } from "vitest";
import {
  StoryboardSchema,
  nativeBrandPresentationFromPreset,
  VideoManifestSchema,
  type Asset,
  type VideoFormat,
} from "@framepilot/schemas";
import storyboardJson from "../../../examples/storyboard.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };
import brand from "../../../examples/brand-preset.json" with { type: "json" };
import {
  allocateAudioFrameRanges,
  captionFrameRange,
  compileAudioTimeline,
  type VerifiedSceneAudio,
} from "./index.ts";

const options = {
  manifestId: "manifest",
  projectId: "project",
  revisionId: "revision",
  componentVersion: "0.1.0",
  seed: 42,
};
const story = () => {
  const value = StoryboardSchema.parse(storyboardJson);
  value.scenes = value.scenes.slice(0, 2);
  return value;
};
const source = (
  sceneId: string,
  durationMs: number,
  pauseAfterMs: number,
): VerifiedSceneAudio => ({
  sceneId,
  pauseAfterMs,
  asset: {
    schemaVersion: 1,
    id: "audio-" + sceneId,
    kind: "audio",
    mimeType: "audio/wav",
    durationMs,
    sha256: "a".repeat(64),
    sizeBytes: 1000,
    createdAt: "2026-11-28T11:00:00Z",
    provenance: { source: "generated" },
  } satisfies Asset,
  captions: [{ id: "cue-1", startMs: 0, endMs: durationMs, text: "Caption." }],
});
const sources = () =>
  story().scenes.map((scene, i) =>
    source(scene.id, i === 0 ? 9024 : 9002, i === 0 ? 250 : 0),
  );
const total = (ranges: ReturnType<typeof allocateAudioFrameRanges>) =>
  ranges.reduce((n, r) => n + r.durationInFrames, 0);

describe("audio-first timeline", () => {
  it("uses measured audio instead of estimates and retains explicit pause", () => {
    const m = compileAudioTimeline(story(), theme, sources(), options);
    expect(VideoManifestSchema.safeParse(m).success).toBe(true);
    expect(m.scenes.map((s) => [s.startFrame, s.durationInFrames])).toEqual([
      [0, 279],
      [279, 271],
    ]);
    expect(m.durationInFrames).toBe(550);
    expect(m.scenes[0]?.audioDurationMs).toBe(9024);
    expect(m.scenes[0]?.scene.estimatedDurationSec).toBe(
      story().scenes[0]?.estimatedDurationSec,
    );
  });
  it.each([24, 30, 60] as const)(
    "adds a one-second authored final hold without changing audio or captions at %i fps",
    (fps) => {
      for (const count of [1, 2]) {
        const board = story();
        board.format.fps = fps;
        board.scenes = board.scenes.slice(0, count);
        const input = board.scenes.map((scene, i) =>
          source(scene.id, 32740 + i, i === count - 1 ? 0 : 250),
        );
        const before = compileAudioTimeline(board, theme, input, options);
        const after = compileAudioTimeline(board, theme, input, {
          ...options,
          closingHold: "one-second-v1",
        });
        expect(after.durationInFrames).toBe(before.durationInFrames + fps);
        expect(after.assets).toEqual(before.assets);
        expect(after.scenes.slice(0, -1)).toEqual(before.scenes.slice(0, -1));
        expect(after.scenes.at(-1)).toEqual({
          ...before.scenes.at(-1),
          durationInFrames: before.scenes.at(-1)!.durationInFrames + fps,
        });
        expect(compileAudioTimeline(board, theme, input, options)).toEqual(
          before,
        );
      }
    },
  );
  it("caps the authored hold at the existing scene limit without shortening the speech", () => {
    const board = story();
    board.scenes = board.scenes.slice(0, 1);
    const input = [source(board.scenes[0]!.id, 119500, 0)];
    const before = compileAudioTimeline(board, theme, input, options);
    const after = compileAudioTimeline(board, theme, input, {
      ...options,
      closingHold: "one-second-v1",
    });
    expect(after.durationInFrames).toBe(120 * board.format.fps);
    expect(after.scenes[0]!.audioDurationMs).toBe(119500);
    expect(after.scenes[0]!.captions).toEqual(before.scenes[0]!.captions);
  });
  it("preserves a full-duration legal video rather than rejecting it for a hold", () => {
    const board = story();
    const template = board.scenes[0]!;
    board.scenes = Array.from({ length: 16 }, (_, i) => ({
      ...template,
      id: `scene-${i}`,
      estimatedDurationSec: 112.5,
    }));
    const input = board.scenes.map((scene) => source(scene.id, 112500, 0));
    const before = compileAudioTimeline(board, theme, input, options);
    expect(before.durationInFrames).toBe(1800 * board.format.fps);
    expect(
      compileAudioTimeline(board, theme, input, {
        ...options,
        closingHold: "one-second-v1",
      }),
    ).toEqual(before);
  });
  it.each([24, 30, 60] as const)(
    "avoids cumulative rounding drift with pause slack at %i fps",
    (fps) => {
      const timings = Array.from({ length: 120 }, () => ({
        audioDurationMs: 1001,
        pauseAfterMs: 250,
      }));
      const ranges = allocateAudioFrameRanges(timings, fps);
      expect(total(ranges)).toBe(Math.ceil((120 * 1251 * fps) / 1000));
      for (const [index, range] of ranges.entries()) {
        expect(range.startFrame).toBe(
          index === 0
            ? 0
            : ranges[index - 1]!.startFrame +
                ranges[index - 1]!.durationInFrames,
        );
        expect(range.durationInFrames * 1000).toBeGreaterThanOrEqual(
          1001 * fps,
        );
        expect((range.durationInFrames * 1000) / fps - 1251).toBeGreaterThan(
          -1000 / fps,
        );
      }
    },
  );
  it("never clips speech when no pause slack exists", () => {
    const ranges = allocateAudioFrameRanges(
      Array.from({ length: 120 }, () => ({
        audioDurationMs: 1001,
        pauseAfterMs: 0,
      })),
      30,
    );
    expect(ranges.every((r) => r.durationInFrames === 31)).toBe(true);
    expect(total(ranges)).toBe(3720);
  });
  it("keeps later pauses within one frame of their target even after earlier padding", () => {
    const timings = [
      ...Array.from({ length: 20 }, () => ({
        audioDurationMs: 1001,
        pauseAfterMs: 0,
      })),
      { audioDurationMs: 1001, pauseAfterMs: 250 },
    ];
    const r = allocateAudioFrameRanges(timings, 30).at(-1)!;
    expect((r.durationInFrames * 1000) / 30 - 1251).toBeGreaterThan(-1000 / 30);
  });
  it("rejects invalid timing, FPS and timeline bounds", () => {
    for (const t of [
      { audioDurationMs: 0, pauseAfterMs: 0 },
      { audioDurationMs: 1000, pauseAfterMs: -1 },
      { audioDurationMs: 1000.1, pauseAfterMs: 0 },
      { audioDurationMs: 120000, pauseAfterMs: 1 },
    ])
      expect(() => allocateAudioFrameRanges([t], 30)).toThrow();
    expect(() => allocateAudioFrameRanges([], 30)).toThrow();
    expect(() =>
      allocateAudioFrameRanges(
        [{ audioDurationMs: 1000, pauseAfterMs: 0 }],
        25 as VideoFormat["fps"],
      ),
    ).toThrow();
    expect(() =>
      allocateAudioFrameRanges(
        Array.from({ length: 16 }, () => ({
          audioDurationMs: 120000,
          pauseAfterMs: 0,
        })),
        30,
      ),
    ).toThrow();
  });
  it("uses shared, exclusive cue frame boundaries", () => {
    const a = captionFrameRange(
      { id: "a", startMs: 0, endMs: 2560, text: "First" },
      30,
    );
    const b = captionFrameRange(
      { id: "b", startMs: 2560, endMs: 6360, text: "Second" },
      30,
    );
    expect(a).toEqual({ startFrame: 0, durationInFrames: 77 });
    expect(b.startFrame).toBe(a.startFrame + a.durationInFrames);
    expect(() =>
      captionFrameRange({ id: "c", startMs: 1, endMs: 2, text: "Tiny" }, 30),
    ).toThrow("too short");
  });
  it("rejects missing, duplicate and unknown scene records", () => {
    const input = sources();
    expect(() =>
      compileAudioTimeline(story(), theme, input.slice(0, 1), options),
    ).toThrow();
    expect(() =>
      compileAudioTimeline(story(), theme, [input[0]!, input[0]!], options),
    ).toThrow();
    expect(() =>
      compileAudioTimeline(
        story(),
        theme,
        [...input, source("unknown", 1000, 0)],
        options,
      ),
    ).toThrow();
  });
  it("rejects cues outside audio, overlaps and duplicate IDs", () => {
    for (const cues of [
      [{ id: "bad", startMs: 0, endMs: 9025, text: "Bad" }],
      [
        { id: "one", startMs: 0, endMs: 1000, text: "A" },
        { id: "two", startMs: 500, endMs: 1200, text: "B" },
      ],
      [
        { id: "one", startMs: 0, endMs: 1000, text: "A" },
        { id: "one", startMs: 1000, endMs: 1200, text: "B" },
      ],
      [],
    ]) {
      const input = sources();
      input[0]!.captions = cues;
      expect(() =>
        compileAudioTimeline(story(), theme, input, options),
      ).toThrow();
    }
  });
  it("preserves source order, supports non-overlapping fades and is deterministic", () => {
    const input = sources();
    const before = structuredClone(input);
    const m = compileAudioTimeline(story(), theme, [...input].reverse(), {
      ...options,
      transitions: {
        [input[0]!.sceneId]: { type: "fade", durationFrames: 12 },
      },
    });
    expect(m.scenes.map((s) => s.scene.id)).toEqual(
      story().scenes.map((s) => s.id),
    );
    expect(m.scenes[0]?.transition).toEqual({
      type: "fade",
      durationFrames: 12,
    });
    expect(m.scenes.map((s) => s.startFrame)).toEqual([0, 279]);
    expect(compileAudioTimeline(story(), theme, input, options)).toEqual(
      compileAudioTimeline(story(), theme, input, options),
    );
    expect(input).toEqual(before);
  });
  it("rejects conflicting asset identity and mismatched theme", () => {
    const input = sources();
    input[1]!.asset = { ...input[1]!.asset, id: input[0]!.asset.id };
    expect(() => compileAudioTimeline(story(), theme, input, options)).toThrow(
      "Conflicting",
    );
    expect(() =>
      compileAudioTimeline(
        story(),
        { ...theme, id: "wrong" },
        sources(),
        options,
      ),
    ).toThrow("theme");
  });
});

describe("audio timeline boundary invariants", () => {
  it.each([24, 30, 60] as const)(
    "preserves contiguous speech and pause bounds for mixed timings at %i fps",
    (fps) => {
      // Fixed integer pattern spans diverse frame residues and pause slack.
      const timings = Array.from({ length: 120 }, (_, index) => ({
        audioDurationMs: 1 + ((index * 137 + 997) % 5000),
        pauseAfterMs: [0, 1, 17, 250, 503][index % 5]!,
      }));
      const ranges = allocateAudioFrameRanges(timings, fps);
      let end = 0;
      let idealMs = 0;
      for (const [index, range] of ranges.entries()) {
        const timing = timings[index]!;
        const ideal = timing.audioDurationMs + timing.pauseAfterMs;
        expect(range.startFrame).toBe(end);
        expect(range.durationInFrames * 1000).toBeGreaterThanOrEqual(
          timing.audioDurationMs * fps,
        );
        expect(range.durationInFrames * 1000).toBeGreaterThan(
          ideal * fps - 1000,
        );
        end += range.durationInFrames;
        idealMs += ideal;
        expect(end * 1000).toBeGreaterThanOrEqual(idealMs * fps);
        expect(end * 1000 - idealMs * fps).toBeLessThan(index * 1000 + 1000);
      }
      expect(allocateAudioFrameRanges(timings, fps)).toEqual(ranges);
    },
  );

  it.each([24, 30, 60] as const)(
    "accepts exact total duration limit and rejects one additional millisecond at %i fps",
    (fps) => {
      const timings = Array.from({ length: 15 }, () => ({
        audioDurationMs: 119750,
        pauseAfterMs: 250,
      }));
      expect(total(allocateAudioFrameRanges(timings, fps))).toBe(1800 * fps);
      expect(() =>
        allocateAudioFrameRanges(
          [...timings, { audioDurationMs: 1, pauseAfterMs: 0 }],
          fps,
        ),
      ).toThrow("duration limit");
    },
  );

  it("shares identical verified audio assets without duplicating manifest metadata", () => {
    const input = sources();
    input[1] = {
      ...input[0]!,
      sceneId: input[1]!.sceneId,
    };
    const m = compileAudioTimeline(story(), theme, input, options);
    expect(m.assets).toHaveLength(1);
    expect(m.scenes.map((entry) => entry.audioAssetId)).toEqual([
      input[0]!.asset.id,
      input[0]!.asset.id,
    ]);
    expect(m.scenes[1]?.startFrame).toBe(m.scenes[0]?.durationInFrames);
    expect(VideoManifestSchema.parse(m)).toEqual(m);
  });

  it("rejects unknown and invalid audio transition overrides and oversized fades", () => {
    const input = sources();
    const sceneId = input[0]!.sceneId;
    for (const transitions of [
      { unknown: { type: "cut" as const } },
      { [sceneId]: { type: "fade" as const, durationFrames: 0 } },
      { [sceneId]: { type: "fade" as const, durationFrames: 121 } },
    ]) {
      expect(() =>
        compileAudioTimeline(story(), theme, input, {
          ...options,
          transitions,
        }),
      ).toThrow("transition");
    }
    const short = source(sceneId, 1000, 0);
    expect(() =>
      compileAudioTimeline(story(), theme, [short, input[1]!], {
        ...options,
        transitions: { [sceneId]: { type: "fade", durationFrames: 31 } },
      }),
    ).toThrow("Fade exceeds scene duration");
  });

  it("rejects a cue that has no visible frame even within valid audio bounds", () => {
    const input = sources();
    input[0]!.captions = [{ id: "tiny", startMs: 1, endMs: 2, text: "Tiny" }];
    expect(() => compileAudioTimeline(story(), theme, input, options)).toThrow(
      "too short",
    );
  });
});

describe("native brand audio timeline", () => {
  it("pins fade style in the manifest without changing measured audio or cue timing", () => {
    const ordinary = compileAudioTimeline(story(), theme, sources(), options);
    const presentation = nativeBrandPresentationFromPreset(
      { ...brand, transition: { type: "fade", durationMs: 400 } },
      "a".repeat(64),
    );
    const branded = compileAudioTimeline(
      story(),
      { ...theme, brandPresentation: presentation },
      sources(),
      options,
    );
    expect(branded.theme.brandPresentation).toEqual(presentation);
    expect(branded.scenes.map((s) => s.transition)).toEqual(
      branded.scenes.map(() => ({ type: "fade", durationFrames: 12 })),
    );
    expect(
      branded.scenes.map((scene) => ({ ...scene, transition: undefined })),
    ).toEqual(
      ordinary.scenes.map((scene) => ({ ...scene, transition: undefined })),
    );
    expect(branded.assets).toEqual(ordinary.assets);
    expect(branded.durationInFrames).toBe(ordinary.durationInFrames);
    expect(
      VideoManifestSchema.safeParse({
        ...branded,
        scenes: branded.scenes.map((s) => ({
          ...s,
          transition: { type: "cut" },
        })),
      }).success,
    ).toBe(false);
    expect(() =>
      compileAudioTimeline(story(), branded.theme, sources(), {
        ...options,
        transitions: { [story().scenes[0]!.id]: { type: "cut" } },
      }),
    ).toThrow(/separate transition overrides/);
  });
});
