import { describe, expect, it } from "vitest";
import {
  StoryboardSchema,
  nativeBrandPresentationFromPreset,
  resolveNativeBrandTransition,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import storyboardJson from "../../../examples/storyboard.json" with { type: "json" };
import theme from "../../../examples/theme.json" with { type: "json" };
import brand from "../../../examples/brand-preset.json" with { type: "json" };
import { allocateFrameRanges, compileSilentTimeline } from "./index.ts";

const storyboard = () => StoryboardSchema.parse(storyboardJson);
const options = {
  manifestId: "test-manifest",
  projectId: "test-project",
  revisionId: "test-revision",
  componentVersion: "0.1.0",
  seed: 42,
};
const end = (ranges: ReturnType<typeof allocateFrameRanges>) =>
  ranges.reduce((sum, range) => sum + range.durationInFrames, 0);

describe("silent timeline compiler", () => {
  it("compiles the five-scene fixture into exact frame ranges and a valid manifest", () => {
    const manifest = compileSilentTimeline(storyboard(), theme, options);
    expect(VideoManifestSchema.safeParse(manifest).success).toBe(true);
    expect(manifest.durationInFrames).toBe(930);
    expect(
      manifest.scenes.map(({ startFrame, durationInFrames }) => [
        startFrame,
        durationInFrames,
      ]),
    ).toEqual([
      [0, 150],
      [150, 180],
      [330, 210],
      [540, 240],
      [780, 150],
    ]);
    expect(manifest.scenes.map(({ scene }) => scene.id)).toEqual(
      storyboard().scenes.map((scene) => scene.id),
    );
  });
  it.each([24, 30, 60] as const)(
    "rounds cumulative fractional boundaries at %i fps without drift",
    (fps) => {
      const durations = Array.from({ length: 120 }, () => 0.15);
      const ranges = allocateFrameRanges(durations, fps);
      expect(end(ranges)).toBe(Math.round(18 * fps));
      let start = 0;
      for (const [index, range] of ranges.entries()) {
        expect(range.startFrame).toBe(start);
        expect(range.durationInFrames).toBeGreaterThan(0);
        start += range.durationInFrames;
        expect(start).toBe(Math.round((index + 1) * 0.15 * fps + 1e-9));
      }
    },
  );
  it("handles exact half-frame ties consistently", () => {
    expect(allocateFrameRanges([0.15, 0.15, 0.15], 30)).toEqual([
      { startFrame: 0, durationInFrames: 5 },
      { startFrame: 5, durationInFrames: 4 },
      { startFrame: 9, durationInFrames: 5 },
    ]);
  });
  it("preserves narration and scene properties without mutating the source", () => {
    const input = storyboard();
    const before = structuredClone(input);
    const manifest = compileSilentTimeline(input, theme, options);
    expect(manifest.scenes.map((entry) => entry.scene)).toEqual(before.scenes);
    expect(input).toEqual(before);
    expect(manifest.assets).toEqual([]);
    expect(
      manifest.scenes.every(
        (entry) => entry.captions.length === 0 && entry.assetIds.length === 0,
      ),
    ).toBe(true);
  });
  it("defaults to cuts and applies explicit scene-local fades without changing offsets", () => {
    const cut = compileSilentTimeline(storyboard(), theme, options);
    const fade = compileSilentTimeline(storyboard(), theme, {
      ...options,
      transitions: { character: { type: "fade", durationFrames: 12 } },
    });
    expect(fade.scenes[1]?.transition).toEqual({
      type: "fade",
      durationFrames: 12,
    });
    expect(fade.scenes[0]?.transition).toEqual({ type: "cut" });
    expect(fade.scenes.map((entry) => entry.startFrame)).toEqual(
      cut.scenes.map((entry) => entry.startFrame),
    );
    expect(fade.durationInFrames).toBe(cut.durationInFrames);
  });
  it("rejects transitions for unknown scenes", () => {
    expect(() =>
      compileSilentTimeline(storyboard(), theme, {
        ...options,
        transitions: { missing: { type: "cut" } },
      }),
    ).toThrow("unknown scene");
  });
  it("rejects fades longer than the scene", () => {
    const input = storyboard();
    input.scenes[0]!.estimatedDurationSec = 0.1;
    expect(() =>
      compileSilentTimeline(input, theme, {
        ...options,
        transitions: { intro: { type: "fade", durationFrames: 4 } },
      }),
    ).toThrow("Fade exceeds");
  });
  it("rejects invalid transition definitions", () => {
    expect(() =>
      compileSilentTimeline(storyboard(), theme, {
        ...options,
        transitions: { intro: { type: "fade", durationFrames: 121 } },
      }),
    ).toThrow("Invalid transition");
  });
  it("rejects missing scenes, invalid durations and unsupported FPS", () => {
    expect(() => allocateFrameRanges([], 30)).toThrow("scene count");
    for (const value of [0, -1, NaN, Infinity, 0.09, 121])
      expect(() => allocateFrameRanges([value], 30)).toThrow("duration");
    expect(() => allocateFrameRanges([1], 25 as VideoFormat["fps"])).toThrow(
      "frame rate",
    );
  });
  it("enforces maximum scene and video durations", () => {
    expect(end(allocateFrameRanges(Array(15).fill(120), 60))).toBe(108000);
    expect(() => allocateFrameRanges(Array(16).fill(120), 30)).toThrow(
      "maximum video duration",
    );
    expect(() => allocateFrameRanges(Array(121).fill(1), 30)).toThrow(
      "scene count",
    );
  });
  it("rejects duplicate scene IDs and invalid storyboard scene props", () => {
    const input = storyboard();
    input.scenes[1]!.id = input.scenes[0]!.id;
    expect(() => compileSilentTimeline(input, theme, options)).toThrow(
      "Invalid storyboard",
    );
    const invalid = {
      ...storyboard(),
      scenes: [{ ...storyboard().scenes[0], type: "arbitrary" }],
    };
    expect(() => compileSilentTimeline(invalid, theme, options)).toThrow(
      "Invalid storyboard",
    );
  });
  it("rejects mismatched or invalid themes", () => {
    expect(() =>
      compileSilentTimeline(storyboard(), { ...theme, id: "wrong" }, options),
    ).toThrow("Theme ID");
    expect(() =>
      compileSilentTimeline(
        storyboard(),
        { ...theme, background: "bad" },
        options,
      ),
    ).toThrow("Invalid theme");
  });
  it("validates manifest identity and seed", () => {
    expect(() =>
      compileSilentTimeline(storyboard(), theme, {
        ...options,
        manifestId: "bad id",
      }),
    ).toThrow("Invalid compiled manifest");
    expect(() =>
      compileSilentTimeline(storyboard(), theme, { ...options, seed: -1 }),
    ).toThrow("Invalid compiled manifest");
  });
  it("is deterministic and preserves portrait format", () => {
    const input = {
      ...storyboard(),
      format: { width: 1080, height: 1920, fps: 24 },
    };
    const manifest = compileSilentTimeline(input, theme, options);
    expect(manifest.format).toEqual(input.format);
    expect(manifest.durationInFrames).toBe(744);
    expect(manifest).toEqual(compileSilentTimeline(input, theme, options));
  });
});

describe("native brand preview timing", () => {
  it("uses the same bounded fade contract in preview without shifting frames", () => {
    const base = compileSilentTimeline(storyboard(), theme, options);
    const presentation = nativeBrandPresentationFromPreset(
      { ...brand, transition: { type: "fade", durationMs: 400 } },
      "a".repeat(64),
    );
    const result = compileSilentTimeline(
      storyboard(),
      { ...theme, brandPresentation: presentation },
      options,
    );
    expect(result.scenes.map((s) => s.transition)).toEqual(
      result.scenes.map(() => ({ type: "fade", durationFrames: 12 })),
    );
    expect(
      result.scenes.map((s) => [s.startFrame, s.durationInFrames]),
    ).toEqual(base.scenes.map((s) => [s.startFrame, s.durationInFrames]));
    expect(resolveNativeBrandTransition(presentation, 5, 30)).toEqual({
      type: "fade",
      durationFrames: 5,
    });
    expect(resolveNativeBrandTransition(presentation, 1, 30)).toEqual({
      type: "cut",
    });
    expect(
      compileSilentTimeline(
        storyboard(),
        {
          ...theme,
          brandPresentation: { ...presentation, transition: { type: "cut" } },
        },
        options,
      ).scenes.every((s) => s.transition.type === "cut"),
    ).toBe(true);
  });
});
