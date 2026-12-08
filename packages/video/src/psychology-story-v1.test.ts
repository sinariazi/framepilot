import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  compileProcrastinationPreviewV1,
  PROCRASTINATION_PREVIEW_SEGMENTS,
  psychologyPreviewSource,
  ThemeSchema,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json";
import { PsychologyStoryVisualV1 } from "./PsychologyStoryVisualV1.tsx";

function fixture() {
  return psychologyPreviewSource({
    audioSha256: "a".repeat(64),
    audioDurationMs: 18000,
    durationInFrames: 540,
    captions: PROCRASTINATION_PREVIEW_SEGMENTS.map((segment, i) => ({
      ...segment,
      startMs: i * 3000,
      endMs: (i + 1) * 3000,
    })),
  });
}

describe("character-driven psychology preview", () => {
  it("binds all six authored segments to measured caption boundaries", () => {
    const { beats, at } = compileProcrastinationPreviewV1(fixture());
    expect(beats.map((beat) => beat.startFrame)).toEqual([
      0, 90, 180, 270, 360, 450,
    ]);
    for (const beat of beats) {
      expect(at(beat.startFrame).id).toBe(beat.id);
      expect(at(beat.endFrame - 1).id).toBe(beat.id);
    }
    expect(() => at(540)).toThrow();
  });

  it("rejects changed narration and unknown visual identities", () => {
    const input = fixture();
    input.captions[1]!.text = "Changed.";
    expect(() => compileProcrastinationPreviewV1(input)).toThrow();
    expect(() =>
      compileProcrastinationPreviewV1({ ...fixture(), sceneId: "other" }),
    ).toThrow();
  });

  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it("renders distinct semantic beats in " + format.width, () => {
      const choreography = fixture();
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(PsychologyStoryVisualV1, {
            choreography,
            format,
            theme: ThemeSchema.parse(themeInput),
            frame,
          }),
        );
      const frames = [0, 90, 180, 270, 360, 450].map(render);
      expect(new Set(frames).size).toBe(6);
      expect(frames[2]).toContain('data-focus="distraction"');
      expect(frames[3]).toContain('data-expression="happy"');
      expect(frames[4]).toContain('data-expression="sad"');
      expect(frames[5]).toContain('data-focus="task"');
      expect(frames[5]).toContain('data-state="loaded"');
      expect(render(200)).not.toBe(render(201));
      expect(render(200)).toBe(render(200));
    });
  }
});
