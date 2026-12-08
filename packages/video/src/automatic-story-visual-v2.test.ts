import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ThemeSchema,
  type VisualPlanV2,
  type VisualPlanningSourceV1,
} from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json";
import {
  AutomaticStoryVisualV1,
  fitWholeWords,
} from "./AutomaticStoryVisualV1.tsx";

const source: VisualPlanningSourceV1 = {
  version: 1,
  revisionId: "revision",
  sceneId: "scene",
  audioAssetId: "audio",
  audioSha256: "a".repeat(64),
  audioDurationMs: 3000,
  fps: 30,
  durationInFrames: 90,
  captions: [
    { id: "a", text: "A packet is lost.", startMs: 0, endMs: 1000 },
    { id: "b", text: "Wait.", startMs: 1000, endMs: 2000 },
    { id: "c", text: "Send again.", startMs: 2000, endMs: 3000 },
  ],
};
const plan: VisualPlanV2 = {
  version: 2,
  title: "Transfer",
  objects: [
    { kind: "browser", label: "Client" },
    { kind: "server", label: "Server" },
    { kind: "clock", label: "Time" },
  ],
  beats: [
    [{ object: 0, action: "lose", target: 1 }],
    [
      { object: 2, action: "wait", target: null },
      { object: 0, action: "send", target: 1 },
    ],
    [{ object: 2, action: "stop", target: null }],
  ],
};

describe("multi-action visual story rendering", () => {
  it("fits ordinary labels without splitting a word", () => {
    expect(fitWholeWords("Browser", 130, 18, 2).lines).toEqual(["Browser"]);
  });
  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it("renders meaningful framing and actions at " + format.width, () => {
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(AutomaticStoryVisualV1, {
            source,
            plan,
            theme: ThemeSchema.parse(themeInput),
            format,
            frame,
          }),
        );
      expect(render(0)).toContain('data-transfer="in-transit"');
      expect(render(29)).toContain('data-transfer="lost"');
      expect(render(30)).toContain('data-framing="focus"');
      expect(render(30)).toContain('data-state="running"');
      expect(render(45)).toContain('data-framing="pair"');
      expect(render(45)).toContain('data-automatic-action="send"');
      expect(render(60)).toContain('data-automatic-action="stop"');
      expect(render(46)).not.toBe(render(47));
      expect(render(46)).toBe(render(46));
      expect(render(30)).not.toMatch(/NaN|Infinity/);
    });
  }
});
