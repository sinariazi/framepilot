import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ChannelProfileV1Schema,
  compileChannelSemanticPlanV1,
  type VideoFormat,
} from "@framepilot/schemas";
import systems from "../../../examples/channel-systems-of-tomorrow-cinematic.json" with { type: "json" };
import exemplar from "../../../examples/qualification/fp060-authored-story-exemplar.json" with { type: "json" };
import {
  StoryExemplar,
  storyExemplarFrame,
  storyNetworkLayout,
  storyNetworkRoute,
  validateStoryExemplar,
} from "./StoryExemplar.tsx";

function inputs() {
  const profile = ChannelProfileV1Schema.parse(systems);
  const reference = {
    presetId: profile.theme.id,
    presetVersion: profile.revision,
  };
  const source = {
    ...exemplar.sourceIdentity,
    captions: exemplar.beats.map(({ captionId, startMs, endMs, text }) => ({
      id: captionId,
      startMs,
      endMs,
      text,
    })),
  };
  return { profile, reference, source, plan: structuredClone(exemplar.plan) };
}

function fixture() {
  const { profile, reference, source, plan } = inputs();
  return compileChannelSemanticPlanV1(profile, reference, source, plan);
}

describe("source-bound authored story exemplar", () => {
  it.each([false, true])(
    "stages complete authored beats and docked reversible routes (portrait: %s)",
    (portrait) => {
      const compiled = fixture();
      validateStoryExemplar(compiled);
      const before = JSON.stringify({
        plan: compiled.plan,
        source: compiled.source,
      });
      const format: VideoFormat = portrait
        ? { width: 1080, height: 1920, fps: 30 }
        : { width: 1920, height: 1080, fps: 30 };
      const render = (frame: number, burnedIn = true) =>
        renderToStaticMarkup(
          createElement(StoryExemplar, {
            composition: compiled,
            format,
            frame,
            burnedIn,
          }),
        );
      const examples = [
        [50, "choice"],
        [170, "operation"],
        [250, "goal"],
        [360, "decision"],
        [440, "request"],
        [500, "fetch"],
        [535, "fetch"],
        [580, "return"],
        [680, "conclusion"],
      ] as const;
      for (const [frame, beat] of examples) {
        expect(storyExemplarFrame(compiled, frame).beat.kind).toBe(beat);
        expect(render(frame)).toContain('data-story-beat="' + beat + '"');
      }
      expect(render(500)).toContain('data-story-transfer="1:2"');
      expect(render(535)).toContain('data-story-transfer="2:1"');
      expect(render(519)).not.toContain("data-story-transfer");
      expect(render(440)).toContain('data-story-transfer="0:1"');
      expect(render(580)).toContain('data-story-transfer="1:0"');
      expect(render(680)).toContain("Example response");
      expect(render(680)).toContain("More evidence needed");
      expect(render(500)).toContain('data-system-unit="external-server"');
      expect(render(500)).toContain("status from the service.");
      expect(render(500, false)).not.toContain("status from the service.");
      const { width, height, positions } = storyNetworkLayout(portrait);
      for (let from = 0; from < 2; from++) {
        const path = storyNetworkRoute(portrait, from, from + 1);
        expect(storyNetworkRoute(portrait, from + 1, from)).toEqual(
          [...path].reverse(),
        );
        expect(path[0]).toEqual([
          positions[from]!.x + 155,
          positions[from]!.y + 84,
        ]);
        expect(path.at(-1)).toEqual([
          positions[from + 1]!.x + (portrait ? 155 : -155),
          positions[from + 1]!.y + 84,
        ]);
        for (const [x, y] of path) {
          expect(x - 40).toBeGreaterThanOrEqual(0);
          expect(x + 40).toBeLessThanOrEqual(width);
          expect(y - 17).toBeGreaterThanOrEqual(0);
          expect(y + 17).toBeLessThanOrEqual(height);
        }
      }
      for (let frame = 0; frame < 708; frame++) {
        const current = storyExemplarFrame(compiled, frame);
        expect(current.progress).toBeGreaterThanOrEqual(0);
        expect(current.progress).toBeLessThanOrEqual(1);
        if (current.transfer) {
          expect(current.transfer.progress).toBeGreaterThanOrEqual(0);
          expect(current.transfer.progress).toBeLessThanOrEqual(1);
        }
      }
      expect(render(535)).toBe(render(535));
      expect(examples.map(([frame]) => render(frame)).join("")).not.toMatch(
        /NaN|Infinity/,
      );
      expect(
        JSON.stringify({ plan: compiled.plan, source: compiled.source }),
      ).toBe(before);
    },
  );

  it("rejects altered narration identity or substituted plan", () => {
    const p = inputs();
    p.source.captions[0]!.text = "Changed narration.";
    expect(() =>
      validateStoryExemplar(
        compileChannelSemanticPlanV1(p.profile, p.reference, p.source, p.plan),
      ),
    ).toThrow("exact retained source");
    const q = inputs();
    q.plan.objects[0]!.label = "Other controller";
    expect(() =>
      validateStoryExemplar(
        compileChannelSemanticPlanV1(q.profile, q.reference, q.source, q.plan),
      ),
    ).toThrow("exact retained source");
  });
});
