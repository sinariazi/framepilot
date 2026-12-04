import { describe, expect, it } from "vitest";
import {
  BrandPresetSchema,
  BrandRenderPlanSchema,
  StoryboardSchema,
  VideoManifestSchema,
  type VideoFormat,
} from "@framepilot/schemas";
import presetInput from "../../../examples/brand-preset.json" with { type: "json" };
import boardInput from "../../../examples/storyboard.json" with { type: "json" };
import {
  compileAudioTimeline,
  compileBrandRenderPlan,
  compileSilentTimeline,
  type VerifiedSceneAudio,
} from "./index.ts";

const options = {
  manifestId: "brand-content",
  projectId: "project",
  revisionId: "revision",
  componentVersion: "0.1.0",
  seed: 42,
};

const preset = () => BrandPresetSchema.parse(presetInput);

function content(fps: VideoFormat["fps"] = 30, portrait = false) {
  const board = StoryboardSchema.parse({
    ...boardInput,
    themeId: preset().theme.id,
    format: portrait
      ? { width: 1080, height: 1920, fps }
      : { width: 1920, height: 1080, fps },
  });
  return compileSilentTimeline(board, preset().theme, options);
}

describe("branded render plan", () => {
  it.each([24, 30, 60] as const)(
    "freezes the content clock and adds exact card durations at %i fps",
    (fps) => {
      for (const portrait of [false, true]) {
        const original = content(fps, portrait);
        const plan = compileBrandRenderPlan(original, preset());
        expect(plan.introFrames).toBe(2 * fps);
        expect(plan.outroFrames).toBe(2 * fps);
        expect(plan.durationInFrames).toBe(
          original.durationInFrames + 4 * fps,
        );
        expect(plan.content).toEqual(original);
        expect(plan.scenes).toEqual(
          original.scenes.map((entry) => ({
            sceneId: entry.scene.id,
            startFrame: entry.startFrame + 2 * fps,
            durationInFrames: entry.durationInFrames,
            transition: {
              type: "fade",
              durationFrames: Math.ceil(0.4 * fps),
            },
          })),
        );
        expect(BrandRenderPlanSchema.parse(plan)).toEqual(plan);
      }
    },
  );

  it("supports cuts and absent cards without adding time", () => {
    const { intro, outro, ...base } = preset();
    expect(intro).toBeDefined();
    expect(outro).toBeDefined();
    const original = content();
    const plan = compileBrandRenderPlan(original, {
      ...base,
      transition: { type: "cut" },
    });
    expect(plan.introFrames).toBe(0);
    expect(plan.outroFrames).toBe(0);
    expect(plan.durationInFrames).toBe(original.durationInFrames);
    expect(plan.scenes.every((entry) => entry.transition.type === "cut")).toBe(
      true,
    );
  });

  it("supports intro-only and outro-only plans independently", () => {
    const { intro, outro, ...base } = preset();
    const original = content();
    for (const selected of [{ ...base, intro }, { ...base, outro }]) {
      const plan = compileBrandRenderPlan(original, selected);
      expect(plan.introFrames).toBe("intro" in selected ? 60 : 0);
      expect(plan.outroFrames).toBe("outro" in selected ? 60 : 0);
      expect(plan.introFrames + plan.outroFrames).toBe(60);
      expect(plan.durationInFrames).toBe(original.durationInFrames + 60);
      expect(plan.scenes[0]?.startFrame).toBe(plan.introFrames);
    }
  });

  it("preserves measured narration assets, cues, and pauses", () => {
    const board = StoryboardSchema.parse({
      ...boardInput,
      themeId: preset().theme.id,
    });
    const sources: VerifiedSceneAudio[] = board.scenes.map((scene) => ({
      sceneId: scene.id,
      pauseAfterMs: 250,
      asset: {
        schemaVersion: 1,
        id: "audio-" + scene.id,
        kind: "audio",
        mimeType: "audio/wav",
        durationMs: 1001,
        sha256: "a".repeat(64),
        sizeBytes: 1000,
        createdAt: "2026-12-04T10:00:00Z",
        provenance: { source: "generated" },
      },
      captions: [{ id: "cue", startMs: 0, endMs: 1001, text: "Narration." }],
    }));
    const original = compileAudioTimeline(
      board,
      preset().theme,
      sources,
      options,
    );
    const plan = compileBrandRenderPlan(original, preset());
    expect(plan.content).toEqual(original);
    expect(plan.scenes.map((entry) => entry.durationInFrames)).toEqual(
      original.scenes.map((entry) => entry.durationInFrames),
    );
  });

  it("clamps short fades without borrowing from neighboring scenes", () => {
    const original = content();
    original.scenes = [
      { ...original.scenes[0]!, durationInFrames: 1 },
      { ...original.scenes[1]!, startFrame: 1, durationInFrames: 3 },
    ];
    original.durationInFrames = 4;
    const plan = compileBrandRenderPlan(original, preset());
    expect(plan.scenes[0]?.transition).toEqual({ type: "cut" });
    expect(plan.scenes[1]?.transition).toEqual({
      type: "fade",
      durationFrames: 3,
    });
    expect(plan.scenes.map((entry) => entry.startFrame)).toEqual([60, 61]);
  });

  it("rejects mismatched full themes, even with an identical theme ID", () => {
    const original = content();
    expect(() =>
      compileBrandRenderPlan(original, {
        ...preset(),
        theme: { ...preset().theme, background: "#FFFFFF" },
      }),
    ).toThrow(/complete content theme/);
  });

  it("rejects total duration overflow rather than clipping content", () => {
    const original = content();
    original.scenes = Array.from({ length: 15 }, (_, i) => ({
      ...original.scenes[0]!,
      scene: { ...original.scenes[0]!.scene, id: "scene-" + i },
      startFrame: i * 3600,
      durationInFrames: 3600,
    }));
    original.durationInFrames = 54000;
    expect(VideoManifestSchema.safeParse(original).success).toBe(true);
    expect(() => compileBrandRenderPlan(original, preset())).toThrow(
      /respect video limits/,
    );
  });

  it("rejects tampered ranges, title timing and unknown fields", () => {
    const plan = compileBrandRenderPlan(content(), preset());
    for (const patch of [
      { introFrames: 61 },
      { outroFrames: 0 },
      { durationInFrames: plan.durationInFrames - 1 },
      { scenes: plan.scenes.slice(1) },
      {
        scenes: plan.scenes.map((entry) => ({
          ...entry,
          transition: { type: "cut" },
        })),
      },
      { css: "display:none" },
    ])
      expect(BrandRenderPlanSchema.safeParse({ ...plan, ...patch }).success).toBe(
        false,
      );
  });

  it("detaches inputs and never exposes a plan as a legacy manifest", () => {
    const original = content();
    const selected = preset();
    const plan = compileBrandRenderPlan(original, selected);
    const before = structuredClone(plan);
    original.theme.name = "Changed";
    selected.captions.foreground = "#000000";
    selected.revision = 2;
    expect(plan).toEqual(before);
    expect(VideoManifestSchema.safeParse(plan).success).toBe(false);
    expect(VideoManifestSchema.parse(plan.content)).toEqual(before.content);
  });
});
