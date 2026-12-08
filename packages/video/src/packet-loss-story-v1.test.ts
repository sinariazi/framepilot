import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { IllustratedChoreographyV1 } from "@framepilot/schemas";
import { ThemeSchema } from "@framepilot/schemas";
import themeInput from "../../../examples/theme.json";
import { compilePacketLossStoryV1 } from "./packet-loss-story-v1.ts";
import { PacketLossStoryVisualV1 } from "./PacketLossStoryVisualV1.tsx";
import { fitIllustratedText } from "./illustrated-text-v1.ts";

const fixture: IllustratedChoreographyV1 = {
  version: 1,
  revisionId: "revision",
  sceneId: "episode-03-scene-05",
  audioAssetId: "audio",
  audioSha256: "a".repeat(64),
  audioDurationMs: 15000,
  fps: 30,
  durationInFrames: 452,
  captions: Array.from({ length: 5 }, (_, i) => ({
    id: "cue-" + i,
    startMs: i * 3000,
    endMs: (i + 1) * 3000,
    text: "Segment " + i,
  })),
  composition: {
    version: 1,
    packVersion: 1,
    title: "Packet loss extends connection setup",
    layout: "cause-effect",
    objects: [
      { id: "client", kind: "browser", label: "Client" },
      { id: "server", kind: "server", label: "Server" },
      { id: "clock", kind: "clock", label: "Waiting time" },
    ],
    relationships: [
      { from: "client", to: "server" },
      { from: "server", to: "clock" },
    ],
  },
  cues: [
    {
      id: "focus",
      objectId: "client",
      type: "highlight",
      startCaptionId: "cue-0",
      endCaptionId: "cue-0",
    },
  ],
};

describe("private semantic packet loss preview", () => {
  it("uses chronological caption-bound phases and persistent outcomes", () => {
    const { at, boundaries: b } = compilePacketLossStoryV1(fixture);
    expect(at(b.start).packet).toBe(0);
    expect(at(b.loss - 1).packet).toBeLessThan(0.5);
    expect(at(b.loss)).toMatchObject({ stage: "timeout", lost: true });
    expect(at(b.loss).packet).toBeNull();
    expect(at(b.retry - 1).waitProgress).toBeLessThan(1);
    expect(at(b.retry)).toMatchObject({ stage: "retry", packet: 0 });
    expect(at(b.arrived - 1).packet).toBe(1);
    expect(at(b.arrived).retryArrived).toBe(true);
    expect(at(b.consequence).stage).toBe("consequence");
    expect(at(451).lost).toBe(true);
    expect(at(451).clockAngle).toBe(at(b.retry).clockAngle);
    expect(at(451)).toEqual(at(451));
    expect(() => at(452)).toThrow();
  });

  it("preserves the qualified packet story state at every fixture frame", () => {
    const { at, boundaries } = compilePacketLossStoryV1(fixture);
    expect(boundaries).toEqual({
      start: 0,
      loss: 135,
      retry: 225,
      arrived: 270,
      consequence: 360,
    });
    for (let frame = 0; frame < 452; frame++) {
      const stage =
        frame < 135
          ? "send"
          : frame < 225
            ? "timeout"
            : frame < 270
              ? "retry"
              : frame < 360
                ? "arrived"
                : "consequence";
      const wait = Math.max(0, Math.min(frame - 135, 90));
      expect(at(frame)).toEqual({
        stage,
        packet:
          stage === "send"
            ? 0.5 * (frame / 135)
            : stage === "retry"
              ? (frame - 225) / 44
              : null,
        lost: frame >= 135,
        retrySent: frame >= 225,
        retryArrived: frame >= 270,
        waiting: stage === "timeout",
        waitProgress: wait / 90,
        clockAngle: (wait * 180) / 30,
      });
    }
  });

  it("rejects unrelated scenes", () => {
    expect(() =>
      compilePacketLossStoryV1({ ...fixture, sceneId: "other" }),
    ).toThrow();
  });

  for (const format of [
    { width: 1920, height: 1080, fps: 30 },
    { width: 1080, height: 1920, fps: 30 },
  ] as const) {
    it("renders meaningful distinct phases at " + format.width, () => {
      const { boundaries: b } = compilePacketLossStoryV1(fixture);
      const render = (frame: number) =>
        renderToStaticMarkup(
          createElement(PacketLossStoryVisualV1, {
            choreography: fixture,
            format,
            theme: ThemeSchema.parse(themeInput),
            frame,
          }),
        );
      expect(render(b.start)).toContain('data-packet="initial"');
      expect(render(b.loss)).toContain('data-lost-packet="true"');
      expect(render(b.loss)).not.toContain('data-packet="initial"');
      expect(render(b.retry)).toContain('data-packet="retry"');
      expect(render(b.arrived)).toContain('data-retry-arrived="true"');
      expect(render(b.consequence)).toContain("One lost message adds delay");
      expect(render(b.loss + 1)).not.toBe(render(b.loss + 2));
      expect(render(b.retry)).toBe(render(b.retry));
    });
  }

  it("fits titles without splitting ordinary words", () => {
    const title = "Packet loss extends connection setup";
    const result = fitIllustratedText(title, 540, 44, 2);
    expect(result.lines.join(" ")).toBe(title);
    expect(result.lines.length).toBeLessThanOrEqual(2);
    expect(result.lines.some((line) => line.includes("connection"))).toBe(true);
  });

  it("bounds long unbroken labels", () => {
    const word = "x".repeat(24);
    const result = fitIllustratedText(word, 120, 28, 2);
    expect(result.lines.join("")).toBe(word);
    expect(result.lines.length).toBeLessThanOrEqual(2);
  });
});
